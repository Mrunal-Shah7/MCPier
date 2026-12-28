// The MCPier side of Import from a client (Sprint 10, decision 9; decision record D-113): the
// client's servers go through the existing importer (`parseImportBlock`, `planClientSecrets`), so
// credential-looking keys, OAuth blocks and ignored fields behave as in `mcpier server import`.
// Every plain credential value is moved into the secret store (the importer's move mode), named
// with a collision suffix so an existing secret is never overwritten or read. Values live only in
// memory until they are stored; nothing here returns, logs or records one.
import {
  DEFAULT_PROFILE,
  makeSecretRef,
  parseImportBlock,
  planClientSecrets,
  proposedSecretName,
  SLUG_MAX_LENGTH,
  slugify,
  splitScheme,
  validateConfig,
  type ClientId,
  type ImportCandidate,
  type ImportPlanRequest,
  type ImportPreviewServer,
  type McpierConfig,
} from '@mcpier/shared';
import type { ConfigService } from '../config-service.js';
import type { Logger } from '../logger.js';
import { checkSecretValue, type SecretStore } from '../platform/index.js';
import { withoutTransportLevel } from './recognise.js';
import type { ClientImporter, ImportDraft } from './service.js';

/** A name not in `taken`: the name itself, else `-2`, `-3`… within the slug length. */
export function withSuffix(base: string, taken: ReadonlySet<string>): string {
  let name = base;
  for (let n = 2; taken.has(name); n++) {
    name = `${base.slice(0, SLUG_MAX_LENGTH - String(n).length - 1).replace(/-+$/, '')}-${n}`;
  }
  return name;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A Codex `[mcp_servers.<name>]` table in the `mcpServers` shape the importer reads. */
function fromCodex(value: Record<string, unknown>): Record<string, unknown> {
  const { http_headers: headers, enabled, ...rest } = value;
  return {
    ...rest,
    ...(headers !== undefined ? { headers } : {}),
    ...(enabled === false ? { disabled: true } : {}),
  };
}

const OPENCODE_PLACEHOLDER = /\{(?:env|file):[^{}]*\}/;

/** The first field that holds one of OpenCode's placeholders, wherever it is in the entry. */
function openCodePlaceholder(value: unknown, field = ''): string | undefined {
  if (typeof value === 'string') {
    const found = OPENCODE_PLACEHOLDER.exec(value)?.[0];
    if (!found) return undefined;
    const shown = found.length > 60 ? `${found.slice(0, 59)}…` : found;
    return `${field} holds the placeholder ${shown}: put the real value in its place.`;
  }
  if (typeof value !== 'object' || value === null) return undefined;
  for (const [key, item] of Object.entries(value)) {
    // A list's items are named by the list; a map's (environment, headers) by their own key.
    const problem = openCodePlaceholder(item, Array.isArray(value) ? field : key);
    if (problem) return problem;
  }
  return undefined;
}

/** An OpenCode entry: `command` is one list, `environment` the variables, `enabled` the switch. */
function fromOpenCode(value: Record<string, unknown>): Record<string, unknown> {
  const { type, command, environment, enabled, ...rest } = value;
  const parts = Array.isArray(command) ? (command as unknown[]) : undefined;
  return {
    ...rest,
    ...(type === 'local' ? { type: 'stdio' } : type === 'remote' ? { type: 'http' } : {}),
    ...(parts ? { command: parts[0], args: parts.slice(1) } : command !== undefined ? { command } : {}),
    ...(environment !== undefined ? { env: environment } : {}),
    ...(enabled === false ? { disabled: true } : {}),
  };
}

/** Its CLI nests the address or command; a URL without a type is one of the old SSE transport. */
function fromCline(value: Record<string, unknown>): Record<string, unknown> {
  const entry = withoutTransportLevel(value);
  return typeof entry.url === 'string' && entry.type === undefined ? { ...entry, type: 'sse' } : entry;
}

/** Devin names the type `transport`. */
function fromDevin(value: Record<string, unknown>): Record<string, unknown> {
  const { transport, ...rest } = value;
  return transport === undefined ? rest : { ...rest, type: transport };
}

/** GitHub's word for stdio is `local`. `tools` with everything in it says nothing. */
function fromCopilot(value: Record<string, unknown>): Record<string, unknown> {
  const { tools, ...rest } = value;
  const all = Array.isArray(tools) && tools.length === 1 && tools[0] === '*';
  return {
    ...rest,
    ...(rest.type === 'local' ? { type: 'stdio' } : {}),
    ...(tools === undefined || all ? {} : { tools }),
  };
}

const CONVERT: Partial<Record<ClientId, (value: Record<string, unknown>) => Record<string, unknown>>> = {
  codex: fromCodex,
  opencode: fromOpenCode,
  cline: fromCline,
  devin: fromDevin,
  copilot: fromCopilot,
};

/** A relative command or path argument depends on the folder the client starts servers in. */
function dependsOnWorkingFolder(value: Record<string, unknown>): boolean {
  if (typeof value.cwd === 'string') return true;
  const relative = (text: string) =>
    /^\.{1,2}[\\/]/.test(text) ||
    (/[\\/]/.test(text) &&
      !/^([A-Za-z]:[\\/]|\\\\|\/)/.test(text) &&
      !/^[a-z][a-z0-9+.-]*:/i.test(text) &&
      !text.startsWith('@'));
  const command = typeof value.command === 'string' ? value.command : '';
  const args = Array.isArray(value.args)
    ? value.args.filter((arg): arg is string => typeof arg === 'string')
    : [];
  return relative(command) || args.some((arg) => /^\.{1,2}[\\/]/.test(arg));
}

/** Whether an entry (converted, or as the client has it) is a remote server. */
function isRemote(value: unknown): boolean {
  if (!isRecord(value) || typeof value.command === 'string') return false;
  return typeof value.url === 'string' || typeof value.serverUrl === 'string';
}

interface Move {
  server: string;
  secretName: string;
  /** Never printed, logged or sent back. */
  value: string;
}

export interface ClientImportDeps {
  config: ConfigService;
  secrets: SecretStore;
  logger: Logger;
  /** After secrets were stored (the `secrets_changed` event). */
  secretsChanged: (names: string[]) => void;
}

export function createClientImporter(deps: ClientImportDeps): ClientImporter {
  return {
    async draft(
      client: ClientId,
      entries: { key: string; value: unknown }[],
      request: ImportPlanRequest,
    ): Promise<ImportDraft> {
      const taken = new Set(deps.config.config.servers.map((server) => server.name));
      const block: Record<string, unknown> = {};
      const keyOf = new Map<string, string>();
      const early = new Map<string, string>();
      for (const { key, value } of entries) {
        const base = slugify(key);
        if (!base) {
          early.set(key, `"${key}" cannot be turned into a server name.`);
          continue;
        }
        const placeholder = client === 'opencode' ? openCodePlaceholder(value) : undefined;
        if (placeholder) {
          early.set(key, placeholder);
          continue;
        }
        const name = withSuffix(base, taken);
        taken.add(name);
        keyOf.set(name, key);
        block[name] = isRecord(value) ? (CONVERT[client]?.(value) ?? value) : value;
      }
      const parsed = parseImportBlock({ mcpServers: structuredClone(block) }, []);
      // The secret store is asked for names only when something will be stored in it.
      const needsSecrets = parsed.candidates.some(
        (candidate) => candidate.sensitive.length > 0 || candidate.oauth?.clientSecret?.kind === 'plain',
      );
      const existingSecrets = new Set(needsSecrets ? await deps.secrets.listNames() : []);
      const secretNames = new Set(existingSecrets);

      // Every credential-looking plain value moves into a secret (move mode).
      const moves: Move[] = [];
      for (const candidate of parsed.candidates) {
        for (const sensitive of candidate.sensitive) {
          const map = candidate.entry[sensitive.location === 'env' ? 'env' : 'headers'] as Record<
            string,
            string
          >;
          const original = map[sensitive.key]!;
          const secretName = withSuffix(proposedSecretName(candidate.name, sensitive.key), secretNames);
          secretNames.add(secretName);
          moves.push({
            server: candidate.name,
            secretName,
            value: sensitive.scheme ? splitScheme(original).token : original,
          });
          map[sensitive.key] = makeSecretRef(secretName, sensitive.scheme);
        }
      }
      // OAuth client secrets: always moved (named after every name taken so far).
      const oauth = planClientSecrets(parsed, [...secretNames]);
      for (const move of oauth.moves) moves.push(move);

      const profiles = (request.profiles ?? []).filter((name) => name !== DEFAULT_PROFILE);
      const selectedKeys = request.servers ? new Set(request.servers) : undefined;
      const removeKeys = new Set(request.remove ?? []);
      const servers: ImportPreviewServer[] = [];
      const ready: ImportCandidate[] = [];
      for (const [key, problem] of early) {
        servers.push({
          key,
          name: '',
          transport: isRemote(entries.find((entry) => entry.key === key)?.value) ? 'http' : 'stdio',
          selected: false,
          action: removeKeys.has(key) ? 'remove' : 'keep',
          secrets: false,
          oauth: false,
          ignored: [],
          notes: [],
          profiles: [],
          workingFolder: false,
          error: problem,
        });
      }
      const errors = new Map(parsed.errors.map((error) => [error.key, error.message]));
      for (const [name, key] of keyOf) {
        const candidate = parsed.candidates.find((item) => item.name === name);
        let error = errors.get(name);
        if (candidate && !error) {
          const result = validateConfig({ servers: [candidate.entry] });
          if (!result.ok)
            error = result.problems.map((problem) => problem.replace(/^servers\[0\]\.?/, '')).join('; ');
        }
        const value = block[name];
        const selected = !error && (selectedKeys ? selectedKeys.has(key) : true);
        if (candidate && selected) ready.push(candidate);
        servers.push({
          key,
          name,
          transport: isRemote(candidate?.entry ?? value) ? 'http' : 'stdio',
          selected,
          action: removeKeys.has(key) ? 'remove' : 'keep',
          secrets: moves.some((move) => move.server === name),
          oauth: candidate?.oauth !== undefined,
          ignored: candidate?.ignored ?? [],
          notes: candidate?.notes ?? [],
          profiles: selected ? profiles : [],
          workingFolder: isRecord(value) && dependsOnWorkingFolder(value),
          ...(error ? { error } : {}),
        });
      }

      const commit = async (): Promise<string[]> => {
        if (ready.length === 0) return [];
        const names = ready.map((candidate) => candidate.name);
        // Secrets first (values never logged), then the entries that refer to them. If the config
        // cannot be saved, the secrets this Import created are deleted again.
        const stored: string[] = [];
        try {
          for (const move of moves) {
            if (!names.includes(move.server)) continue;
            if (
              existingSecrets.has(move.secretName) ||
              (await deps.secrets.get(move.secretName)) !== undefined
            ) {
              throw new Error(
                `A secret named "${move.secretName}" appeared since the preview. Preview the import again.`,
              );
            }
            checkSecretValue(move.value);
            await deps.secrets.set(move.secretName, move.value);
            stored.push(move.secretName);
            deps.logger.info(
              { secret: move.secretName, server: move.server },
              'Imported value stored as a secret',
            );
          }
          await deps.config.update((draft) => {
            for (const candidate of ready) {
              if (draft.servers.some((server) => server.name === candidate.name)) {
                throw new Error(
                  `A server named "${candidate.name}" was added since the preview. Preview the import again.`,
                );
              }
              draft.servers.push(candidate.entry as McpierConfig['servers'][number]);
              addToNamedProfiles(draft, candidate.name, profiles);
            }
          });
        } catch (error) {
          for (const name of stored) await deps.secrets.delete(name).catch(() => false);
          throw error;
        }
        if (stored.length > 0) deps.secretsChanged(await deps.secrets.listNames());
        return names;
      };
      return { servers, commit };
    },
  };
}

/** Adds a server to named profiles as written in the config (entries MCPier ignores stay as they are). */
function addToNamedProfiles(draft: McpierConfig, server: string, profiles: readonly string[]): void {
  if (profiles.length === 0 || !Array.isArray(draft.profiles)) return;
  for (const entry of draft.profiles as unknown[]) {
    if (!isRecord(entry) || typeof entry.name !== 'string' || !profiles.includes(entry.name)) continue;
    const list = Array.isArray(entry.servers) ? (entry.servers as unknown[]) : [];
    if (!list.includes(server)) entry.servers = [...list, server];
  }
}

// The registry in MCPier (Sprint 10, decisions 13 to 17; decision records D-116 to D-120):
// search and details with the ways MCPier can run each server, prefilling an Add server entry
// (pinned to its version, with provenance), the daily check for newer versions of registry
// servers (under the `updateCheck` setting), and updating one by confirmation. MCPier never
// updates a server by itself.
import { EventEmitter } from 'node:events';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import {
  isSecretRef,
  REGISTRY_OPTION_KINDS,
  slugify,
  slugProblem,
  type McpierConfig,
  type RegistryOptionKind,
  type RegistryPrefillRequest,
  type RegistryPrefillResponse,
  type RegistrySearchResponse,
  type RegistryServerResponse,
  type RegistryUpdatePlan,
  type RegistryUpdateRequest,
  type RegistryUpdatesResponse,
  type RegistryUpdateState,
  type RegistryVersionsResponse,
  type ServerEntry,
} from '@mcpier/shared';
import type { ConfigService } from '../config-service.js';
import type { Logger } from '../logger.js';
import { InvalidRequestError, NotFoundError } from '../manager/errors.js';
import { compareVersions } from '../update.js';
import { withSuffix } from '../clients/import.js';
import { RegistryNotFoundError, type RegistryClient } from './client.js';
import {
  buildEntry,
  describeOption,
  noticeFor,
  officialMeta,
  optionsOf,
  resultOf,
  valuesFromEntry,
  type BuiltOption,
  type CommandFor,
  type RegistryEntry,
  type RuntimeFinder,
} from './mapping.js';

export const REGISTRY_CHECK_INTERVAL_MS = 24 * 60 * 60_000;

interface StoredState {
  checkedAt?: string;
  servers: Record<
    string,
    { latest?: string; status?: 'active' | 'deprecated' | 'deleted'; statusMessage?: string; gone?: boolean }
  >;
}

export interface RegistryServiceOptions {
  client: RegistryClient;
  config: ConfigService;
  logger: Logger;
  runtime: RuntimeFinder;
  /** `registry-check.json` in the data directory. */
  stateFile: string;
  /** The `updateCheck` setting (and whether checks may run at all here). */
  enabled: () => boolean;
  now?: () => number;
  /** Tests: what a package runs (a local fixture instead of a real package). */
  commandFor?: CommandFor;
}

const ORDER: RegistryOptionKind[] = ['remote', 'npm', 'pypi'];

export class RegistryService extends EventEmitter<{ changed: [string[]] }> {
  private state: StoredState;
  private timer: NodeJS.Timeout | undefined;
  private readonly now: () => number;

  constructor(private readonly options: RegistryServiceOptions) {
    super();
    this.now = options.now ?? Date.now;
    this.state = this.read();
  }

  private read(): StoredState {
    try {
      const parsed = JSON.parse(readFileSync(this.options.stateFile, 'utf8')) as StoredState;
      return { ...parsed, servers: parsed.servers ?? {} };
    } catch {
      return { servers: {} };
    }
  }

  private write(): void {
    const temp = `${this.options.stateFile}.tmp`;
    writeFileSync(temp, `${JSON.stringify(this.state, null, 2)}\n`);
    renameSync(temp, this.options.stateFile);
  }

  private options_(entry: RegistryEntry) {
    const built = optionsOf(entry.server, this.options.runtime, this.options.commandFor);
    built.options.sort((a, b) => ORDER.indexOf(a.option.kind) - ORDER.indexOf(b.option.kind));
    return built;
  }

  // ---- Search and details

  async search(text: string, cursor?: string): Promise<RegistrySearchResponse> {
    if (text.trim().length > 0 && text.trim().length < 3) {
      throw new InvalidRequestError('Type at least 3 characters to search the MCP registry.');
    }
    const { entries, nextCursor } = await this.options.client.search(text, cursor);
    const results: RegistrySearchResponse['results'] = [];
    const hidden: RegistrySearchResponse['hidden'] = [];
    for (const entry of entries) {
      if (officialMeta(entry).status === 'deleted') continue;
      const { options, hidden: notOffered } = this.options_(entry);
      const result = resultOf(
        entry,
        options.map((option) => option.option.kind),
        notOffered,
      );
      (options.length > 0 ? results : hidden).push(result);
    }
    return { results, hidden, ...(nextCursor ? { nextCursor } : {}) };
  }

  async server(name: string, version = 'latest'): Promise<RegistryServerResponse> {
    const entry = await this.entry(name, version);
    const { options, hidden } = this.options_(entry);
    return {
      server: resultOf(
        entry,
        options.map((option) => option.option.kind),
        hidden,
      ),
      ...(entry.server.websiteUrl ? { websiteUrl: entry.server.websiteUrl } : {}),
      ...(entry.server.repository?.url ? { repositoryUrl: entry.server.repository.url } : {}),
      options: options.map((option) => option.option),
      hiddenOptions: hidden,
    };
  }

  async versions(name: string): Promise<RegistryVersionsResponse> {
    const list = await this.options.client.versions(name).catch((error: unknown) => {
      if (error instanceof RegistryNotFoundError)
        throw new NotFoundError(`The MCP registry has no server named "${name}".`);
      throw error;
    });
    return {
      name,
      versions: list
        .filter((entry) => officialMeta(entry).status !== 'deleted')
        .map((entry) => {
          const meta = officialMeta(entry);
          return {
            version: entry.server.version,
            status: meta.status ?? 'active',
            isLatest: meta.isLatest === true,
            ...(meta.publishedAt ? { publishedAt: meta.publishedAt } : {}),
          };
        })
        .sort((a, b) => compareVersions(b.version, a.version)),
    };
  }

  private async entry(name: string, version: string, fresh = false): Promise<RegistryEntry> {
    try {
      const entry = await this.options.client.version(name, version, fresh);
      if (officialMeta(entry).status === 'deleted') throw new RegistryNotFoundError('');
      return entry;
    } catch (error) {
      if (error instanceof RegistryNotFoundError) {
        throw new NotFoundError(
          `The MCP registry has no server named "${name}"${version === 'latest' ? '' : ` at version ${version}`}.`,
        );
      }
      throw error;
    }
  }

  private choose(entry: RegistryEntry, kind?: RegistryOptionKind): BuiltOption {
    const { options } = this.options_(entry);
    if (kind !== undefined && !REGISTRY_OPTION_KINDS.includes(kind)) {
      throw new InvalidRequestError(`"option" must be one of: ${REGISTRY_OPTION_KINDS.join(', ')}.`);
    }
    const usable = options.filter((option) => option.option.available);
    const chosen = kind ? options.find((option) => option.option.kind === kind) : (usable[0] ?? options[0]);
    if (!chosen) {
      throw new InvalidRequestError(
        kind
          ? `"${entry.server.name}" cannot run as ${kind} with MCPier. It offers: ${options.map((option) => option.option.kind).join(', ') || 'nothing MCPier supports'}.`
          : `"${entry.server.name}" has no way to run that MCPier supports.`,
      );
    }
    if (!chosen.option.available)
      throw new InvalidRequestError(chosen.option.unavailable ?? 'That way to run it is not available here.');
    return chosen;
  }

  /** Values given by id or key; a secret variable takes only a reference (never echoed). */
  private values(built: BuiltOption, given: Record<string, string> = {}): Record<string, string> {
    const values: Record<string, string> = {};
    for (const [key, value] of Object.entries(given)) {
      const variable =
        built.option.variables.find((entry) => entry.id === key) ??
        built.option.variables.find((entry) => entry.key === key);
      if (!variable) {
        throw new InvalidRequestError(
          `"${key}" is not a variable of this server. Its variables: ${built.option.variables.map((entry) => entry.key).join(', ') || 'none'}.`,
        );
      }
      if (variable.secret && !isSecretRef(value, variable.location === 'header' ? 'header' : 'env')) {
        throw new InvalidRequestError(
          `"${variable.key}" is a secret, so it takes only a reference: ${variable.key}=secret:<name>. Store the value first with: mcpier secret set <name>`,
        );
      }
      values[variable.id] = value;
    }
    return values;
  }

  private missing(built: BuiltOption, values: Record<string, string>): string[] {
    return built.option.variables
      .filter((variable) => variable.required && !variable.default && !values[variable.id])
      .map((variable) => variable.id);
  }

  async prefill(request: RegistryPrefillRequest): Promise<RegistryPrefillResponse> {
    const entry = await this.entry(request.name, request.version ?? 'latest');
    const built = this.choose(entry, request.option);
    const values = this.values(built, request.values);
    const taken = new Set(this.options.config.config.servers.map((server) => server.name));
    const lastPart = request.name.split('/').pop() ?? request.name;
    let name = request.as ?? withSuffix(slugify(lastPart) || slugify(request.name) || 'server', taken);
    if (request.as !== undefined) {
      const problem = slugProblem(name);
      if (problem) throw new InvalidRequestError(`"${name}" cannot be a server name: it ${problem}.`);
      if (taken.has(name)) throw new InvalidRequestError(`A server named "${name}" already exists.`);
      name = request.as;
    }
    const registry = { name: entry.server.name, version: entry.server.version, option: built.option.kind };
    return {
      entry: {
        name,
        ...(entry.server.description ? { description: entry.server.description } : {}),
        // URL and argument parts still without a value stay visible (`{name}`, `<hint>`), never dropped.
        ...buildEntry(built, values, true),
        registry,
      },
      option: built.option,
      registry,
      notice: noticeFor(built, values),
      missing: this.missing(built, values),
    };
  }

  // ---- Updates (decision 17)

  private registryServers(config: McpierConfig = this.options.config.config): ServerEntry[] {
    return config.servers.filter((server) => server.registry !== undefined);
  }

  status(): RegistryUpdatesResponse {
    return {
      enabled: this.options.enabled(),
      ...(this.state.checkedAt ? { checkedAt: this.state.checkedAt } : {}),
      servers: this.registryServers().map((server) => this.stateOf(server)),
    };
  }

  private stateOf(server: ServerEntry): RegistryUpdateState {
    const registry = server.registry!;
    const known = this.state.servers[server.name];
    const note = known?.gone
      ? 'This server is no longer in the MCP registry.'
      : known?.status === 'deprecated'
        ? `Deprecated in the MCP registry${known.statusMessage ? `: ${known.statusMessage}` : '.'}`
        : undefined;
    const available =
      !note && known?.latest !== undefined && compareVersions(known.latest, registry.version) > 0;
    return {
      server: server.name,
      registry: {
        name: registry.name,
        version: registry.version,
        option: registry.option as RegistryOptionKind,
      },
      ...(known?.latest ? { latest: known.latest } : {}),
      available,
      ...(known?.status ? { status: known.status } : {}),
      ...(note ? { note } : {}),
    };
  }

  /** Asks the registry for each registry server's latest version (never when checks are off). */
  async check(): Promise<RegistryUpdatesResponse> {
    if (!this.options.enabled()) return this.status();
    const changed: string[] = [];
    for (const server of this.registryServers()) {
      const before = JSON.stringify(this.state.servers[server.name] ?? {});
      try {
        const entry = await this.options.client.version(server.registry!.name, 'latest', true);
        const meta = officialMeta(entry);
        this.state.servers[server.name] = {
          latest: entry.server.version,
          status: meta.status ?? 'active',
          ...(meta.statusMessage ? { statusMessage: meta.statusMessage } : {}),
        };
      } catch (error) {
        if (error instanceof RegistryNotFoundError) this.state.servers[server.name] = { gone: true };
        else continue; // Unreachable: logged by the client; the last answer stays.
      }
      if (JSON.stringify(this.state.servers[server.name]) !== before) changed.push(server.name);
    }
    this.state.checkedAt = new Date(this.now()).toISOString();
    try {
      this.write();
    } catch (error) {
      this.options.logger.warn(
        { err: { message: (error as Error).message } },
        'Could not save the registry check',
      );
    }
    if (changed.length > 0) this.emit('changed', changed);
    return this.status();
  }

  /** Checks at start when the last check is a day old, then once a day. */
  start(): void {
    const last = this.state.checkedAt ? Date.parse(this.state.checkedAt) : 0;
    const due = Math.max(0, last + REGISTRY_CHECK_INTERVAL_MS - this.now());
    const run = () => {
      if (this.registryServers().length > 0) void this.check().catch(() => {});
      this.timer = setTimeout(run, REGISTRY_CHECK_INTERVAL_MS);
      this.timer.unref();
    };
    this.timer = setTimeout(run, due);
    this.timer.unref();
  }

  close(): void {
    if (this.timer) clearTimeout(this.timer);
  }

  private stored(serverName: string): ServerEntry & { registry: NonNullable<ServerEntry['registry']> } {
    const server = this.options.config.config.servers.find((entry) => entry.name === serverName);
    if (!server) throw new NotFoundError(`No server named "${serverName}".`);
    if (!server.registry)
      throw new InvalidRequestError(
        `"${serverName}" was not added from the MCP registry, so it has no registry version to update.`,
      );
    return server as ServerEntry & { registry: NonNullable<ServerEntry['registry']> };
  }

  private async updateParts(serverName: string, to?: string) {
    const server = this.stored(serverName);
    const target = to ?? this.state.servers[serverName]?.latest;
    if (!target)
      throw new InvalidRequestError(
        `No newer version of "${serverName}" is known. Check for updates first, or give the version.`,
      );
    const [old, next] = await Promise.all([
      this.entry(server.registry.name, server.registry.version).catch(() => undefined),
      this.entry(server.registry.name, target, true),
    ]);
    const kind = server.registry.option as RegistryOptionKind;
    const after = this.options_(next).options.find((option) => option.option.kind === kind);
    if (!after)
      throw new InvalidRequestError(
        `Version ${target} of "${server.registry.name}" cannot run as ${kind} anymore. Add it again with another way to run it.`,
      );
    const before = old ? this.options_(old).options.find((option) => option.option.kind === kind) : undefined;
    const current = before ? valuesFromEntry(before, server as unknown as Record<string, unknown>) : {};
    const oldIds = new Set(before?.option.variables.map((variable) => variable.id) ?? []);
    const newIds = new Set(after.option.variables.map((variable) => variable.id));
    return {
      server,
      target,
      before,
      after,
      current,
      added: after.option.variables.filter((variable) => !oldIds.has(variable.id)),
      removed: (before?.option.variables ?? []).filter((variable) => !newIds.has(variable.id)),
    };
  }

  private describeStored(server: ServerEntry): string {
    return server.transport === 'http'
      ? server.url
      : [server.command, ...server.args].map((part) => (/[\s"]/.test(part) ? `"${part}"` : part)).join(' ');
  }

  async planUpdate(serverName: string, to?: string): Promise<RegistryUpdatePlan> {
    const parts = await this.updateParts(serverName, to);
    const required = this.missing(parts.after, parts.current);
    return {
      server: serverName,
      from: parts.server.registry.version,
      to: parts.target,
      before: this.describeStored(parts.server),
      after: describeOption(parts.after, parts.current),
      added: parts.added,
      removed: parts.removed,
      required,
      inputs: parts.after.option.variables.filter(
        (variable) => parts.added.includes(variable) || required.includes(variable.id),
      ),
    };
  }

  /** Rewrites the entry for the new version (the manager restarts it), keeping every value set. */
  async update(serverName: string, request: RegistryUpdateRequest): Promise<ServerEntry> {
    const parts = await this.updateParts(serverName, request.to);
    const given = this.values(parts.after, request.values);
    const values = { ...parts.current, ...given };
    const missing = this.missing(parts.after, values);
    if (missing.length > 0) {
      const keys = missing.map(
        (id) => parts.after.option.variables.find((variable) => variable.id === id)?.key ?? id,
      );
      throw new InvalidRequestError(`Version ${parts.target} needs a value for: ${keys.join(', ')}.`);
    }
    const rebuilt = buildEntry(parts.after, values);
    let saved: ServerEntry | undefined;
    await this.options.config.update((draft) => {
      const index = draft.servers.findIndex((entry) => entry.name === serverName);
      if (index === -1) throw new NotFoundError(`No server named "${serverName}".`);
      const stored = draft.servers[index] as unknown as Record<string, unknown>;
      const ownEnv = new Set(
        (parts.before?.slots ?? []).filter((slot) => slot.location === 'env').map((slot) => slot.key),
      );
      const ownHeaders = new Set(
        (parts.before?.slots ?? []).filter((slot) => slot.location === 'header').map((slot) => slot.key),
      );
      const keep = (map: unknown, own: Set<string>) =>
        Object.fromEntries(
          Object.entries((map ?? {}) as Record<string, string>).filter(([key]) => !own.has(key)),
        );
      const next: Record<string, unknown> = {
        ...stored,
        ...rebuilt,
        registry: { ...(stored.registry as object), version: parts.target },
      };
      if (rebuilt.transport === 'stdio')
        next.env = { ...keep(stored.env, ownEnv), ...(rebuilt.env as object) };
      else next.headers = { ...keep(stored.headers, ownHeaders), ...(rebuilt.headers as object) };
      draft.servers[index] = next as unknown as McpierConfig['servers'][number];
      saved = next as unknown as ServerEntry;
    });
    this.options.logger.info(
      { server: serverName, from: parts.server.registry.version, to: parts.target },
      'Registry server updated',
    );
    this.emit('changed', [serverName]);
    return saved!;
  }
}

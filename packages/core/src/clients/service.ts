// Apply to client, Undo and Restore (Sprint 10, decisions 2 to 8; decision records D-108 to
// D-113). Every write is planned first: the plan is computed from the file as it is (and its hash),
// and its preview names the entries added, changed and removed, with the full content of MCPier's
// own entries only. A confirmed plan backs the file up, edits it in place (every other byte kept),
// writes a temporary file in the same folder and renames it into place, reads it back, and puts the
// backup back if the change did not apply. Nothing in MCPier writes a client file except a
// confirmed plan.
import { randomBytes } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import {
  CLIENT_IDS,
  CLIENT_LABELS,
  clientUnavailable,
  DEFAULT_PROFILE,
  DUPLICATE_NOTE,
  isClientId,
  type ApplyPlanRequest,
  type ClientBackup,
  type ClientChange,
  type ClientChangeKind,
  type ClientEntrySpec,
  type ClientId,
  type ClientPlanPreview,
  type ClientStatus,
  type ImportPlanRequest,
  type ImportPreviewServer,
} from '@mcpier/shared';
import type { Logger } from '../logger.js';
import type { FileSecurity } from '../platform/index.js';
import {
  documentFromBytes,
  hasContainer,
  hashBytes,
  readClientDocument,
  renderEdits,
  type ClientDocument,
  type DocumentEntry,
  type EntryEdit,
} from './document.js';
import { entryStates, pointsAtMcpier, profileFromName, recognise } from './recognise.js';
import {
  assertClientPathAllowed,
  clientFolders,
  clientTargets,
  isForbiddenClientPath,
  type ClientTarget,
} from './targets.js';
import { getPlatform } from '../platform/index.js';

export const PLAN_TTL_MS = 10 * 60_000;
export const BACKUPS_KEPT = 20;
const CHANGES_KEPT = 500;

export type ClientErrorCode =
  | 'not_found'
  | 'not_installed'
  | 'unreadable'
  | 'blocked'
  | 'invalid'
  | 'plan_expired'
  | 'file_changed'
  | 'confirmation_required'
  | 'write_failed';

/** A refusal with a message meant for the user, as is. */
export class ClientError extends Error {
  constructor(
    readonly code: ClientErrorCode,
    message: string,
    /** For `file_changed`: a fresh preview of the same request. */
    readonly preview?: ClientPlanPreview,
  ) {
    super(message);
    this.name = 'ClientError';
  }
}

/** The MCPier side of an Import (servers and secrets), computed from the client's entries. */
export interface ImportDraft {
  servers: ImportPreviewServer[];
  /** Adds the selected servers to MCPier (secrets first); throws if it cannot. Returns their names. */
  commit: () => Promise<string[]>;
}

export interface ClientImporter {
  draft(
    client: ClientId,
    entries: { key: string; value: unknown }[],
    request: ImportPlanRequest,
  ): Promise<ImportDraft>;
}

export interface ClientServiceOptions {
  dataDir: string;
  /** Where client folders are (APPDATA, LOCALAPPDATA, USERPROFILE, or the test stand-in). */
  env?: NodeJS.ProcessEnv;
  files: Pick<FileSecurity, 'restrictToCurrentUser' | 'replaceFile'>;
  logger: Logger;
  now?: () => number;
  /** MCPier's entry for a client and profile (the snippet generator), or why it cannot be given. */
  expected: (client: ClientId, profile: string) => ClientEntrySpec | string;
  /** The port MCPier listens on: tells its own entry from another local server's. */
  port?: number;
  /** The named profiles that exist. */
  profiles: () => string[];
  importer?: ClientImporter;
  /** Tests only: runs right after the new file is renamed into place (to simulate a bad write). */
  faults?: { afterWrite?: (file: string) => void };
}

interface Plan {
  preview: ClientPlanPreview;
  target: ClientTarget;
  hash: string;
  edits: EntryEdit[];
  /** A Restore: the whole file is replaced by these bytes. */
  restore?: { bytes: Buffer; name: string };
  undoes?: string;
  /** An Undo of a file that is still as the change left it: these bytes, from before the change. */
  original?: Buffer;
  /** An Undo: the change also added the member that holds servers, so it goes when it is left empty. */
  dropContainer?: boolean;
  import?: ImportDraft;
  expires: number;
  /** The same request again, on the file as it is now (a fresh preview after a refusal). */
  replan: () => Promise<Plan>;
}

interface ChangesFile {
  version: 1;
  changes: ClientChange[];
}

const sortKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((key) => [key, sortKeys((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
};
export const sameValue = (a: unknown, b: unknown) =>
  JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));

const extensionOf = (target: ClientTarget) => (target.format === 'toml' ? 'toml' : 'json');

export class ClientService {
  private readonly plans = new Map<string, Plan>();
  private readonly env: NodeJS.ProcessEnv;
  private readonly now: () => number;
  readonly backupsRoot: string;
  readonly changesFile: string;
  /** Called after every change (the `clients_changed` event). */
  onChange: (change: ClientChange) => void = () => {};

  constructor(private readonly options: ClientServiceOptions) {
    this.env = options.env ?? process.env;
    this.now = options.now ?? Date.now;
    this.backupsRoot = join(options.dataDir, 'backups', 'clients');
    this.changesFile = join(options.dataDir, 'client-changes.json');
  }

  // ---- Targets and state

  targets(): ClientTarget[] {
    const folders = clientFolders(this.env);
    return folders ? clientTargets(folders, { env: this.env }) : [];
  }

  target(client: string): ClientTarget {
    if (!isClientId(client))
      throw new ClientError('not_found', `MCPier does not know a client named "${client}".`);
    const unavailable = clientUnavailable(client, getPlatform().system);
    if (unavailable) throw new ClientError('not_found', unavailable);
    const target = this.targets().find((candidate) => candidate.client === client);
    if (!target)
      throw new ClientError(
        'not_found',
        `MCPier cannot tell where ${CLIENT_LABELS[client]} keeps its config here.`,
      );
    return target;
  }

  private profileExists = (profile: string) =>
    profile === DEFAULT_PROFILE || this.options.profiles().includes(profile);

  private stdioBlocked(client: ClientId): string | undefined {
    const expected = this.options.expected(client, DEFAULT_PROFILE);
    return typeof expected === 'string' ? expected : undefined;
  }

  list(): ClientStatus[] {
    const history = this.readChanges();
    const targets = this.targets();
    if (targets.length === 0) return [];
    return CLIENT_IDS.flatMap((client): ClientStatus[] => {
      const target = targets.find((candidate) => candidate.client === client);
      if (target) return [this.statusOf(target, history)];
      const unavailable = clientUnavailable(client, getPlatform().system);
      return unavailable ? [notHere(client, unavailable)] : [];
    });
  }

  status(client: string): ClientStatus {
    return this.statusOf(this.target(client), this.readChanges());
  }

  private statusOf(target: ClientTarget, history: ClientChange[]): ClientStatus {
    const last = [...history].reverse().find((change) => change.client === target.client);
    const base = {
      client: target.client,
      label: target.label,
      file: target.file,
      otherFiles: target.otherFiles,
      format: target.format,
      restart: target.restart,
      ...(last ? { lastChange: { id: last.id, at: last.at, kind: last.kind } } : {}),
    };
    if (isForbiddenClientPath(target.file, this.env)) {
      return { ...base, found: false, fileExists: false, state: 'guarded', entries: [], servers: [] };
    }
    const document = readClientDocument(target, this.env);
    const blocked = this.stdioBlocked(target.client);
    const common = {
      ...base,
      found: document.folderExists,
      fileExists: document.exists,
      ...(blocked ? { blocked } : {}),
    };
    if (!document.folderExists) return { ...common, state: 'not_found', entries: [], servers: [] };
    if (!document.parsed.ok) {
      return {
        ...common,
        state: 'unreadable',
        parseError: { line: document.parsed.line, column: document.parsed.column },
        entries: [],
        servers: [],
      };
    }
    if (document.parsed.unsupported)
      return { ...common, state: 'ok', blocked: document.parsed.unsupported, entries: [], servers: [] };
    const recognised = recognise(document.parsed.entries, this.options.port);
    const ours = new Set(recognised.map((entry) => entry.name));
    return {
      ...common,
      state: 'ok',
      entries: entryStates({
        recognised,
        expected: (profile) => this.options.expected(target.client, profile),
        profileExists: this.profileExists,
      }),
      servers: [...document.parsed.entries.keys()].filter((name) => !ours.has(name)),
    };
  }

  // ---- Plans

  private readFor(
    target: ClientTarget,
  ): ClientDocument & { parsed: { ok: true; entries: Map<string, DocumentEntry> } } {
    const document = readClientDocument(target, this.env);
    if (!document.exists && lstatSync(target.file, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new ClientError(
        'unreadable',
        `${target.file} is a link to ${readlinkSync(target.file)}, which does not exist. Create that file, or remove the link.`,
      );
    }
    if (!document.folderExists) {
      throw new ClientError(
        'not_installed',
        `${target.label} was not found here (no ${target.folder}), so MCPier cannot apply to it. MCPier never creates a client's folder.`,
      );
    }
    if (!document.parsed.ok) {
      throw new ClientError(
        'unreadable',
        `${target.file} does not parse (line ${document.parsed.line}, column ${document.parsed.column}), so MCPier will not change it. Fix the file first; ${target.label} cannot read it either.`,
      );
    }
    this.refuseUnsupported(document);
    return document as ClientDocument & { parsed: { ok: true; entries: Map<string, DocumentEntry> } };
  }

  private refuseUnsupported({ parsed, target }: ClientDocument): void {
    if (parsed.ok && parsed.unsupported)
      throw new ClientError('blocked', `${parsed.unsupported} MCPier did not change ${target.file}.`);
  }

  /** OpenCode may have moved on to its other file since: that one is not what the change was about. */
  private refuseOtherFile(target: ClientTarget, change: ClientChange | undefined, what: string): void {
    if (target.client !== 'opencode' || !change || getPlatform().samePath(change.file, target.file)) return;
    throw new ClientError(
      'invalid',
      `${what} ${change.file}, but ${target.label} now uses ${target.file}, so nothing was changed.`,
    );
  }

  private expectedOrThrow(client: ClientId, profile: string): ClientEntrySpec {
    const expected = this.options.expected(client, profile);
    if (typeof expected === 'string') throw new ClientError('blocked', expected);
    return expected;
  }

  private checkProfiles(profiles: readonly string[]): string[] {
    const list = profiles.length > 0 ? [...new Set(profiles)] : [DEFAULT_PROFILE];
    for (const profile of list) {
      if (!this.profileExists(profile))
        throw new ClientError('invalid', `MCPier has no profile named "${profile}".`);
    }
    return list;
  }

  /** MCPier's entries for the profiles: set, unless already set up. Also the chosen other-named ones. */
  private applyEdits(
    target: ClientTarget,
    document: { parsed: { ok: true; entries: Map<string, DocumentEntry> } },
    profiles: string[],
    others: readonly string[],
  ): { edits: EntryEdit[]; ours: Record<string, unknown>; notes: string[] } {
    const entries = document.parsed.entries;
    const recognised = recognise(entries, this.options.port);
    const states = entryStates({
      recognised,
      expected: (profile) => this.options.expected(target.client, profile),
      profileExists: this.profileExists,
    });
    const edits: EntryEdit[] = [];
    const ours: Record<string, unknown> = {};
    const notes: string[] = [];
    const editableOrThrow = (name: string) => {
      if (entries.get(name)?.editable === false) {
        throw new ClientError(
          'invalid',
          `The entry "${name}" in ${target.file} is not written as its own [mcp_servers.${name}] table, so MCPier will not edit it. Edit it by hand.`,
        );
      }
    };
    for (const profile of profiles) {
      const expected = this.expectedOrThrow(target.client, profile);
      ours[expected.key] = expected.value;
      const state = states.find((entry) => entry.name === expected.key);
      if (state?.state === 'set_up') continue;
      editableOrThrow(expected.key);
      edits.push({ kind: 'set', name: expected.key, value: expected.value });
      const other = recognised.filter(
        (entry) => entry.profile === profile && entry.otherName && !others.includes(entry.name),
      );
      for (const entry of other)
        notes.push(
          `"${entry.name}" also points at MCPier (${profile === DEFAULT_PROFILE ? 'the default profile' : `the profile "${profile}"`}); it is left as it is.`,
        );
    }
    for (const name of others) {
      const entry = recognised.find((candidate) => candidate.name === name);
      if (!entry)
        throw new ClientError(
          'invalid',
          `"${name}" is not an entry that points at MCPier in ${target.file}.`,
        );
      if (!this.profileExists(entry.profile))
        throw new ClientError(
          'invalid',
          `"${name}" uses the profile "${entry.profile}", which no longer exists.`,
        );
      const expected = this.expectedOrThrow(target.client, entry.profile);
      ours[name] = expected.value;
      if (states.find((state) => state.name === name)?.state === 'set_up') continue;
      editableOrThrow(name);
      edits.push({ kind: 'set', name, value: expected.value });
    }
    return { edits, ours, notes };
  }

  private newPlan(
    kind: ClientChangeKind,
    target: ClientTarget,
    document: ClientDocument,
    parts: {
      edits: EntryEdit[];
      ours: Record<string, unknown>;
      notes?: string[];
      replaced?: string[];
      restore?: { bytes: Buffer; name: string };
      undoes?: string;
      original?: Buffer;
      dropContainer?: boolean;
      import?: ImportDraft;
      names?: { added: string[]; changed: string[]; removed: string[] };
      acknowledge?: boolean;
    },
    replan: () => Promise<Plan>,
  ): Plan {
    const entries = document.parsed.ok ? document.parsed.entries : new Map<string, DocumentEntry>();
    const names = parts.names ?? {
      added: parts.edits
        .filter((edit) => edit.kind === 'set' && !entries.has(edit.name))
        .map((edit) => edit.name),
      changed: parts.edits
        .filter((edit) => edit.kind === 'set' && entries.has(edit.name))
        .map((edit) => edit.name),
      removed: parts.edits
        .filter((edit) => edit.kind === 'remove' && entries.has(edit.name))
        .map((edit) => edit.name),
    };
    const id = randomBytes(12).toString('base64url');
    const expires = this.now() + PLAN_TTL_MS;
    const replaced = parts.replaced ?? [];
    const preview: ClientPlanPreview = {
      planId: id,
      kind,
      client: target.client,
      label: target.label,
      file: target.file,
      createsFile: !document.exists,
      ...names,
      ours: parts.ours,
      replaced,
      needsAcknowledge: parts.acknowledge ?? replaced.length > 0,
      nothingToDo:
        parts.restore === undefined &&
        names.added.length + names.changed.length + names.removed.length === 0 &&
        !(parts.import?.servers.some((server) => server.selected && !server.error) ?? false),
      restart: target.restart,
      notes: parts.notes ?? [],
      expiresAt: new Date(expires).toISOString(),
      ...(parts.import ? { servers: parts.import.servers } : {}),
    };
    const plan: Plan = {
      preview,
      target,
      hash: document.hash,
      edits: parts.edits,
      ...(parts.restore ? { restore: parts.restore } : {}),
      ...(parts.undoes ? { undoes: parts.undoes } : {}),
      ...(parts.original ? { original: parts.original } : {}),
      ...(parts.dropContainer ? { dropContainer: true } : {}),
      ...(parts.import ? { import: parts.import } : {}),
      expires,
      replan,
    };
    this.sweepPlans();
    this.plans.set(id, plan);
    return plan;
  }

  private sweepPlans(): void {
    const now = this.now();
    for (const [id, plan] of this.plans) if (plan.expires <= now) this.plans.delete(id);
  }

  async planApply(client: string, request: ApplyPlanRequest = {}): Promise<ClientPlanPreview> {
    return (await this.buildApply(client, request)).preview;
  }

  private async buildApply(client: string, request: ApplyPlanRequest): Promise<Plan> {
    const target = this.target(client);
    const document = this.readFor(target);
    const profiles = this.checkProfiles(request.profiles ?? []);
    const { edits, ours, notes } = this.applyEdits(target, document, profiles, request.entries ?? []);
    return this.newPlan('apply', target, document, { edits, ours, notes }, () =>
      this.buildApply(client, request),
    );
  }

  async planImport(client: string, request: ImportPlanRequest = {}): Promise<ClientPlanPreview> {
    return (await this.buildImport(client, request)).preview;
  }

  private async buildImport(client: string, request: ImportPlanRequest): Promise<Plan> {
    if (!this.options.importer) throw new ClientError('invalid', 'Import is not available here.');
    const target = this.target(client);
    const document = this.readFor(target);
    const recognised = new Set(
      recognise(document.parsed.entries, this.options.port).map((entry) => entry.name),
    );
    const theirs = [...document.parsed.entries].filter(([name]) => !recognised.has(name));
    for (const name of [...(request.servers ?? []), ...(request.remove ?? [])]) {
      if (!theirs.some(([key]) => key === name)) {
        throw new ClientError('invalid', `${target.label} has no server named "${name}" to import.`);
      }
    }
    const draft = await this.options.importer.draft(
      target.client,
      theirs.map(([key, entry]) => ({ key, value: entry.value })),
      request,
    );
    // MCPier's entry for the chosen profiles (the imported servers' profiles), unless set up.
    const profiles = this.checkProfiles(request.profiles ?? []);
    const { edits, ours, notes } = this.applyEdits(target, document, profiles, []);
    const removable = new Set(
      draft.servers
        .filter((server) => server.action === 'remove' && server.selected && !server.error)
        .map((server) => server.key),
    );
    for (const key of removable) {
      if (document.parsed.entries.get(key)?.editable === false) {
        throw new ClientError(
          'invalid',
          `The entry "${key}" in ${target.file} is not written as its own table, so MCPier will not remove it. Edit it by hand.`,
        );
      }
      edits.push({ kind: 'remove', name: key });
    }
    const skipped = draft.servers.filter(
      (server) => server.action === 'remove' && (!server.selected || server.error),
    );
    for (const server of skipped)
      notes.push(`"${server.key}" is not imported, so it is kept in ${target.label}.`);
    if (draft.servers.some((server) => server.selected && !server.error && server.action === 'keep')) {
      notes.push(DUPLICATE_NOTE);
    }
    return this.newPlan('import', target, document, { edits, ours, notes, import: draft }, () =>
      this.buildImport(client, request),
    );
  }

  async planUndo(changeId: string): Promise<ClientPlanPreview> {
    return (await this.buildUndo(changeId)).preview;
  }

  private async buildUndo(changeId: string): Promise<Plan> {
    const change = this.readChanges().find((entry) => entry.id === changeId);
    if (!change) throw new ClientError('not_found', `No client change with id "${changeId}".`);
    const target = this.target(change.client);
    this.refuseOtherFile(target, change, 'That change was made to');
    const before = this.backupEntries(target, change.backup, 'before');
    const after = this.backupEntries(target, change.backup ? afterName(change.backup) : change.id, 'after');
    const document = this.readFor(target);
    const now = document.parsed.entries;
    const edits: EntryEdit[] = [];
    const replaced: string[] = [];
    const ours: Record<string, unknown> = {};
    for (const name of change.added) {
      if (!now.has(name)) continue;
      if (!after?.has(name) || !sameValue(now.get(name)!.value, after.get(name)!.value)) replaced.push(name);
      edits.push({ kind: 'remove', name });
    }
    for (const name of [...change.changed, ...change.removed]) {
      const original = before?.get(name);
      if (!original) continue;
      if (now.has(name)) {
        const edited =
          change.removed.includes(name) ||
          !after?.has(name) ||
          !sameValue(now.get(name)!.value, after.get(name)!.value);
        if (edited) replaced.push(name);
      }
      edits.push({
        kind: 'set',
        name,
        value: original.value as Record<string, unknown>,
        ...(original.raw !== undefined ? { raw: original.raw } : {}),
      });
      if (pointsAtMcpier(original.value, this.options.port) || profileFromName(name) !== undefined)
        ours[name] = original.value;
    }
    const notes: string[] = [];
    if (change.kind === 'import' && change.servers && change.servers.length > 0) {
      notes.push(
        `The servers this Import added to MCPier (${change.servers.join(', ')}) stay in MCPier; remove them on the Servers page if you no longer want them.`,
      );
    }
    if (replaced.length > 0)
      notes.push(
        `Changed since: ${replaced.join(', ')}. Undo replaces ${replaced.length === 1 ? 'it' : 'them'}.`,
      );
    const was = change.backup ? this.copyBytes(target, change.backup) : undefined;
    const left = change.backup ? this.copyBytes(target, afterName(change.backup)) : undefined;
    return this.newPlan(
      'undo',
      target,
      document,
      {
        edits,
        ours,
        notes,
        replaced,
        undoes: change.id,
        ...(was && left && document.bytes?.equals(left) ? { original: was } : {}),
        ...(this.addedContainer(target, change, was) ? { dropContainer: true } : {}),
      },
      () => this.buildUndo(changeId),
    );
  }

  /** Whether the member that holds servers came with this change. A file that was unreadable does not say. */
  private addedContainer(target: ClientTarget, change: ClientChange, was: Buffer | undefined): boolean {
    if (change.backup === null) return change.kind === 'apply' || change.kind === 'import';
    if (!was) return false;
    const before = documentFromBytes(target, was, true);
    return before.parsed.ok && !hasContainer(before);
  }

  async planRestore(client: string, backup: string): Promise<ClientPlanPreview> {
    return (await this.buildRestore(client, backup)).preview;
  }

  private async buildRestore(client: string, backup: string): Promise<Plan> {
    const target = this.target(client);
    if (!this.listBackups(target).some((entry) => entry.name === backup)) {
      throw new ClientError('not_found', `${target.label} has no backup named "${backup}".`);
    }
    this.refuseOtherFile(
      target,
      this.readChanges().find((change) => change.backup === backup && change.client === target.client),
      'That backup is of',
    );
    const bytes = readFileSync(join(this.backupDir(target), backup));
    const restored = documentFromBytes(target, bytes, true);
    const document = readClientDocument(target, this.env);
    if (!document.folderExists)
      throw new ClientError('not_installed', `${target.label} was not found here (no ${target.folder}).`);
    this.refuseUnsupported(document);
    const was = document.parsed.ok ? document.parsed.entries : new Map<string, DocumentEntry>();
    const will = restored.parsed.ok ? restored.parsed.entries : new Map<string, DocumentEntry>();
    const names = {
      added: [...will.keys()].filter((name) => !was.has(name)),
      changed: [...will.keys()].filter(
        (name) => was.has(name) && !sameValue(was.get(name)!.value, will.get(name)!.value),
      ),
      removed: [...was.keys()].filter((name) => !will.has(name)),
    };
    const ours: Record<string, unknown> = {};
    for (const entry of recognise(will, this.options.port))
      if ([...names.added, ...names.changed].includes(entry.name)) ours[entry.name] = entry.value;
    const notes = ['Restore replaces the whole file with the backup; anything changed since is lost.'];
    if (!document.parsed.ok)
      notes.push(
        `The file does not parse now (line ${document.parsed.line}, column ${document.parsed.column}); the backup replaces it.`,
      );
    return this.newPlan(
      'restore',
      target,
      document,
      { edits: [], ours, notes, names, restore: { bytes, name: backup }, acknowledge: true },
      () => this.buildRestore(client, backup),
    );
  }

  // ---- Confirm

  async confirm(
    planId: string,
    options: { acknowledge?: boolean } = {},
  ): Promise<{ change: ClientChange; servers?: string[] }> {
    this.sweepPlans();
    const plan = this.plans.get(planId);
    if (!plan)
      throw new ClientError(
        'plan_expired',
        'This preview has expired (previews last 10 minutes). Preview the change again.',
      );
    if (plan.preview.needsAcknowledge && options.acknowledge !== true) {
      throw new ClientError(
        'confirmation_required',
        plan.restore
          ? 'Restoring a backup replaces the whole file. Confirm it again to go ahead.'
          : `Entries changed since (${plan.preview.replaced.join(', ')}) will be replaced. Confirm it again to go ahead.`,
      );
    }
    const { target } = plan;
    assertClientPathAllowed(target.file, this.env);
    if (
      target.client === 'opencode' &&
      !getPlatform().samePath(this.target(target.client).file, target.file)
    ) {
      this.plans.delete(planId);
      throw new ClientError(
        'file_changed',
        `${target.label} uses ${this.target(target.client).file} by now, so nothing was written. Preview the change again.`,
      );
    }
    const current = existsSync(target.file) ? readFileSync(target.file) : undefined;
    if (hashBytes(current) !== plan.hash) {
      this.plans.delete(planId);
      const fresh = await plan
        .replan()
        .then((next) => next.preview)
        .catch(() => undefined);
      throw new ClientError(
        'file_changed',
        `${target.file} changed since the preview, so nothing was written. Check the new preview.`,
        fresh,
      );
    }
    if (!existsSync(dirname(target.file))) {
      throw new ClientError(
        'not_installed',
        `${dirname(target.file)} does not exist; MCPier never creates a client's folder.`,
      );
    }
    this.plans.delete(planId);
    await this.prepareBackups(target);

    // Import: MCPier's own config first. If that fails, the client is not touched.
    let servers: string[] | undefined;
    if (plan.import) servers = await plan.import.commit();

    try {
      const change = this.write(plan, current, servers);
      return { change, ...(servers ? { servers } : {}) };
    } catch (error) {
      if (plan.import && error instanceof ClientError) {
        throw new ClientError(
          'write_failed',
          `The servers were added to MCPier (${(servers ?? []).join(', ') || 'none'}) and work there, but ${target.label}'s file was not changed: ${error.message}`,
        );
      }
      throw error;
    }
  }

  private write(plan: Plan, current: Buffer | undefined, servers: string[] | undefined): ClientChange {
    const { target } = plan;
    const document = documentFromBytes(target, current, true);
    const next =
      plan.restore?.bytes ??
      plan.original ??
      Buffer.from(renderEdits(document, plan.edits, plan.dropContainer), 'utf8');
    const backup = current ? this.saveBackup(target, current) : null;
    // Undoing the change that created the file, with nothing else in it since: the file goes too.
    const removeFile = this.createdFile(plan.undoes) && isEmptyClientFile(target, next);
    if (removeFile) rmSync(target.file, { force: true });
    else this.options.files.replaceFile(target.file, next);
    this.options.faults?.afterWrite?.(target.file);
    const problem = removeFile
      ? existsSync(target.file)
        ? 'the file is still there'
        : undefined
      : this.readBack(plan, next);
    if (problem) {
      // Put the file back as it was.
      if (current) this.options.files.replaceFile(target.file, current);
      else rmSync(target.file, { force: true });
      this.options.logger.warn(
        { client: target.client },
        'Client config change did not apply; the backup was put back',
      );
      throw new ClientError(
        'write_failed',
        `The change did not apply (${problem}), so ${target.file} was put back as it was.`,
      );
    }
    const id = `${new Date(this.now())
      .toISOString()
      .replace(/[-:.TZ]/g, '')
      .slice(0, 14)}-${randomBytes(3).toString('hex')}`;
    // The file right after the change, to tell later whether an entry was edited since.
    this.saveCopy(target, backup ? afterName(backup) : `${id}.after.${extensionOf(target)}`, next);
    const change: ClientChange = {
      id,
      at: new Date(this.now()).toISOString(),
      client: target.client,
      file: target.file,
      kind: plan.preview.kind,
      added: plan.preview.added,
      changed: plan.preview.changed,
      removed: plan.preview.removed,
      backup,
      ...(plan.undoes ? { undoes: plan.undoes } : {}),
      ...(servers ? { servers } : {}),
      ...(plan.restore ? { restored: plan.restore.name } : {}),
    };
    this.recordChange(change);
    this.pruneBackups(target);
    // Names only (never values).
    this.options.logger.info(
      {
        client: target.client,
        kind: change.kind,
        change: id,
        added: change.added,
        changed: change.changed,
        removed: change.removed,
      },
      'Client config changed',
    );
    this.onChange(change);
    return change;
  }

  /** Whether a recorded change made the client's file (there was none before it). */
  private createdFile(changeId: string | undefined): boolean {
    if (!changeId) return false;
    const change = this.readChanges().find((entry) => entry.id === changeId);
    return change !== undefined && change.backup === null && change.kind !== 'undo';
  }

  /** Why the file on disk is not what the plan meant, or undefined when it is. */
  private readBack(plan: Plan, written: Buffer): string | undefined {
    let bytes: Buffer;
    try {
      bytes = readFileSync(plan.target.file);
    } catch {
      return 'it could not be read back';
    }
    if (plan.restore || plan.original)
      return bytes.equals(written) ? undefined : 'the file on disk is not the backup';
    const document = documentFromBytes(plan.target, bytes, true);
    if (!document.parsed.ok)
      return `it does not parse (line ${document.parsed.line}, column ${document.parsed.column})`;
    for (const edit of plan.edits) {
      const found = document.parsed.entries.get(edit.name);
      if (edit.kind === 'remove' && found) return `"${edit.name}" is still there`;
      if (edit.kind === 'set' && (!found || !sameValue(found.value, edit.value)))
        return `"${edit.name}" is not as planned`;
    }
    return undefined;
  }

  // ---- Backups

  backupDir(target: ClientTarget): string {
    return join(this.backupsRoot, target.client);
  }

  /** The backups folder, restricted like the data directory (only the user and the system) before any copy lands in it. */
  private async prepareBackups(target: ClientTarget): Promise<void> {
    const root = join(this.options.dataDir, 'backups');
    if (!existsSync(root)) {
      mkdirSync(root);
      try {
        await this.options.files.restrictToCurrentUser(root, 'directory');
      } catch (error) {
        rmSync(root, { recursive: true, force: true });
        throw error;
      }
    }
    mkdirSync(this.backupDir(target), { recursive: true });
  }

  private ensureBackupDir(target: ClientTarget): string {
    const dir = this.backupDir(target);
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  private saveBackup(target: ClientTarget, bytes: Buffer): string {
    const dir = this.ensureBackupDir(target);
    const stamp = new Date(this.now()).toISOString().replace(/[:.]/g, '-');
    let name = `${stamp}.${extensionOf(target)}`;
    for (let n = 2; existsSync(join(dir, name)); n++) name = `${stamp}-${n}.${extensionOf(target)}`;
    writeFileSync(join(dir, name), bytes);
    return name;
  }

  private saveCopy(target: ClientTarget, name: string, bytes: Buffer): void {
    writeFileSync(join(this.ensureBackupDir(target), name), bytes);
  }

  /** A copy in the client's backups folder, or undefined when it is gone. */
  private copyBytes(target: ClientTarget, name: string): Buffer | undefined {
    const file = join(this.backupDir(target), name);
    return existsSync(file) ? readFileSync(file) : undefined;
  }

  private backupEntries(
    target: ClientTarget,
    name: string | null,
    which: 'before' | 'after',
  ): Map<string, DocumentEntry> | undefined {
    if (name === null) return which === 'before' ? new Map() : undefined;
    const file = join(
      this.backupDir(target),
      which === 'after' && !name.includes('.after.') ? `${name}.after.${extensionOf(target)}` : name,
    );
    if (!existsSync(file)) {
      if (which === 'before') {
        throw new ClientError(
          'not_found',
          `This change's backup is gone (MCPier keeps the last ${BACKUPS_KEPT} per client), so it cannot be undone.`,
        );
      }
      return undefined;
    }
    const document = documentFromBytes(target, readFileSync(file), true);
    return document.parsed.ok ? document.parsed.entries : new Map();
  }

  private listBackups(target: ClientTarget): ClientBackup[] {
    const dir = this.backupDir(target);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((name) => !name.includes('.after.'))
      .sort()
      .reverse()
      .map((name) => {
        const stats = statSync(join(dir, name));
        return { name, at: stats.mtime.toISOString(), size: stats.size };
      });
  }

  backups(client: string): ClientBackup[] {
    return this.listBackups(this.target(client));
  }

  private pruneBackups(target: ClientTarget): void {
    const dir = this.backupDir(target);
    if (!existsSync(dir)) return;
    const befores = readdirSync(dir)
      .filter((name) => !name.includes('.after.'))
      .sort();
    for (const name of befores.slice(0, Math.max(0, befores.length - BACKUPS_KEPT))) {
      rmSync(join(dir, name), { force: true });
      rmSync(join(dir, afterName(name)), { force: true });
    }
    // Copies after a change to a file that had no backup (it did not exist) follow the same limit.
    const orphans = readdirSync(dir)
      .filter((name) => name.includes('.after.') && !befores.includes(name.replace('.after', '')))
      .sort();
    for (const name of orphans.slice(0, Math.max(0, orphans.length - BACKUPS_KEPT)))
      rmSync(join(dir, name), { force: true });
  }

  // ---- History (client-changes.json: names only)

  readChanges(): ClientChange[] {
    try {
      const parsed = JSON.parse(readFileSync(this.changesFile, 'utf8')) as ChangesFile;
      return Array.isArray(parsed.changes) ? parsed.changes : [];
    } catch {
      return [];
    }
  }

  history(client?: string): ClientChange[] {
    return this.readChanges()
      .filter((change) => client === undefined || change.client === client)
      .reverse();
  }

  private recordChange(change: ClientChange): void {
    const changes = [...this.readChanges(), change].slice(-CHANGES_KEPT);
    this.options.files.replaceFile(
      this.changesFile,
      Buffer.from(`${JSON.stringify({ version: 1, changes } satisfies ChangesFile, null, 2)}\n`, 'utf8'),
    );
  }
}

/** The status of a client that does not exist on this system. */
const notHere = (client: ClientId, unavailable: string): ClientStatus => ({
  client,
  label: CLIENT_LABELS[client],
  found: false,
  file: '',
  otherFiles: [],
  fileExists: false,
  format: 'json',
  state: 'not_found',
  entries: [],
  servers: [],
  unavailable,
  restart: '',
});

/** Whether a client file holds nothing but what MCPier's own Apply writes around its entry. */
function isEmptyClientFile(target: ClientTarget, bytes: Buffer): boolean {
  const text = bytes
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trim();
  if (target.format === 'toml') return text === '';
  return text.replace(/\s+/g, '') === '{}' || text.replace(/\s+/g, '') === `{"${target.container}":{}}`;
}

/** `2026-…Z.json` → `2026-…Z.after.json`. */
function afterName(backup: string): string {
  const extension = extname(backup);
  return `${basename(backup, extension)}.after${extension}`;
}

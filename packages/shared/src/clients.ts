// Apply to client and Import from a client (Sprint 10, decision records D-108 to D-115): the
// clients MCPier can write, the states of MCPier's entries in them, plans and their previews, the
// change history and backups. Every type here carries entry names, paths and MCPier's own entries
// only: never a value of another server's entry (their env and headers may hold secrets).

export const CLIENT_IDS = [
  'claude-desktop',
  'cursor',
  'vscode',
  'copilot',
  'codex',
  'claude-code',
  'devin',
  'cline',
  'opencode',
] as const;
export type ClientId = (typeof CLIENT_IDS)[number];

export const CLIENT_LABELS: Record<ClientId, string> = {
  'claude-desktop': 'Claude Desktop',
  cursor: 'Grok Build (formerly Cursor)',
  vscode: 'VS Code',
  copilot: 'GitHub Copilot (VS Code and CLI)',
  codex: 'Codex',
  'claude-code': 'Claude Code',
  devin: 'Devin (formerly Windsurf)',
  cline: 'Cline',
  opencode: 'OpenCode',
};

export function isClientId(value: string): value is ClientId {
  return (CLIENT_IDS as readonly string[]).includes(value);
}

/** A client config file's format: JSON, JSON with comments (VS Code, OpenCode) or TOML (Codex). */
export type ClientFileFormat = 'json' | 'jsonc' | 'toml';

/**
 * - `set_up`: matches what the snippet generator gives now;
 * - `outdated`: recognised as MCPier's but different (`reasons` says how);
 * - `missing`: no recognised entry for that profile.
 */
export type ClientEntryState = 'set_up' | 'outdated' | 'missing';

export interface ClientEntryStatus {
  /** The entry's name in the client's file (`mcpier`, `mcpier-<profile>`, or another name). */
  name: string;
  /** The MCPier profile it connects to (`default` for `/mcp`). */
  profile: string;
  state: ClientEntryState;
  /** Why it is outdated, one short line each. Empty otherwise. */
  reasons: string[];
  /** Recognised because it points at MCPier, under a name that is not MCPier's own. */
  otherName: boolean;
}

/**
 * - `ok`: the file parses (or does not exist yet, and its folder does);
 * - `unreadable`: the file exists but does not parse; MCPier never writes it;
 * - `not_found`: neither the file nor its folder exists (the client is not installed here);
 * - `guarded`: not read, because the test guard forbids the real location.
 */
export type ClientFileState = 'ok' | 'unreadable' | 'not_found' | 'guarded';

export interface ClientStatus {
  client: ClientId;
  label: string;
  /** The config file or its folder exists. */
  found: boolean;
  file: string;
  /** Where else the client may keep its file (Claude Desktop's other install), for the card. */
  otherFiles: string[];
  fileExists: boolean;
  format: ClientFileFormat;
  state: ClientFileState;
  /** For `unreadable`: the parse error's position only, never the file's text. */
  parseError?: { line: number; column: number };
  /** MCPier's entries (the default profile always, as `missing` when there is none). */
  entries: ClientEntryStatus[];
  /** The names of the client's other servers (what Import can bring into MCPier). */
  servers: string[];
  /** The client does not exist on this system (why); every other field is then empty. */
  unavailable?: string;
  /** What the user must do for the client to pick a change up. */
  restart: string;
  /** Why MCPier cannot apply to this client right now (no paths for a stdio client; a layout it does not know). */
  blocked?: string;
  /** The client's latest change, for the card's restart note. */
  lastChange?: { id: string; at: string; kind: ClientChangeKind };
}

export interface ClientsResponse {
  clients: ClientStatus[];
  /** The named profiles that exist (for the Apply dialog's picker). */
  profiles: string[];
}

export type ClientChangeKind = 'apply' | 'import' | 'undo' | 'restore';

/** One change MCPier made to a client's file: names only, never values. */
export interface ClientChange {
  id: string;
  at: string;
  client: ClientId;
  file: string;
  kind: ClientChangeKind;
  added: string[];
  changed: string[];
  removed: string[];
  /** The backup taken just before the change (a file name in the client's backups folder), or null when the file did not exist. */
  backup: string | null;
  /** For an Undo: the change it reversed. */
  undoes?: string;
  /** For an Import: the servers added to MCPier (an Undo leaves them there). */
  servers?: string[];
  /** For a Restore: the backup put back. */
  restored?: string;
}

export interface ClientHistoryResponse {
  changes: ClientChange[];
}

export interface ClientBackup {
  /** The backup's file name in `<data>\backups\clients\<client>\`. */
  name: string;
  at: string;
  size: number;
}

export interface ClientBackupsResponse {
  client: ClientId;
  backups: ClientBackup[];
}

/** What a plan will do, shown before anything is written (decision 6). */
export interface ClientPlanPreview {
  planId: string;
  kind: ClientChangeKind;
  client: ClientId;
  label: string;
  file: string;
  /** The file does not exist yet and will be created (its folder exists). */
  createsFile: boolean;
  added: string[];
  changed: string[];
  removed: string[];
  /** The full content of MCPier's own entries as they will be written, by name. */
  ours: Record<string, unknown>;
  /** Entries edited since the change being undone (or differing from the backup): replaced on confirm. */
  replaced: string[];
  /** A second confirmation is needed (`acknowledge: true`): replaced entries, or a Restore. */
  needsAcknowledge: boolean;
  /** Nothing would change (every chosen entry is already set up). */
  nothingToDo: boolean;
  restart: string;
  notes: string[];
  expiresAt: string;
  /** For an Import: each of the client's servers and what happens to it. */
  servers?: ImportPreviewServer[];
}

export type ImportServerAction = 'keep' | 'remove';

export interface ImportPreviewServer {
  /** The entry's name in the client. */
  key: string;
  /** Its name in MCPier, with a collision suffix when needed. */
  name: string;
  transport: 'stdio' | 'http';
  /** Brought into MCPier by this Import. */
  selected: boolean;
  /** What happens to it in the client. */
  action: ImportServerAction;
  /** Plain credential values will be stored in Credential Manager. */
  secrets: boolean;
  /** An OAuth sign-in was detected. */
  oauth: boolean;
  /** Fields MCPier does not use, by name. */
  ignored: string[];
  notes: string[];
  /** The named profiles it will join. */
  profiles: string[];
  /** Its command depends on the client's own working folder (relative paths). */
  workingFolder: boolean;
  /** Why it cannot be imported (it is then left alone). */
  error?: string;
}

export interface ApplyPlanRequest {
  /** One entry per profile; default: the default profile. */
  profiles?: string[];
  /** Recognised entries under other names to update too. */
  entries?: string[];
}

export interface ImportPlanRequest {
  /** The client's servers to bring into MCPier (by their name in the client); default: all. */
  servers?: string[];
  /** The servers the client should no longer have (by name); the rest are kept. */
  remove?: string[];
  /** The named profiles the imported servers join; MCPier's entry for each is added (default profile when empty). */
  profiles?: string[];
}

export interface ConfirmPlanRequest {
  /** The second confirmation (a Restore, or entries changed since). */
  acknowledge?: boolean;
}

export interface ConfirmPlanResponse {
  change: ClientChange;
  restart: string;
  /** For an Import: the servers created in MCPier. */
  servers?: string[];
}

/** One line for the preview of an Import that keeps servers in the client. */
export const DUPLICATE_NOTE =
  'Servers kept in the client stay there too, so the client will see their tools twice: directly and through MCPier.';

export const CLIENT_API_PATHS = {
  list: '/api/clients',
  history: '/api/clients/history',
  applyPlan: (client: string) => `/api/clients/${encodeURIComponent(client)}/apply/plan`,
  importPlan: (client: string) => `/api/clients/${encodeURIComponent(client)}/import/plan`,
  confirm: (planId: string) => `/api/clients/plans/${encodeURIComponent(planId)}/confirm`,
  undoPlan: (changeId: string) => `/api/clients/changes/${encodeURIComponent(changeId)}/undo/plan`,
  backups: (client: string) => `/api/clients/${encodeURIComponent(client)}/backups`,
  restorePlan: (client: string, backup: string) =>
    `/api/clients/${encodeURIComponent(client)}/backups/${encodeURIComponent(backup)}/restore/plan`,
} as const;

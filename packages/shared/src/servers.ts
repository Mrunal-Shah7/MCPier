import type { ServerEntry } from './config.js';
import type { ToolUi } from './apps.js';
import type { AccountSummary } from './accounts.js';
import type { ChangeCounts } from './changes.js';

/** Server statuses, as in SPEC section 6.3. */
export const SERVER_STATUSES = ['starting', 'ready', 'needs_auth', 'error', 'crashed', 'stopped'] as const;
export type ServerStatus = (typeof SERVER_STATUSES)[number];

export interface ServerStatusInfo {
  state: ServerStatus;
  /** Short human-readable detail: the last error, the missing secret name, and so on. */
  detail?: string;
  /** The readable sentence inside `detail` (`cleanErrorMessage`), only when it differs from it. */
  detailMessage?: string;
  /** When the server entered this status (ISO 8601). */
  since: string;
}

export interface ServerSummary {
  name: string;
  transport: 'stdio' | 'http';
  description?: string;
  enabled: boolean;
  status: ServerStatusInfo;
  /** Protocol version negotiated on the current (or last) connection. */
  protocolVersion?: string;
  tools: { total: number; enabled: number };
  /** How many enabled tools send a card (MCP Apps); absent when none do. */
  cards?: number;
  /** Seconds since the current connection became ready (only while ready). */
  uptimeSeconds?: number;
  /** The server's cached logo (`GET /api/servers/:name/icon`). */
  icon?: ServerIconInfo;
  /**
   * The named profiles that include this server (the server list and detail routes; the
   * default profile includes every server and is not listed).
   */
  profiles?: string[];
  /** Its accounts, "default" first; absent while it has only the default one. */
  accounts?: AccountSummary[];
  /**
   * The account its tools come from while its own (whose state `status` is) needs sign-in: its
   * default account, connected and ready. Absent otherwise.
   */
  toolsFrom?: string;
  /** Tool changes the owner has not marked as seen (change 029); absent when there are none. */
  changes?: ChangeCounts;
  /**
   * The skills it publishes and how many of them are on (0 while the server's are not offered, change
   * 028); absent when it publishes none.
   */
  skills?: { total: number; on: number };
}

/**
 * Where a server's logo came from, in order of preference: the entry's `icon` field, the
 * server's own `serverInfo.icons`, the favicon of its `serverInfo.websiteUrl`, or the favicon of
 * its URL's site (HTTP servers).
 */
export const ICON_SOURCES = ['config', 'server', 'website', 'domain'] as const;
export type IconSource = (typeof ICON_SOURCES)[number];

export interface ServerIconInfo {
  /** An icon is cached and served; otherwise the dashboard draws the letter tile. */
  available: boolean;
  source?: IconSource;
  /** Changes whenever the icon does: added as `?v=` to bust the browser's cache. */
  etag?: string;
  /** Present when the server gave separate light and dark icons. */
  themes?: ('light' | 'dark')[];
}

/** One tool in the catalog. */
export interface ToolInfo {
  /** `server__tool`. */
  fullName: string;
  server: string;
  /** The tool's name on its server. */
  name: string;
  title?: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  /** False when the server is disabled or the tool is in the server's `disabledTools`. */
  enabled: boolean;
  /** False when the server is not `ready`; the tool is the last known definition. */
  available: boolean;
  /** Set when the upstream name breaks MCPier's naming rule; the tool is kept and callable. */
  flag?: string;
  /** The call a script writes, with TypeScript types (server detail and tool list routes; Sprint 9). */
  signature?: string;
  /** The tool's card (MCP Apps `_meta.ui`): its `ui://` resource and who may call it. */
  ui?: ToolUi;
}

export interface ServerDetail {
  server: ServerSummary;
  /** The entry exactly as stored in config.json: secret references are never resolved. */
  config: ServerEntry;
  tools: ToolInfo[];
}

/** Separator between server and tool in a full tool name. */
export const TOOL_NAME_SEPARATOR = '__';

/**
 * Splits `server__tool` at the first `__`. Server names never contain `__`, so this is
 * unambiguous even when the tool's own name contains one.
 */
export function splitFullToolName(fullName: string): { server: string; tool: string } | undefined {
  const index = fullName.indexOf(TOOL_NAME_SEPARATOR);
  if (index <= 0 || index + TOOL_NAME_SEPARATOR.length >= fullName.length) return undefined;
  return { server: fullName.slice(0, index), tool: fullName.slice(index + TOOL_NAME_SEPARATOR.length) };
}

export function fullToolName(server: string, tool: string): string {
  return `${server}${TOOL_NAME_SEPARATOR}${tool}`;
}

// The call log and search log (Sprint 6): what the admin API and the dashboard see. Records
// never carry a secret value, a token, `requestState` or an elicitation answer; bodies are
// redacted before they are stored, and only when the `storeCallBodies` setting is on.
import { z } from 'zod';

/** Which side a call or search came from. */
export const CLIENT_ERAS = ['modern', 'legacy', 'admin'] as const;
export type ClientEraName = (typeof CLIENT_ERAS)[number];

export const CALL_OUTCOME_NAMES = [
  'ok',
  'tool_error',
  'validation_error',
  'not_found',
  'disabled',
  'not_ready',
  'timeout',
  'cancelled',
  'input_required',
  'failed',
  'denied',
  'blocked',
] as const;
export type CallOutcomeName = (typeof CALL_OUTCOME_NAMES)[number];

/** Outcomes that count as errors in the stats (everything but ok and input_required). */
export function isErrorOutcome(outcome: CallOutcomeName): boolean {
  return outcome !== 'ok' && outcome !== 'input_required';
}

/** A search's follow-up: the next call from the same client within 5 minutes. */
export const SEARCH_FOLLOWUPS = ['hit', 'miss', 'none', 'pending'] as const;
export type SearchFollowup = (typeof SEARCH_FOLLOWUPS)[number];

/** How long a search waits for its follow-up call. */
export const SEARCH_FOLLOWUP_WINDOW_MS = 5 * 60_000;

/** Each stored body is cut at this many bytes (UTF-8). */
export const CALL_BODY_LIMIT_BYTES = 64 * 1024;

/** Images in a result are kept apart from the text body, up to this many decoded bytes per call (change 009). */
export const CALL_IMAGE_LIMIT_BYTES = 2 * 1024 * 1024;

/** The image types the call log keeps and serves; any other (SVG among them) is only noted. */
export const CALL_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;

/** Why an image of a result was not kept: past the per-call limit, a type not shown, or data not base64. */
export type CallImageNotStored = 'over_limit' | 'type' | 'invalid';

/** One image block of a call's result, as `GET /api/calls/:id` lists it. */
export interface CallImage {
  /** The call that holds it: the call itself, or for a script one of its inner calls. */
  callId: number;
  /** Counts that call's image blocks from 0. */
  index: number;
  mimeType: string;
  /** Decoded size in bytes (0 when the data was not valid base64). */
  bytes: number;
  /** Whether its data was kept, and can be had from `CALL_LOG_PATHS.callImage`. */
  stored: boolean;
  notStored?: CallImageNotStored;
}

/** `312.4 KB` below 1 MB, else `2.6 MB` (1 KB = 1024 bytes). */
export function formatImageSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface RecordClient {
  name?: string;
  version?: string;
}

/** One call, without bodies (lists and the `call_recorded` event). */
export interface CallSummary {
  id: number;
  /** ISO 8601. */
  at: string;
  client: RecordClient;
  era: ClientEraName;
  /** The full name asked for (it may not exist). */
  tool: string;
  server?: string;
  durationMs: number;
  outcome: CallOutcomeName;
  traceId?: string;
  /** Whether arguments and result were stored for this call. */
  bodiesStored: boolean;
  /**
   * The size of the result as the caller received it (UTF-8 JSON without `_meta`; for
   * `call_tool`, after truncation). Absent for calls recorded before 1.1.0.
   */
  resultBytes?: number;
  /** `estimateTokens(resultBytes)`, computed when the record is read. */
  estimatedTokens?: number;
  /** The named profile the call came through; absent for the default profile. */
  profile?: string;
  /** A call made inside a script: the id of its `execute` row (Sprint 9). */
  parentId?: number;
  /** An `execute` call: a script, not a tool call. */
  script?: boolean;
  /**
   * A read of a server's skill, not a tool call: the file that was asked for. `tool` is then the skill's
   * id (`github:issue-triage`) and `resultBytes` the size of the file.
   */
  skill?: string;
  /** A script: how many tool calls it made. */
  innerCalls?: number;
  /** The call showed a card in the chat (MCP Apps): the card's URI, as MCPier offered it. */
  card?: string;
  /** The server's account the call used; absent for "default" (the server's own credentials). */
  account?: string;
  /**
   * A script: estimated tokens kept out of the model's context, the inner calls' result tokens
   * minus the `execute` result's tokens, never below zero.
   */
  keptOutTokens?: number;
}

/** The short error text of a failed call, raw and clean (`cleanErrorMessage`). */
export interface CallErrorFields {
  /** A short error text for failed outcomes (redacted, at most 500 characters). */
  errorText?: string;
  /** The readable sentence inside the full error text. */
  errorMessage?: string;
  /** A JSON-RPC or HTTP code found in it. */
  errorCode?: number;
}

/** A stored body: JSON text, possibly cut (then no longer valid JSON). */
export interface StoredBody {
  text: string;
  truncated: boolean;
}

/** `GET /api/calls/:id` */
export interface CallDetail extends CallSummary, CallErrorFields {
  arguments?: StoredBody;
  result?: StoredBody;
  /** A script: the tool calls it made, in order. */
  calls?: CallListItem[];
  /** A script: the searches it made (`mcp.search`). */
  searches?: number;
  /** The result's image blocks (a script: its inner calls' images, in call order); absent when none. */
  images?: CallImage[];
}

/** Which calls `GET /api/calls` lists: top-level rows (default), direct tool calls, scripts, or skill reads. */
export const CALL_KINDS = ['all', 'direct', 'script', 'skill'] as const;
export type CallKind = (typeof CALL_KINDS)[number];

/** One entry of the call list: the summary plus the short error text, raw and clean. */
export interface CallListItem extends CallSummary, CallErrorFields {}

/** `GET /api/calls` */
export interface CallListResponse {
  calls: CallListItem[];
  /** Pass as `cursor` for the next (older) page; absent on the last page. */
  nextCursor?: string;
}

/** The forms `GET /api/calls/export` and `/api/searches/export` write (change 041). */
export const CALL_EXPORT_FORMATS = ['json', 'csv'] as const;
export type CallExportFormat = (typeof CALL_EXPORT_FORMATS)[number];

/** One call of an export: as the list has it, and with `bodies=true` what was stored of it. */
export interface ExportedCall extends CallListItem {
  arguments?: StoredBody;
  result?: StoredBody;
}

/** `mcpier-calls-2026-12-28.csv` */
export function callExportFileName(
  what: 'calls' | 'searches',
  format: CallExportFormat,
  date = new Date(),
): string {
  return `mcpier-${what}-${date.toISOString().slice(0, 10)}.${format}`;
}

export interface SearchSummary {
  id: number;
  at: string;
  client: RecordClient;
  era: ClientEraName;
  query: string;
  server?: string;
  limit?: number;
  resultCount: number;
  /** Full tool names returned, in order. */
  results: string[];
  durationMs: number;
  followup: SearchFollowup;
  /** The call that followed (hit or miss). */
  followupCallId?: number;
  /** The tool that call asked for (hit or miss). */
  calledTool?: string;
  /** 1-based rank of the called tool in the results (hits only). */
  rank?: number;
  /** The size of what `search_tools` returned (absent before 1.1.0). */
  resultBytes?: number;
  estimatedTokens?: number;
  /** The named profile the search came through; absent for the default profile. */
  profile?: string;
  /** A search made inside a script (`mcp.search`): its `execute` row. */
  parentId?: number;
}

/** `GET /api/searches` */
export interface SearchListResponse {
  searches: SearchSummary[];
  nextCursor?: string;
}

export interface ServerCallStats {
  server: string;
  calls: number;
  errors: number;
  p50Ms: number;
  p95Ms: number;
  /** Estimated tokens returned by this server's calls (those with a size). */
  tokens: number;
}

/** `GET /api/calls/stats?from=&to=` */
export interface CallStatsResponse {
  from?: string;
  to?: string;
  calls: {
    total: number;
    errors: number;
    /** errors ÷ total, or null without calls. */
    errorRate: number | null;
    p50Ms: number | null;
    p95Ms: number | null;
    byOutcome: Partial<Record<CallOutcomeName, number>>;
    byServer: ServerCallStats[];
    /** Estimated tokens returned by calls with a size. */
    tokens: number;
    /** Calls recorded without a size (before 1.1.0). */
    callsWithoutSize: number;
  };
  searches: {
    total: number;
    hits: number;
    misses: number;
    none: number;
    pending: number;
    /** hits ÷ (hits + misses), or null when there is neither. */
    hitRate: number | null;
  };
  /** The 20 most recent misses: what was searched, what came back, what was called instead. */
  recentMisses: { searchId: number; at: string; query: string; results: string[]; calledTool: string }[];
}

/** `DELETE /api/calls?confirm=true` */
export interface ClearCallLogResponse {
  deletedCalls: number;
  deletedSearches: number;
}

/** Where calls and searches are recorded (`/api/status`). */
export interface CallLogState {
  store: 'sqlite' | 'log';
  /** Why the database is not used (the log recorder took over). */
  problem?: string;
}

const toolPath = (fullName: string) => (fullName.startsWith(':') ? fullName : encodeURIComponent(fullName));

/** Call log and Tester routes under /api (token or cookie required). */
export const CALL_LOG_PATHS = {
  /** `GET` (filters, cursor) and `DELETE ?confirm=true` (clear the log). */
  calls: '/api/calls',
  call: (id: number | string) => `/api/calls/${encodeURIComponent(String(id))}`,
  /** `GET` one stored image of a call's result: its bytes, with its type. */
  callImage: (id: number | string, index: number | string) =>
    `/api/calls/${encodeURIComponent(String(id))}/images/${encodeURIComponent(String(index))}`,
  stats: '/api/calls/stats',
  /** `GET` with the list's filters, `format=json|csv` and `bodies=true`: every call that matches, as a file. */
  exportCalls: '/api/calls/export',
  searches: '/api/searches',
  exportSearches: '/api/searches/export',
  /** `POST { arguments }`: the validation `call_tool` would run. */
  validate: (fullName: string) => `/api/tools/${toolPath(fullName)}/validate`,
  /** `POST` a Tester run (see `TesterCallRequest`). */
  test: (fullName: string) => `/api/tools/${toolPath(fullName)}/test`,
} as const;

/** Most calls or searches one page holds. */
export const CALL_PAGE_SIZE_MAX = 200;

/** One validation problem, placed for a form: `path` leads from the arguments to the field. */
export interface ArgumentProblem {
  path: (string | number)[];
  /** `arguments.address.zip` */
  location: string;
  message: string;
}

export const ValidateArgumentsRequestSchema = z.object({
  arguments: z.record(z.string(), z.unknown()).default({}),
});

/** `POST /api/tools/:fullName/validate` */
export type ValidateArgumentsResponse =
  | { result: 'valid' }
  | { result: 'invalid'; problems: ArgumentProblem[] }
  /** The schema could not be compiled (or is too deep): `call_tool` would not validate either. */
  | { result: 'not_validated'; reason: string };

/** The Tester's client name in the call log. */
export const TESTER_CLIENT_NAME = 'dashboard-tester';

/**
 * `model`: exactly as `call_tool` runs it (validation, truncation, `input_required`).
 * `raw`: the admin call route (no validation by MCPier, no truncation, no elicitation).
 */
export const TESTER_MODES = ['model', 'raw'] as const;
export type TesterMode = (typeof TESTER_MODES)[number];

export const TesterCallRequestSchema = z.object({
  mode: z.enum(TESTER_MODES).default('model'),
  arguments: z.record(z.string(), z.unknown()).default({}),
  /** Model mode, a retry after `input_required`: the answers, keyed like `inputRequests`. */
  inputResponses: z.record(z.string(), z.unknown()).optional(),
  /** Model mode, a retry: MCPier's signed state from the `input_required` answer, unchanged. */
  requestState: z.string().optional(),
  /**
   * Model mode: run as a client on this profile would (`default` when absent). Raw mode
   * ignores profiles.
   */
  profile: z.string().optional(),
  /** The server's account to call with (default: as a client's call would choose). */
  account: z.string().optional(),
});
export type TesterCallRequest = z.input<typeof TesterCallRequestSchema>;

/** What the result size limit cut (model mode). */
export interface TesterTruncation {
  text?: { shownBytes: number; droppedBytes: number };
  structuredDroppedBytes?: number;
}

/** `POST /api/tools/:fullName/test` */
export interface TesterCallResponse {
  mode: TesterMode;
  outcome: CallOutcomeName;
  durationMs: number;
  /**
   * What the caller gets: a tool result, or in model mode MCPier's own `input_required`
   * (`inputRequests` and the signed `requestState` to send back with the answers).
   */
  result?: Record<string, unknown>;
  truncation?: TesterTruncation;
  /** Raw mode: why there is no result. */
  error?: string;
}

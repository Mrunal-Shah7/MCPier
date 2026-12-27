import type { Logger } from '../logger.js';

/** Which side a search or call came from. */
export type ClientEra = 'modern' | 'legacy' | 'admin';

export interface ClientIdentity {
  name?: string;
  version?: string;
}

export interface SearchEvent {
  /** ISO 8601. */
  at: string;
  client: ClientIdentity;
  era: ClientEra;
  query: string;
  server?: string;
  /** The `limit` asked for, when one was given. */
  limit?: number;
  resultCount: number;
  /** Full names returned, in order. */
  results: string[];
  durationMs: number;
  /** The size of the result `search_tools` returned (UTF-8 JSON without `_meta`). */
  resultBytes?: number;
  /** The profile the search came through (`default` when absent: `/mcp`, the CLI, the dashboard). */
  profile?: string;
  /** The `execute` call this search was made from (`mcp.search` in a script). */
  parentId?: number;
}

export const CALL_OUTCOMES = [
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
export type CallOutcomeKind = (typeof CALL_OUTCOMES)[number];

export interface CallEvent {
  /** ISO 8601. */
  at: string;
  client: ClientIdentity;
  era: ClientEra;
  /** The full name the client asked for (it may not exist). */
  tool: string;
  server?: string;
  durationMs: number;
  outcome: CallOutcomeKind;
  /** The trace-id part of the request's `traceparent`, when present. */
  traceId?: string;
  /**
   * The arguments and the result as returned to the caller, **already redacted** with the
   * server's secret values (D-026) and OAuth tokens. Never `requestState`, `inputResponses` or
   * elicitation answers. A recorder stores them only when `storeCallBodies` is on.
   */
  arguments?: unknown;
  result?: unknown;
  /**
   * The size of the result exactly as the caller received it, redacted: UTF-8 JSON without
   * `_meta` (`call_tool`: after truncation), measured before any body cap. 0 when the caller got
   * no result. Recorded whether or not bodies are stored.
   */
  resultBytes?: number;
  /** A short error text for failed outcomes (redacted). */
  errorText?: string;
  /** The profile the call came through (`default` when absent). */
  profile?: string;
  /**
   * The id this call is recorded under, reserved before it ran (`reserveCallId`): an `execute`
   * call, whose tool calls point at it while it is still running.
   */
  id?: number;
  /** The `execute` call this tool call was made from (a call inside a script). */
  parentId?: number;
  /** An `execute` call (a script), not a tool call. */
  script?: boolean;
  /** A read of a server's skill, not a tool call: the file. `tool` is the skill (`github:triage`). */
  skill?: string;
  /** The card the client was shown with the result (MCP Apps), as MCPier offered its URI. */
  card?: string;
  /** The server's account the call used, when it was not "default". */
  account?: string;
}

/** The size of a result as JSON, without its top-level `_meta` (UTF-8 bytes). */
export function resultByteSize(result: unknown): number {
  if (result === undefined || result === null) return 0;
  let value = result;
  if (typeof result === 'object' && !Array.isArray(result) && '_meta' in result) {
    const { _meta: _ignored, ...rest } = result as Record<string, unknown>;
    value = rest;
  }
  try {
    return Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8');
  } catch {
    return 0;
  }
}

/**
 * Receives one event per search and per tool call. Call events may carry the arguments and
 * the result, redacted by the caller; never elicitation answers, `inputResponses` or
 * `requestState`. The gateway records to SQLite (`CallLog`); `LogRecorder` is the fallback
 * when the database cannot be used.
 */
export interface Recorder {
  searchPerformed(event: SearchEvent): void;
  toolCalled(event: CallEvent): void;
  /**
   * An id for a call that is recorded later (`execute`): its inner calls carry it as their
   * parent. Ids are never reused.
   */
  reserveCallId(): number;
}

/** The trace id of a W3C `traceparent` (`00-<trace-id>-<parent-id>-<flags>`). */
export function traceIdOf(traceparent: unknown): string | undefined {
  if (typeof traceparent !== 'string') return undefined;
  const match = /^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/i.exec(traceparent.trim());
  return match?.[1]?.toLowerCase();
}

/**
 * The fallback recorder when `mcpier.db` cannot be used: one gateway log line per event, with
 * metadata only (never bodies or error texts).
 */
export class LogRecorder implements Recorder {
  private nextId = 1;
  constructor(private readonly logger: Logger) {}

  reserveCallId(): number {
    return this.nextId++;
  }

  searchPerformed(event: SearchEvent): void {
    this.logger.info({ event: 'search', ...event }, 'Search performed');
  }

  toolCalled(event: CallEvent): void {
    const { arguments: _arguments, result: _result, errorText: _errorText, ...metadata } = event;
    this.logger.info({ event: 'call', ...metadata }, 'Tool called');
  }
}

/** Keeps events in memory (tests). */
export class MemoryRecorder implements Recorder {
  readonly searches: SearchEvent[] = [];
  readonly calls: CallEvent[] = [];
  private nextId = 1;

  reserveCallId(): number {
    return this.nextId++;
  }

  searchPerformed(event: SearchEvent): void {
    this.searches.push(event);
  }

  toolCalled(event: CallEvent): void {
    this.calls.push(event);
  }
}

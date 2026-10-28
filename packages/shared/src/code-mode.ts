// Code mode (Sprint 9): a fourth meta-tool, `execute`, runs a short script written by the model in
// a sandbox. The script reaches only its profile's tools and returns only what it chooses. One
// global setting decides what clients see.
import { z } from 'zod';
import type { CallOutcomeName } from './call-log.js';

/**
 * - `classic`: list_servers, search_tools, call_tool (exactly 1.2.0);
 * - `code`: list_servers, search_tools, execute;
 * - `both`: all four.
 */
export const CODE_MODE_EXPOSURES = ['classic', 'code', 'both'] as const;
export type CodeModeExposure = (typeof CODE_MODE_EXPOSURES)[number];

export const CODE_MODE_DEFAULTS = { exposure: 'both', maxToolCalls: 25 } as const satisfies {
  exposure: CodeModeExposure;
  maxToolCalls: number;
};

/** The fixed limits of a script (not settings). */
export const CODE_MODE_LIMITS = {
  /** Wall-clock time per script, tool calls included. */
  timeoutMs: 30_000,
  /** Sandbox memory. */
  memoryBytes: 64 * 1024 * 1024,
  /** Tool calls in flight at once within one script. */
  inFlight: 5,
  /** Scripts running at once across all clients. */
  concurrentScripts: 4,
  /** How long a script waits for a free slot before the busy error. */
  queueWaitMs: 10_000,
  /** The largest code accepted. */
  codeBytes: 100 * 1024,
  /** A tool result larger than this is refused inside a script (`too_large`). */
  resultBytes: 4 * 1024 * 1024,
  /** Captured log lines, and characters per line. */
  logLines: 200,
  logLineChars: 2_000,
} as const;

/** The effective code mode settings: what is configured, else the defaults. */
export function codeModeSettings(settings: { codeMode?: { exposure?: string; maxToolCalls?: number } }): {
  exposure: CodeModeExposure;
  maxToolCalls: number;
} {
  const exposure = settings.codeMode?.exposure;
  return {
    exposure: (CODE_MODE_EXPOSURES as readonly string[]).includes(exposure ?? '')
      ? (exposure as CodeModeExposure)
      : CODE_MODE_DEFAULTS.exposure,
    maxToolCalls: settings.codeMode?.maxToolCalls ?? CODE_MODE_DEFAULTS.maxToolCalls,
  };
}

/** Which meta-tools an exposure shows. */
export function exposedMetaTools(exposure: CodeModeExposure): string[] {
  switch (exposure) {
    case 'classic':
      return ['list_servers', 'search_tools', 'call_tool'];
    case 'code':
      return ['list_servers', 'search_tools', 'execute'];
    case 'both':
      return ['list_servers', 'search_tools', 'call_tool', 'execute'];
  }
}

/** Why a script threw a `ToolError`. */
export const TOOL_ERROR_CODES = [
  'not_found',
  'disabled',
  'not_ready',
  'invalid_arguments',
  'tool_error',
  'timeout',
  'needs_input',
  'limit',
  'too_large',
] as const;
export type ToolErrorCode = (typeof TOOL_ERROR_CODES)[number];

/** One tool call a script made (`execute`'s structured result). */
export interface ScriptToolCall {
  /** The full tool name asked for. */
  name: string;
  /** `ok`, or the `ToolError` code it threw. */
  outcome: 'ok' | ToolErrorCode;
  durationMs: number;
  /** The call log id of the call, when it was recorded. */
  callId?: number;
}

/** `execute`'s structured content. */
export interface ExecuteStructured {
  /** The script's return value (`null` when it returned nothing, failed, or was cut). */
  result: unknown;
  /** Captured console lines, `[level] text`. */
  logs: string[];
  toolCalls: ScriptToolCall[];
  /** The result was over `resultSizeLimitKb` and was cut. */
  truncated: boolean;
  /** Why the script failed (error results only). */
  error?: { name: string; message: string; line?: number; column?: number };
}

/** `POST /api/code/run`: run a script as the Tester's Script mode does. */
export const RunScriptRequestSchema = z.object({
  code: z
    .string({ error: 'must be the script as text' })
    .min(1, { error: 'must not be empty' })
    .max(CODE_MODE_LIMITS.codeBytes, { error: 'must be at most 100 KB' }),
  /** Run as a client on this profile would (`default` when absent). */
  profile: z.string().optional(),
});
export type RunScriptRequest = z.infer<typeof RunScriptRequestSchema>;

/** `POST /api/code/run` */
export interface RunScriptResponse {
  /** `ok`, or the outcome recorded for the script. */
  outcome: CallOutcomeName;
  durationMs: number;
  isError: boolean;
  /** The text the model would read. */
  text: string;
  structured: ExecuteStructured;
  /** The id of the recorded `execute` row. */
  callId?: number;
  /** Estimated tokens the script kept out of the model's context. */
  keptOutTokens?: number;
}

export const CODE_API_PATHS = {
  run: '/api/code/run',
} as const;

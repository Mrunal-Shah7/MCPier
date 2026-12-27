// `execute`, the code-mode meta-tool (Sprint 9, decision records D-100, D-101). It runs a short
// script written by the model in the QuickJS sandbox. The script reaches only its profile's tools,
// through the same functions as `call_tool`: every host call runs `runCallTool`, `searchTools` or
// `listServers` with the `execute` call's own caller (profile, era, client, trace, and a signal
// that also ends when the script stops), so validation, the disabled and not-ready checks and
// recording are exactly those of `call_tool`. The sandbox never gets the manager, the search
// index, the config or any secret: it sees tool names and JSON.
import { firewallNote, type FirewallReport } from './firewall.js';
import {
  CODE_MODE_LIMITS,
  cleanErrorMessage,
  codeModeSettings,
  type ExecuteStructured,
  type ScriptToolCall,
  type ToolErrorCode,
} from '@mcpier/shared';
import type { CodeSandbox, HostAnswer, SandboxOutcome } from '../code/sandbox.js';
import { positionInStack, prepareScript, SCRIPT_FILENAME } from '../code/prepare.js';
import { redactDeep } from '../secrets/redact.js';
import { isInputRequired, type CallToolResult } from '../upstream/types.js';
import { listServers, runCallTool, searchTools, type Caller, type MetaToolContext } from './meta-tools.js';
import { profileView } from './profiles.js';
import { resultByteSize, traceIdOf, type CallOutcomeKind } from './recorder.js';
import { truncateResult } from './truncate.js';

export interface ExecuteInput {
  code: string;
}

/** An `execute` run with what the Tester and `mcpier exec` show besides the result. */
export interface ExecuteRun {
  result: CallToolResult & { structuredContent: ExecuteStructured & Record<string, unknown> };
  outcome: CallOutcomeKind;
  durationMs: number;
  /** The id `execute` was recorded under. */
  callId: number;
}

export const NEEDS_INPUT_IN_SCRIPT =
  'This tool needs input from the user, which a script cannot ask for. Call it with call_tool instead.';

/** How long before the script's deadline a call waiting for approval gives up, so the script hears why. */
const APPROVAL_ANSWER_MARGIN_MS = 1_000;

const toolError = (name: string, code: ToolErrorCode, message: string): HostAnswer => ({
  ok: false,
  error: { name, code, message },
});

/** The text of a result's text blocks; notes for blocks a script does not get. */
export function shapeResult(result: CallToolResult): unknown {
  if (result.structuredContent !== undefined) return result.structuredContent;
  const parts: string[] = [];
  let onlyText = true;
  for (const block of Array.isArray(result.content) ? result.content : []) {
    if (block.type === 'text') {
      parts.push(block.text);
      continue;
    }
    onlyText = false;
    const bytes = resultByteSize(block);
    const size = bytes < 10_240 ? `${(bytes / 1024).toFixed(1)} KB` : `${Math.round(bytes / 1024)} KB`;
    const kind =
      block.type === 'image' || block.type === 'audio'
        ? `${block.type} (${(block as { mimeType?: string }).mimeType ?? 'unknown type'})`
        : block.type;
    parts.push(`[MCPier: a ${kind} block of ${size}, not passed into scripts]`);
  }
  const text = parts.join('\n');
  if (onlyText && text.trim() !== '') {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }
  return text;
}

/** The first text block of an error result. */
const firstText = (result: CallToolResult) =>
  (result.content?.find((block) => block.type === 'text') as { text?: string } | undefined)?.text ?? '';

/** Runs host calls at most `limit` at a time; the rest wait their turn. */
function gate(limit: number) {
  let running = 0;
  const queue: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (running >= limit) await new Promise<void>((resolve) => queue.push(resolve));
    running++;
    try {
      return await task();
    } finally {
      running--;
      queue.shift()?.();
    }
  };
}

export async function runExecute(
  ctx: MetaToolContext,
  sandbox: CodeSandbox,
  input: ExecuteInput,
  caller: Caller,
): Promise<ExecuteRun> {
  const started = performance.now();
  const callId = ctx.recorder.reserveCallId();
  const { maxToolCalls } = codeModeSettings(ctx.settings());
  const logs: string[] = [];
  const toolCalls: ScriptToolCall[] = [];
  const view = profileView(ctx.manager, ctx.profiles, caller.profile);
  // Inner calls: the same caller, without what a script cannot use (answers to an elicitation).
  const inner = (signal: AbortSignal): Caller => ({
    era: caller.era,
    client: caller.client,
    ...(caller.profile ? { profile: caller.profile } : {}),
    ...(caller.meta ? { meta: caller.meta } : {}),
    signal: caller.signal ? AbortSignal.any([caller.signal, signal]) : signal,
  });
  const inFlight = gate(CODE_MODE_LIMITS.inFlight);
  let calls = 0;
  // Tools whose results the firewall flagged (warn mode): the script's own result gets one note.
  const flagged = new Map<string, FirewallReport>();

  const call = async (
    payload: Record<string, unknown>,
    signal: AbortSignal,
    deadline: number,
  ): Promise<HostAnswer> => {
    const name = typeof payload.name === 'string' ? payload.name : '';
    const args =
      payload.arguments && typeof payload.arguments === 'object' && !Array.isArray(payload.arguments)
        ? (payload.arguments as Record<string, unknown>)
        : {};
    const account = typeof payload.account === 'string' ? payload.account : undefined;
    calls++;
    if (calls > maxToolCalls) {
      return toolError(
        name,
        'limit',
        `This script reached its limit of ${maxToolCalls} tool calls (the codeMode.maxToolCalls setting in MCPier). Make fewer calls, or return what you have.`,
      );
    }
    const started = performance.now();
    const innerId = ctx.recorder.reserveCallId();
    const answer = await inFlight(async (): Promise<HostAnswer> => {
      const run = await runCallTool(
        ctx,
        { name, arguments: args, ...(account ? { account } : {}) },
        inner(signal),
        {
          parentId: callId,
          id: innerId,
          untruncated: true,
          // A call waiting for approval in the dashboard gives up in time for the script to hear
          // why, instead of the script hitting its time limit.
          approvalWaitMs: Math.max(0, deadline - Date.now() - APPROVAL_ANSWER_MARGIN_MS),
        },
      );
      const result = run.result;
      if (run.firewall?.mode === 'warn' && !flagged.has(name)) flagged.set(name, run.firewall);
      switch (run.outcome) {
        case 'ok': {
          if (isInputRequired(result)) return toolError(name, 'needs_input', NEEDS_INPUT_IN_SCRIPT);
          if (resultByteSize(result) > CODE_MODE_LIMITS.resultBytes) {
            return toolError(
              name,
              'too_large',
              `The result of ${name} is larger than 4 MB, more than a script can take. Call it with call_tool instead.`,
            );
          }
          return { ok: true, value: shapeResult(result) };
        }
        case 'input_required':
          // Waiting for the user's approval in the dashboard: the script is told so, plainly.
          if (run.awaitingApproval)
            return toolError(name, 'needs_input', firstText(result as CallToolResult));
          return toolError(name, 'needs_input', NEEDS_INPUT_IN_SCRIPT);
        case 'not_found':
          return toolError(name, 'not_found', firstText(result as CallToolResult));
        case 'disabled':
          return toolError(name, 'disabled', firstText(result as CallToolResult));
        case 'not_ready':
          return toolError(name, 'not_ready', firstText(result as CallToolResult));
        case 'validation_error':
          return toolError(name, 'invalid_arguments', firstText(result as CallToolResult));
        case 'timeout':
        case 'cancelled':
          return toolError(name, 'timeout', firstText(result as CallToolResult));
        default:
          return toolError(
            name,
            'tool_error',
            cleanErrorMessage(firstText(result as CallToolResult)).message,
          );
      }
    });
    const record: ScriptToolCall = {
      name,
      outcome: answer.ok ? 'ok' : (answer.error.code as ToolErrorCode),
      durationMs: Math.round(performance.now() - started),
      callId: innerId,
    };
    toolCalls.push(record);
    return answer;
  };

  const host = async (
    op: string,
    payload: Record<string, unknown>,
    signal: AbortSignal,
    deadline: number,
  ): Promise<HostAnswer> => {
    if (op === 'call') return call(payload, signal, deadline);
    if (op === 'search') {
      const result = searchTools(
        ctx,
        {
          query: typeof payload.query === 'string' ? payload.query : '',
          ...(typeof payload.limit === 'number' ? { limit: payload.limit } : {}),
          ...(typeof payload.server === 'string' ? { server: payload.server } : {}),
        },
        inner(signal),
        { parentId: callId, skills: false },
      );
      return result.isError
        ? toolError('search_tools', 'invalid_arguments', firstText(result))
        : { ok: true, value: result.structuredContent };
    }
    if (op === 'listServers')
      return { ok: true, value: listServers(ctx, caller, { instructions: false }).structuredContent };
    return toolError(op, 'not_found', `There is no host function "${op}".`);
  };

  const prepared = prepareScript(input.code);
  let outcome: SandboxOutcome;
  let toModel = (position: { line: number; column: number }) => position;
  if (!prepared.ok) {
    outcome = {
      kind: 'error',
      name: 'SyntaxError',
      message: prepared.error.message,
      ...(prepared.error.line !== undefined
        ? { stack: `at ${SCRIPT_FILENAME}:${prepared.error.line}:${prepared.error.column}` }
        : {}),
    };
  } else {
    toModel = prepared.script.toModel;
    const run = await sandbox.run({
      source: prepared.script.source,
      filename: SCRIPT_FILENAME,
      toolNames: view.tools.map((tool) => tool.fullName),
      host,
      ...(caller.signal ? { signal: caller.signal } : {}),
    });
    outcome = run.outcome;
    logs.push(...run.logs);
  }

  const shaped = shapeOutcome(outcome, prepared.ok ? toModel : (position) => position, logs, toolCalls);
  if (flagged.size > 0) {
    // What the script read was cleaned of hidden characters already; the model still hears why.
    const rules = [...new Set([...flagged.values()].flatMap((found) => found.rules))];
    shaped.result.content = [
      { type: 'text', text: firewallNote([...flagged.keys()], { rules }) },
      ...shaped.result.content,
    ];
  }
  const { result: cut, report } = truncateResult(shaped.result, ctx.settings().resultSizeLimitKb);
  const cutStructured = report.text !== undefined || report.structuredDroppedBytes !== undefined;
  const result = {
    ...cut,
    structuredContent: {
      ...shaped.result.structuredContent,
      // Over the limit, the structured copy goes too, and says so; the text keeps what fits.
      ...(cutStructured ? { result: null, logs: [], truncated: true } : {}),
    },
  } as ExecuteRun['result'];

  const durationMs = Math.round(performance.now() - started);
  // Recorded after its tool calls, under the id they point at. The script is the request body,
  // redacted with every server's secret values and tokens, and capped like every body.
  const redact = (value: unknown) =>
    redactDeep(value, (text) =>
      ctx.manager.summaries().reduce((current, server) => ctx.manager.redactFor(server.name, current), text),
    );
  const recorded = redact(result);
  const traceId = traceIdOf(caller.meta?.traceparent);
  ctx.recorder.toolCalled({
    id: callId,
    script: true,
    at: new Date().toISOString(),
    client: caller.client,
    era: caller.era,
    tool: 'execute',
    durationMs,
    outcome: shaped.outcome,
    ...(traceId ? { traceId } : {}),
    arguments: redact({ code: input.code }),
    result: recorded,
    resultBytes: resultByteSize(recorded),
    ...(shaped.outcome !== 'ok' ? { errorText: redact(firstText(result)) as string } : {}),
    ...(caller.profile && caller.profile !== 'default' ? { profile: caller.profile } : {}),
  });
  return { result, outcome: shaped.outcome, durationMs, callId };
}

/** The text a model reads and the structured copy, for each way a script can end. */
function shapeOutcome(
  outcome: SandboxOutcome,
  toModel: (position: { line: number; column: number }) => { line: number; column: number },
  logs: string[],
  toolCalls: ScriptToolCall[],
): {
  result: CallToolResult & { structuredContent: ExecuteStructured & Record<string, unknown> };
  outcome: CallOutcomeKind;
} {
  const logText = logs.length > 0 ? `\n\nLogs:\n${logs.join('\n')}` : '';
  const structured = (fields: Partial<ExecuteStructured>): ExecuteStructured & Record<string, unknown> => ({
    result: null,
    logs,
    toolCalls,
    truncated: false,
    ...fields,
  });
  const failed = (
    kind: CallOutcomeKind,
    error: ExecuteStructured['error'] & object,
    text: string,
  ): ReturnType<typeof shapeOutcome> => ({
    outcome: kind,
    result: {
      content: [{ type: 'text', text: `${text}${logText}` }],
      isError: true,
      structuredContent: structured({ error }),
    },
  });
  switch (outcome.kind) {
    case 'ok': {
      const body = outcome.hasValue
        ? JSON.stringify(outcome.value, null, 2)
        : 'The script returned no value.';
      return {
        outcome: 'ok',
        result: {
          content: [{ type: 'text', text: `${outcome.hasValue ? `Result:\n${body}` : body}${logText}` }],
          structuredContent: structured({ result: outcome.hasValue ? outcome.value : null }),
        },
      };
    }
    case 'error': {
      const raw = positionInStack(outcome.stack);
      const at = raw ? toModel(raw) : undefined;
      const where = at ? ` (line ${at.line}, column ${at.column})` : '';
      const syntax = outcome.name === 'SyntaxError';
      return failed(
        'tool_error',
        { name: outcome.name, message: outcome.message, ...(at ?? {}) },
        syntax
          ? `The script could not be read: ${outcome.message}${where}.`
          : `The script failed${where}: ${outcome.name}: ${outcome.message}`,
      );
    }
    case 'timeout':
      return failed(
        'timeout',
        { name: 'TimeoutError', message: 'time limit' },
        `The script was stopped at its time limit of ${CODE_MODE_LIMITS.timeoutMs / 1000} seconds (tool calls included). Do less in one script, or make fewer calls.`,
      );
    case 'memory':
      return failed(
        'tool_error',
        { name: 'MemoryError', message: 'memory limit' },
        `The script was stopped at its memory limit of ${CODE_MODE_LIMITS.memoryBytes / 1024 / 1024} MB. Keep less data in the script at once.`,
      );
    case 'cancelled':
      return failed(
        'cancelled',
        { name: 'CancelledError', message: 'cancelled' },
        'The script was cancelled.',
      );
    case 'busy':
      return failed(
        'failed',
        { name: 'BusyError', message: 'busy' },
        `MCPier is busy running other scripts (at most ${CODE_MODE_LIMITS.concurrentScripts} at once). Try again in a moment.`,
      );
  }
}

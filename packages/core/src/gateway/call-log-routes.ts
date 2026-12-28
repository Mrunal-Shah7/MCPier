// The call log, search log, stats, argument validation and the Tester (Sprint 6). Lists and
// the stats never carry bodies; one call's detail carries its stored (already redacted)
// arguments and result.
import type { Context, Hono } from 'hono';
import {
  CALL_EXPORT_FORMATS,
  callExportFileName,
  CALL_KINDS,
  CALL_LOG_PATHS,
  CALL_OUTCOME_NAMES,
  CLIENT_NAME_HEADER,
  CODE_API_PATHS,
  RunScriptRequestSchema,
  type CallExportFormat,
  type CallKind,
  type RunScriptResponse,
  CALL_PAGE_SIZE_MAX,
  DEFAULT_PROFILE,
  SEARCH_FOLLOWUPS,
  slugProblem,
  TESTER_CLIENT_NAME,
  TesterCallRequestSchema,
  USAGE_BUCKETS,
  USAGE_PATH,
  USAGE_RANGES,
  ValidateArgumentsRequestSchema,
  type UsageBucket,
  type UsageRangeName,
  type UsageResponse,
  type CallListResponse,
  type CallOutcomeName,
  type CallStatsResponse,
  type ClearCallLogResponse,
  type SearchFollowup,
  type SearchListResponse,
  type TesterCallResponse,
  type ValidateArgumentsResponse,
} from '@mcpier/shared';
import type { Logger } from '../logger.js';
import { ConflictError, InvalidRequestError, NotFoundError } from '../manager/errors.js';
import { runCallTool } from '../meta/meta-tools.js';
import { runExecute } from '../meta/execute.js';
import { exportCalls, exportSearches, textStream } from '../store/call-export.js';
import type { CallFilter, CallLog, SearchFilter } from '../store/call-log.js';
import { rangeBounds } from '../store/usage.js';
import { isInputRequired } from '../upstream/types.js';
import type { AppServices } from './app.js';
import { rawToolCall } from './routes.js';

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new InvalidRequestError('The request body must be JSON.');
  }
}

/** `from` / `to`: an ISO 8601 time (or milliseconds since 1970). */
function timeParam(c: Context, name: 'from' | 'to'): number | undefined {
  const value = c.req.query(name);
  if (value === undefined || value === '') return undefined;
  const ms = /^\d+$/.test(value) ? Number(value) : Date.parse(value);
  if (!Number.isFinite(ms)) {
    throw new InvalidRequestError(`"${name}" must be a time in ISO 8601 form, such as 2026-10-17T09:00:00Z.`);
  }
  return ms;
}

function limitParam(c: Context): number | undefined {
  const value = c.req.query('limit');
  if (value === undefined || value === '') return undefined;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > CALL_PAGE_SIZE_MAX) {
    throw new InvalidRequestError(`"limit" must be a whole number from 1 to ${CALL_PAGE_SIZE_MAX}.`);
  }
  return limit;
}

function choiceParam<T extends string>(c: Context, name: string, allowed: readonly T[]): T | undefined {
  const value = c.req.query(name);
  if (value === undefined || value === '') return undefined;
  if (!(allowed as readonly string[]).includes(value)) {
    throw new InvalidRequestError(`"${name}" must be one of: ${allowed.join(', ')}.`);
  }
  return value as T;
}

function textParam(c: Context, name: string): string | undefined {
  const value = c.req.query(name);
  return value === undefined || value === '' ? undefined : value;
}

/** `profile`: `default` or a profile name (also one deleted since: its records stay). */
function profileParam(c: Context): string | undefined {
  const value = textParam(c, 'profile');
  if (value === undefined) return undefined;
  if (value !== DEFAULT_PROFILE && slugProblem(value)) {
    throw new InvalidRequestError('"profile" must be "default" or a profile name.');
  }
  return value;
}

/** `account`: an account name (`default` for calls made with a server's own credentials). */
function accountParam(c: Context): string | undefined {
  const value = textParam(c, 'account');
  if (value !== undefined && slugProblem(value))
    throw new InvalidRequestError('"account" must be an account name.');
  return value;
}

/** The filters of the call list, which its export takes too. */
function callFilter(c: Context): CallFilter {
  const from = timeParam(c, 'from');
  const to = timeParam(c, 'to');
  const outcome = choiceParam<CallOutcomeName>(c, 'outcome', CALL_OUTCOME_NAMES);
  const kind = choiceParam<CallKind>(c, 'kind', CALL_KINDS);
  const server = textParam(c, 'server');
  const client = textParam(c, 'client');
  const tool = textParam(c, 'tool');
  const profile = profileParam(c);
  const account = accountParam(c);
  return {
    ...(kind ? { kind } : {}),
    ...(from !== undefined ? { from } : {}),
    ...(to !== undefined ? { to } : {}),
    ...(outcome ? { outcome } : {}),
    ...(server ? { server } : {}),
    ...(client ? { client } : {}),
    ...(tool ? { tool } : {}),
    ...(profile ? { profile } : {}),
    ...(account ? { account } : {}),
  };
}

/** The filters of the search list, which its export takes too. */
function searchFilter(c: Context): SearchFilter {
  const from = timeParam(c, 'from');
  const to = timeParam(c, 'to');
  const outcome = choiceParam<SearchFollowup>(c, 'outcome', SEARCH_FOLLOWUPS);
  const client = textParam(c, 'client');
  const profile = profileParam(c);
  return {
    ...(from !== undefined ? { from } : {}),
    ...(to !== undefined ? { to } : {}),
    ...(outcome ? { outcome } : {}),
    ...(client ? { client } : {}),
    ...(profile ? { profile } : {}),
  };
}

/** The page asked for. */
function pageOf(c: Context): { limit?: number; cursor?: string } {
  const limit = limitParam(c);
  const cursor = textParam(c, 'cursor');
  return { ...(limit !== undefined ? { limit } : {}), ...(cursor ? { cursor } : {}) };
}

/** A log as a file to save. It can hold private data, so nothing on the way keeps it. */
function fileAnswer(
  c: Context,
  what: 'calls' | 'searches',
  format: CallExportFormat,
  parts: Generator<string>,
): Response {
  return c.body(textStream(parts), 200, {
    'content-type': format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
    'content-disposition': `attachment; filename="${callExportFileName(what, format)}"`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
}

const iso = (ms: number | undefined) => (ms === undefined ? undefined : new Date(ms).toISOString());

export function registerCallLogRoutes(app: Hono, services: AppServices, _logger: Logger): void {
  const { manager, meta } = services;

  /** The call log, or a clear error when `mcpier.db` could not be used (the log recorder took over). */
  const log = (): CallLog => {
    if (services.callLog) return services.callLog;
    const problem = services.status().callLog?.problem;
    throw new ConflictError(
      `The call log is not available${problem ? `: ${problem}` : ''}. Calls are recorded in the gateway log ` +
        'instead (metadata only). Run mcpier doctor for details.',
      'conflict',
    );
  };

  // ---- Calls. `stats` is registered first and ids are digits only, so the two never overlap.

  app.get(CALL_LOG_PATHS.stats, (c) => {
    const from = timeParam(c, 'from');
    const to = timeParam(c, 'to');
    const profile = profileParam(c);
    const stats = log().stats({
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
      ...(profile ? { profile } : {}),
    });
    const body: CallStatsResponse = {
      ...stats,
      ...(from !== undefined ? { from: iso(from) } : {}),
      ...(to !== undefined ? { to: iso(to) } : {}),
    };
    return c.json(body);
  });

  app.get(CALL_LOG_PATHS.calls, (c) =>
    c.json(log().listCalls({ ...callFilter(c), ...pageOf(c) }) satisfies CallListResponse),
  );

  // Every call that matches, as a file (change 041).
  app.get(CALL_LOG_PATHS.exportCalls, (c) => {
    const format = choiceParam<CallExportFormat>(c, 'format', CALL_EXPORT_FORMATS) ?? 'json';
    const bodies = choiceParam(c, 'bodies', ['true', 'false']) === 'true';
    const exportedAt = new Date(log().clock()).toISOString();
    return fileAnswer(c, 'calls', format, exportCalls(log(), callFilter(c), { format, bodies, exportedAt }));
  });

  app.get(`${CALL_LOG_PATHS.calls}/:id{[0-9]+}`, (c) => {
    const id = Number(c.req.param('id') ?? '');
    const call = Number.isSafeInteger(id) ? log().getCall(id) : undefined;
    if (!call) throw new NotFoundError(`No call with id ${c.req.param('id') ?? ''} in the call log.`);
    return c.json(call);
  });

  // One stored image of a call's result (change 009). Only the four raster types are ever stored,
  // so the bytes are never served as SVG or HTML; nosniff keeps the browser to the stated type.
  app.get(`${CALL_LOG_PATHS.calls}/:id{[0-9]+}/images/:index{[0-9]+}`, (c) => {
    const id = Number(c.req.param('id') ?? '');
    const index = Number(c.req.param('index') ?? '');
    const image =
      Number.isSafeInteger(id) && Number.isSafeInteger(index) ? log().getImage(id, index) : undefined;
    if (!image) {
      throw new NotFoundError(
        `No stored image ${c.req.param('index') ?? ''} for call ${c.req.param('id') ?? ''}.`,
      );
    }
    return c.body(new Uint8Array(image.data), 200, {
      'content-type': image.mimeType,
      'cache-control': 'private, max-age=3600',
      'x-content-type-options': 'nosniff',
      'content-disposition': 'inline',
    });
  });

  app.delete(CALL_LOG_PATHS.calls, (c) => {
    if (c.req.query('confirm') !== 'true') {
      throw new InvalidRequestError(
        'Clearing the call log deletes every recorded call and search. Send confirm=true to clear it.',
      );
    }
    return c.json(log().clear() satisfies ClearCallLogResponse);
  });

  // ---- Usage: `range=24h|7d|30d`, or `from`, `to` and `bucket=hour|day`; optional `server`.

  app.get(USAGE_PATH, (c) => {
    const rangeName = choiceParam<UsageRangeName>(c, 'range', Object.keys(USAGE_RANGES) as UsageRangeName[]);
    const from = timeParam(c, 'from');
    const to = timeParam(c, 'to');
    const bucketParam = choiceParam<UsageBucket>(c, 'bucket', USAGE_BUCKETS);
    let bounds: { from: number; to: number; bucket: UsageBucket };
    if (rangeName) {
      if (from !== undefined || to !== undefined) {
        throw new InvalidRequestError('Give either "range", or "from" and "to", not both.');
      }
      bounds = rangeBounds(rangeName, log().clock());
      if (bucketParam) bounds.bucket = bucketParam;
    } else {
      if (from === undefined) {
        throw new InvalidRequestError('Give "range" (24h, 7d or 30d), or "from" (and optionally "to").');
      }
      const end = to ?? log().clock();
      if (end < from) throw new InvalidRequestError('"to" must not be before "from".');
      bounds = { from, to: end, bucket: bucketParam ?? (end - from <= 2 * 86_400_000 ? 'hour' : 'day') };
    }
    const span = bounds.to - bounds.from;
    if (bounds.bucket === 'hour' && span > 31 * 86_400_000) {
      throw new InvalidRequestError('Hourly buckets cover at most 31 days; use "bucket=day".');
    }
    const server = textParam(c, 'server');
    const profile = profileParam(c);
    const tools = textParam(c, 'tools');
    if (tools !== undefined && tools !== 'all') throw new InvalidRequestError('"tools" can only be "all".');
    const body: UsageResponse = log().usage({
      ...bounds,
      ...(server ? { server } : {}),
      ...(profile ? { profile } : {}),
      ...(tools === 'all' ? { allTools: true } : {}),
    });
    return c.json(body);
  });

  // ---- Searches

  app.get(CALL_LOG_PATHS.searches, (c) =>
    c.json(log().listSearches({ ...searchFilter(c), ...pageOf(c) }) satisfies SearchListResponse),
  );

  app.get(CALL_LOG_PATHS.exportSearches, (c) => {
    const format = choiceParam<CallExportFormat>(c, 'format', CALL_EXPORT_FORMATS) ?? 'json';
    const exportedAt = new Date(log().clock()).toISOString();
    return fileAnswer(c, 'searches', format, exportSearches(log(), searchFilter(c), { format, exportedAt }));
  });

  // ---- Running a script (the Tester's Script mode, `mcpier exec`): `execute` with the admin era,
  // as the client named by x-mcpier-client (`dashboard` or `mcpier-cli`), on a profile if given.

  app.post(CODE_API_PATHS.run, async (c) => {
    const request = RunScriptRequestSchema.safeParse(await readJson(c));
    if (!request.success) {
      throw new InvalidRequestError(
        'The body must be { "code": "<the script>", "profile"?: "<name>" }.',
        request.error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`),
      );
    }
    const { code, profile } = request.data;
    if (profile !== undefined && profile !== DEFAULT_PROFILE && !services.config.profile(profile)) {
      throw new NotFoundError(`No profile named "${profile}".`);
    }
    if (!meta.sandbox) throw new ConflictError('Code mode is not available in this gateway.', 'conflict');
    const named = profile !== undefined && profile !== DEFAULT_PROFILE ? profile : undefined;
    const client = c.req.header(CLIENT_NAME_HEADER)?.slice(0, 100) || 'admin';
    const run = await runExecute(
      meta,
      meta.sandbox,
      { code },
      {
        era: 'admin',
        client: { name: client },
        ...(named ? { profile: named } : {}),
        signal: c.req.raw.signal,
      },
    );
    // The recorded row has the tokens kept out (its inner calls are written just before it).
    services.callLog?.flush();
    const recorded = services.callLog?.getCall(run.callId);
    const text = run.result.content.map((block) => (block.type === 'text' ? block.text : '')).join('\n');
    const body: RunScriptResponse = {
      outcome: run.outcome,
      durationMs: run.durationMs,
      isError: run.result.isError === true,
      text,
      structured: run.result.structuredContent,
      callId: run.callId,
      ...(recorded?.keptOutTokens !== undefined ? { keptOutTokens: recorded.keptOutTokens } : {}),
    };
    return c.json(body);
  });

  // ---- Validation (the dashboard never compiles a schema itself: D-067)

  app.post(CALL_LOG_PATHS.validate(':fullName'), async (c) => {
    const request = ValidateArgumentsRequestSchema.safeParse(await readJson(c));
    if (!request.success) throw new InvalidRequestError('The body must be { "arguments": { … } }.');
    const tool = manager.tool(c.req.param('fullName') ?? '');
    const result = meta.validator.validate(tool.fullName, tool.inputSchema, request.data.arguments);
    let body: ValidateArgumentsResponse;
    if (!result.ok) body = { result: 'invalid', problems: result.issues };
    else if (result.skipped !== undefined) body = { result: 'not_validated', reason: result.skipped };
    else body = { result: 'valid' };
    return c.json(body);
  });

  // ---- The Tester

  app.post(CALL_LOG_PATHS.test(':fullName'), async (c) => {
    const fullName = c.req.param('fullName') ?? '';
    const request = TesterCallRequestSchema.safeParse(await readJson(c));
    if (!request.success) {
      throw new InvalidRequestError(
        'The body must be { "mode": "model" | "raw", "arguments": { … }, "inputResponses"?: { … }, "requestState"?: "…" }.',
      );
    }
    const { mode, arguments: args, inputResponses, requestState, profile, account } = request.data;

    if (mode === 'raw') {
      if (inputResponses !== undefined || requestState !== undefined) {
        throw new InvalidRequestError('Answers to input requests are only sent in model mode.');
      }
      const run = await rawToolCall(services, fullName, args, {
        client: TESTER_CLIENT_NAME,
        signal: c.req.raw.signal,
        ...(account ? { account } : {}),
      });
      const body: TesterCallResponse = run.ok
        ? {
            mode,
            outcome: run.outcome,
            durationMs: run.durationMs,
            // No retry is offered in raw mode, so the upstream's own state is not passed on.
            result: isInputRequired(run.result)
              ? { resultType: run.result.resultType, inputRequests: run.result.inputRequests }
              : run.result,
          }
        : { mode, outcome: run.outcome, durationMs: run.durationMs, error: run.message };
      return c.json(body);
    }

    // Model mode: the call_tool code path. The Tester answers form elicitations itself, so it
    // declares that capability; the signed requestState comes back on the retry unchanged. With a
    // profile, it sees exactly what a client on that profile's path would (raw mode ignores it).
    if (profile !== undefined && profile !== DEFAULT_PROFILE && !services.config.profile(profile)) {
      throw new NotFoundError(`No profile named "${profile}".`);
    }
    const named = profile !== undefined && profile !== DEFAULT_PROFILE ? profile : undefined;
    const run = await runCallTool(
      meta,
      { name: fullName, arguments: args, ...(account ? { account } : {}) },
      {
        era: 'admin',
        client: { name: TESTER_CLIENT_NAME },
        ...(named ? { profile: named } : {}),
        elicitation: { form: {} },
        signal: c.req.raw.signal,
        ...(inputResponses !== undefined ? { inputResponses } : {}),
        ...(requestState !== undefined ? { requestState } : {}),
      },
    );
    const body: TesterCallResponse = {
      mode,
      outcome: run.outcome,
      durationMs: run.durationMs,
      result: run.result as unknown as Record<string, unknown>,
      ...(run.truncation ? { truncation: run.truncation } : {}),
    };
    return c.json(body);
  });
}

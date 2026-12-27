// Usage over a time range (Sprint 7), read from `mcpier.db`. Buckets follow the machine's local
// time zone and are built here in JavaScript (calendar arithmetic with local `Date` fields, never
// "add 24 hours"), so a day with a clock change has 23 or 25 hours. Empty buckets are zeros.
import {
  estimateTokens,
  isErrorOutcome,
  USAGE_RANGES,
  USAGE_TOOL_LIMIT,
  type CallOutcomeName,
  type UsageBucket,
  type UsageBucketPoint,
  type UsageClientRow,
  type UsageProfileRow,
  type UsageRangeName,
  type UsageResponse,
  type UsageServerRow,
  type UsageToolRow,
  type UsageTotals,
} from '@mcpier/shared';
import type { Db } from './database.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** The start of the local hour or local day that contains `ms`. */
export function bucketStart(ms: number, bucket: UsageBucket): number {
  const date = new Date(ms);
  if (bucket === 'hour') date.setMinutes(0, 0, 0);
  else date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** The start of the next bucket. Days step by the calendar, so clock changes are respected. */
export function nextBucketStart(start: number, bucket: UsageBucket): number {
  if (bucket === 'hour') return start + HOUR_MS;
  const date = new Date(start);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
}

/** Every bucket start from the one holding `from` up to the one holding `to`. */
export function bucketStarts(from: number, to: number, bucket: UsageBucket): number[] {
  const starts: number[] = [];
  for (let start = bucketStart(from, bucket); start <= to; start = nextBucketStart(start, bucket)) {
    starts.push(start);
    if (starts.length > 10_000) break;
  }
  return starts;
}

/**
 * A named range ending now: `24h` is the current local hour and the 23 before it, `7d` and
 * `30d` are today and the 6 (or 29) local days before.
 */
export function rangeBounds(
  name: UsageRangeName,
  now: number,
): { from: number; to: number; bucket: UsageBucket } {
  const range = USAGE_RANGES[name];
  if ('hours' in range) {
    return { from: bucketStart(now, 'hour') - (range.hours - 1) * HOUR_MS, to: now, bucket: range.bucket };
  }
  const today = new Date(bucketStart(now, 'day'));
  const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (range.days - 1)).getTime();
  return { from, to: now, bucket: range.bucket };
}

function indexOf(starts: number[], at: number): number {
  let low = 0;
  let high = starts.length - 1;
  if (high < 0 || at < starts[0]!) return -1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle]! <= at) low = middle;
    else high = middle - 1;
  }
  return low;
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]!;
}

interface CallRow {
  id: number;
  at: number;
  tool: string;
  server: string | null;
  client_name: string | null;
  profile: string;
  outcome: CallOutcomeName;
  duration_ms: number;
  result_bytes: number | null;
  parent_id: number | null;
  script: number;
}

/**
 * Code mode (Sprint 9, decision record D-105): what scripts kept out of the model's context. Per
 * script, its calls' result tokens minus its own result's, never below zero; each inner call gets
 * a share of that in proportion to its result tokens (the per-server and per-tool figures).
 */
interface KeptOut {
  /** Per inner call id: its share of its script's kept-out tokens. */
  share: Map<number, number>;
  /** Per script id: the tokens it kept out. */
  byScript: Map<number, number>;
}

function keptOutOf(db: Db, rows: CallRow[]): KeptOut {
  const inner = rows.filter((row) => row.parent_id !== null);
  const parents = [...new Set(inner.map((row) => row.parent_id!))];
  const share = new Map<number, number>();
  const byScript = new Map<number, number>();
  if (parents.length === 0) return { share, byScript };
  // Every call of these scripts and the scripts themselves, whatever filter chose the rows.
  const marks = parents.map(() => '?').join(',');
  const allInner = db
    .prepare(`SELECT id, parent_id, result_bytes FROM calls WHERE parent_id IN (${marks})`)
    .all(...parents) as { id: number; parent_id: number; result_bytes: number | null }[];
  const own = new Map(
    (
      db.prepare(`SELECT id, result_bytes FROM calls WHERE id IN (${marks})`).all(...parents) as {
        id: number;
        result_bytes: number | null;
      }[]
    ).map((row) => [row.id, estimateTokens(row.result_bytes) ?? 0]),
  );
  const innerTotal = new Map<number, number>();
  for (const row of allInner) {
    innerTotal.set(
      row.parent_id,
      (innerTotal.get(row.parent_id) ?? 0) + (estimateTokens(row.result_bytes) ?? 0),
    );
  }
  for (const parent of parents) {
    byScript.set(parent, Math.max(0, (innerTotal.get(parent) ?? 0) - (own.get(parent) ?? 0)));
  }
  for (const row of allInner) {
    const total = innerTotal.get(row.parent_id) ?? 0;
    const tokens = estimateTokens(row.result_bytes) ?? 0;
    share.set(row.id, total > 0 ? (byScript.get(row.parent_id) ?? 0) * (tokens / total) : 0);
  }
  return { share, byScript };
}

interface SearchRow {
  at: number;
  result_bytes: number | null;
}

/**
 * Totals over a set of rows. "Calls" are tool calls (direct and inside scripts); "tokens" are
 * what reached the model: direct calls' and scripts' results, never a call inside a script.
 */
function totalsOf(rows: CallRow[], searches: SearchRow[], kept: KeptOut): UsageTotals {
  const calls = rows.filter((row) => row.script !== 1);
  const scripts = rows.filter((row) => row.script === 1);
  let errors = 0;
  let tokens = 0;
  let withoutSize = 0;
  const durations: number[] = [];
  const perCall: number[] = [];
  for (const call of calls) {
    if (isErrorOutcome(call.outcome)) errors++;
    durations.push(call.duration_ms);
  }
  for (const row of rows) {
    if (row.parent_id !== null) continue;
    const estimate = estimateTokens(row.result_bytes);
    if (estimate === undefined) withoutSize++;
    else {
      tokens += estimate;
      perCall.push(estimate);
    }
  }
  let keptOutTokens = 0;
  for (const script of scripts) keptOutTokens += kept.byScript.get(script.id) ?? 0;
  durations.sort((a, b) => a - b);
  perCall.sort((a, b) => a - b);
  let searchTokens = 0;
  for (const search of searches) searchTokens += estimateTokens(search.result_bytes) ?? 0;
  return {
    calls: calls.length,
    errors,
    errorRate: calls.length > 0 ? errors / calls.length : null,
    tokens,
    avgTokensPerCall: perCall.length > 0 ? Math.round(tokens / perCall.length) : null,
    p95TokensPerCall: percentile(perCall, 0.95),
    p50Ms: percentile(durations, 0.5),
    p95Ms: percentile(durations, 0.95),
    callsWithoutSize: withoutSize,
    searchTokens,
    searches: searches.length,
    scripts: scripts.length,
    keptOutTokens: Math.round(keptOutTokens),
  };
}

export interface UsageQuery {
  /** ms since the epoch. */
  from: number;
  to: number;
  bucket: UsageBucket;
  server?: string;
  /** Only calls and searches through this profile. */
  profile?: string;
  /** Every tool in `heaviestTools` instead of the top 20. */
  allTools?: boolean;
}

/**
 * Totals, the previous period's totals, the series per bucket, and the breakdowns by server,
 * tool and client. A range reaching past the retention period is clipped to it.
 */
export function usageReport(
  db: Db,
  query: UsageQuery,
  options: { now: number; retentionDays: number },
): UsageResponse {
  const retentionStart = options.now - options.retentionDays * DAY_MS;
  const clipped = query.from < retentionStart;
  const from = clipped ? retentionStart : query.from;
  const to = Math.max(query.to, from);
  const length = to - from;
  const previousFrom = from - length;

  const serverClause =
    (query.server !== undefined ? 'AND server = @server ' : '') +
    (query.profile !== undefined ? 'AND profile = @profile' : '');
  const params = { from: previousFrom, to, server: query.server ?? null, profile: query.profile ?? null };
  const rows = db
    .prepare(
      `SELECT id, at, tool, server, client_name, profile, outcome, duration_ms, result_bytes, parent_id, script
       FROM calls WHERE skill IS NULL AND at >= @from AND at <= @to ${serverClause} ORDER BY at`,
    )
    .all(params) as CallRow[];
  const searchRows = db
    .prepare(
      `SELECT at, result_bytes FROM searches WHERE at >= @from AND at <= @to ${serverClause} ORDER BY at`,
    )
    .all(params) as SearchRow[];

  const kept = keptOutOf(db, rows);
  const current = rows.filter((row) => row.at >= from);
  // The earlier period counts only when the log still holds all of it: comparing with the few hours
  // left of it would show steady use as a huge rise.
  const comparable = previousFrom >= retentionStart;
  const before = comparable ? rows.filter((row) => row.at < from) : [];
  const currentSearches = searchRows.filter((row) => row.at >= from);
  const searchesBefore = comparable ? searchRows.filter((row) => row.at < from) : [];

  const starts = bucketStarts(from, to, query.bucket);
  const empty = () => starts.map(() => 0);
  const series: UsageBucketPoint[] = starts.map((start) => ({
    start: new Date(start).toISOString(),
    calls: 0,
    errors: 0,
    tokens: 0,
    p50Ms: null,
    byServer: {},
    byClient: {},
  }));
  const bucketDurations: number[][] = starts.map(() => []);
  const servers = new Map<
    string,
    { calls: number; errors: number; tokens: number; kept: number; durations: number[]; series: number[] }
  >();
  const tools = new Map<
    string,
    {
      server?: string;
      calls: number;
      sized: number;
      tokens: number;
      scriptTokens: number;
      scriptCalls: number;
      kept: number;
      series: number[];
      callSeries: number[];
    }
  >();
  const clients = new Map<string, number>();
  const profiles = new Map<string, number>();

  for (const row of current) {
    const index = indexOf(starts, row.at);
    const point = index >= 0 ? series[index] : undefined;
    const tokens = estimateTokens(row.result_bytes);
    // A script's result reached the model; the script itself is not a tool call.
    if (row.script === 1) {
      if (point) point.tokens += tokens ?? 0;
      continue;
    }
    const inScript = row.parent_id !== null;
    const toModel = inScript ? 0 : (tokens ?? 0);
    const failed = isErrorOutcome(row.outcome);
    const serverName = row.server ?? '(unknown)';
    const clientName = row.client_name ?? '(unknown)';
    const share = kept.share.get(row.id) ?? 0;
    if (point) {
      point.calls++;
      if (failed) point.errors++;
      point.tokens += toModel;
      point.byServer[serverName] = (point.byServer[serverName] ?? 0) + 1;
      point.byClient[clientName] = (point.byClient[clientName] ?? 0) + 1;
      bucketDurations[index]!.push(row.duration_ms);
    }
    const server = servers.get(serverName) ?? {
      calls: 0,
      errors: 0,
      tokens: 0,
      kept: 0,
      durations: [],
      series: empty(),
    };
    server.calls++;
    if (failed) server.errors++;
    server.tokens += toModel;
    server.kept += share;
    server.durations.push(row.duration_ms);
    if (index >= 0) server.series[index]!++;
    servers.set(serverName, server);

    const tool = tools.get(row.tool) ?? {
      ...(row.server !== null ? { server: row.server } : {}),
      calls: 0,
      sized: 0,
      tokens: 0,
      scriptTokens: 0,
      scriptCalls: 0,
      kept: 0,
      series: empty(),
      callSeries: empty(),
    };
    tool.calls++;
    if (inScript) tool.scriptCalls++;
    tool.kept += share;
    if (tokens !== undefined) {
      tool.sized++;
      tool.tokens += tokens;
      if (inScript) tool.scriptTokens += tokens;
      if (index >= 0) tool.series[index]! += tokens;
    }
    if (index >= 0) tool.callSeries[index]!++;
    tools.set(row.tool, tool);

    clients.set(clientName, (clients.get(clientName) ?? 0) + 1);
    profiles.set(row.profile, (profiles.get(row.profile) ?? 0) + 1);
  }

  series.forEach((point, index) => {
    point.p50Ms = percentile(
      bucketDurations[index]!.sort((a, b) => a - b),
      0.5,
    );
  });

  const byServer: UsageServerRow[] = [...servers.entries()]
    .map(([server, entry]) => ({
      server,
      calls: entry.calls,
      errors: entry.errors,
      tokens: entry.tokens,
      keptOutTokens: Math.round(entry.kept),
      p50Ms: percentile(
        entry.durations.sort((a, b) => a - b),
        0.5,
      ),
      series: entry.series,
    }))
    .sort((a, b) => b.tokens - a.tokens || b.calls - a.calls || a.server.localeCompare(b.server));

  const heaviestTools: UsageToolRow[] = [...tools.entries()]
    .map(([tool, entry]) => ({
      tool,
      ...(entry.server !== undefined ? { server: entry.server } : {}),
      calls: entry.calls,
      avgTokens: entry.sized > 0 ? Math.round(entry.tokens / entry.sized) : null,
      tokens: entry.tokens,
      scriptTokens: entry.scriptTokens,
      scriptCalls: entry.scriptCalls,
      keptOutTokens: Math.round(entry.kept),
      series: entry.series,
      callSeries: entry.callSeries,
    }))
    .sort((a, b) => b.tokens - a.tokens || b.calls - a.calls || a.tool.localeCompare(b.tool))
    .slice(0, query.allTools ? undefined : USAGE_TOOL_LIMIT);

  const total = current.filter((row) => row.script !== 1).length;
  const byClient: UsageClientRow[] = [...clients.entries()]
    .map(([client, calls]) => ({ client, calls, share: total > 0 ? calls / total : 0 }))
    .sort((a, b) => b.calls - a.calls || a.client.localeCompare(b.client));
  const byProfile: UsageProfileRow[] = [...profiles.entries()]
    .map(([profile, calls]) => ({ profile, calls, share: total > 0 ? calls / total : 0 }))
    .sort((a, b) => b.calls - a.calls || a.profile.localeCompare(b.profile));

  return {
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    bucket: query.bucket,
    ...(query.server !== undefined ? { server: query.server } : {}),
    ...(query.profile !== undefined ? { profile: query.profile } : {}),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    clipped,
    retentionDays: options.retentionDays,
    totals: totalsOf(current, currentSearches, kept),
    previous: {
      ...totalsOf(before, searchesBefore, kept),
      from: new Date(previousFrom).toISOString(),
      to: new Date(from).toISOString(),
    },
    series,
    byServer,
    heaviestTools,
    byClient,
    byProfile,
  };
}

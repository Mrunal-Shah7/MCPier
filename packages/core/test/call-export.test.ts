// Change 041: the call log and the search log as a file. What the filters match, over more than one page,
// with a script's own calls; bodies only when asked for; CSV that reads back, with formulas defused.
import { mkdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CALL_LOG_PATHS,
  defaultConfig,
  type CallExportFormat,
  type ExportedCall,
  type SearchSummary,
} from '@mcpier/shared';
import {
  CallLog,
  createGatewayLogger,
  openDatabase,
  type CallEvent,
  type Db,
  type GatewayLogger,
} from '../src/index.js';
import { exportCalls, exportSearches, textStream } from '../src/store/call-export.js';
import type { CallFilter } from '../src/store/call-log.js';
import { startTestGateway } from '../../../test/helpers/gateway.js';
import { createTempHome, type TempHome } from '../../../test/helpers/temp-home.js';
import { join } from 'node:path';

const T0 = Date.parse('2026-12-28T10:00:00.000Z');
const exportedAt = '2026-12-28T12:00:00.000Z';

let home: TempHome;
let logger: GatewayLogger;
let db: Db;
let log: CallLog;

beforeEach(() => {
  home = createTempHome();
  mkdirSync(home.dir, { recursive: true });
  logger = createGatewayLogger({ file: join(home.dir, 'test.log') });
  db = openDatabase(join(home.dir, 'mcpier.db'), logger.logger).db!;
  log = new CallLog(db, {
    settings: () => defaultConfig().settings,
    logger: logger.logger,
    now: () => T0 + 60_000,
    flushIntervalMs: 10_000,
  });
});
afterEach(async () => {
  if (db.open) db.close();
  logger.close();
  await home.cleanup();
});

const add = (n: number, extra: Partial<CallEvent> = {}) =>
  log.toolCalled({
    at: new Date(T0 + n).toISOString(),
    client: { name: 'agent', version: '1.0' },
    era: 'modern',
    tool: 'files__read',
    server: 'files',
    durationMs: 5,
    outcome: 'ok',
    arguments: { n },
    result: { content: [{ type: 'text', text: `result ${n}` }] },
    ...extra,
  });

const write = (filter: CallFilter, format: CallExportFormat, bodies = false) =>
  [...exportCalls(log, filter, { format, bodies, exportedAt })].join('');
const callsOf = (text: string) => (JSON.parse(text) as { calls: ExportedCall[] }).calls;

/** A CSV reader of its own, so that the test does not trust the writer. */
function readCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') cell += text[++i]!;
      else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      rows.at(-1)!.push(cell);
      cell = '';
    } else if (char === '\r' && text[i + 1] === '\n') {
      rows.at(-1)!.push(cell);
      cell = '';
      rows.push([]);
      i++;
    } else cell += char;
  }
  const [names, ...lines] = rows.slice(0, -1);
  return lines.map((line) => Object.fromEntries(line.map((value, index) => [names![index]!, value])));
}

describe('calls', () => {
  it('holds every call that matches, over several pages, newest first (AC-1)', () => {
    for (let n = 0; n < 450; n++) add(n, n % 3 === 0 ? { server: 'other', tool: 'other__x' } : {});
    const all = callsOf(write({}, 'json'));
    expect(all).toHaveLength(450);
    expect(all.map(({ id }) => id)).toEqual(all.map(({ id }) => id).sort((a, b) => b - a));
    expect(new Set(all.map(({ id }) => id)).size).toBe(450);
    expect(callsOf(write({ server: 'other' }, 'json'))).toHaveLength(150);
    expect(callsOf(write({ from: T0 + 440 }, 'json'))).toHaveLength(10);
    expect(readCsv(write({}, 'csv').slice(1))).toHaveLength(450);
    // Pages of another size when the bodies go along.
    expect(callsOf(write({}, 'json', true))).toHaveLength(450);
  });

  it('nothing matches: a file with no records', () => {
    add(1);
    expect(JSON.parse(write({ server: 'none' }, 'json'))).toEqual({
      format: 'mcpier-calls',
      exportedAt,
      calls: [],
    });
    expect(readCsv(write({ server: 'none' }, 'csv').slice(1))).toEqual([]);
  });

  it('bodies only when asked for (AC-2)', () => {
    add(7);
    const [plain] = callsOf(write({}, 'json'));
    expect(plain).not.toHaveProperty('arguments');
    expect(plain).not.toHaveProperty('result');
    expect(write({}, 'csv')).not.toContain('result 7');
    const [full] = callsOf(write({}, 'json', true));
    expect(JSON.parse(full!.arguments!.text)).toEqual({ n: 7 });
    expect(full!.result).toMatchObject({ truncated: false });
    expect(full!.result!.text).toContain('result 7');
    const [row] = readCsv(write({}, 'csv', true).slice(1));
    expect(JSON.parse(row!.arguments!)).toEqual({ n: 7 });
    expect(row!['result cut']).toBe('false');
  });

  it('CSV reads back the same, and no cell is a formula (AC-3)', () => {
    const awkward = 'a "quoted", text\r\nwith Zoë and 漢字';
    add(1, { tool: awkward });
    for (const text of ['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1']) add(2, { tool: text });
    add(3, { tool: 'x;=1+1' });
    const text = write({}, 'csv');
    expect(text).toContain('"x;=1+1"');
    expect(text.startsWith('\uFEFFid,time,client,')).toBe(true);
    const tools = readCsv(text.slice(1)).map((row) => row.tool);
    expect(tools).toContain(awkward);
    expect(
      tools.filter((tool) => tool !== awkward && tool !== 'x;=1+1').every((tool) => tool!.startsWith("'")),
    ).toBe(true);
    expect(tools).toContain("'=1+1");
  });

  it('is written as it is read', async () => {
    for (let n = 0; n < 401; n++) add(n);
    let taken = 0;
    const list = log.listCalls.bind(log);
    log.listCalls = (filter) => {
      taken++;
      return list(filter);
    };
    const reader = textStream(
      exportCalls(log, {}, { format: 'json', bodies: false, exportedAt }),
    ).getReader();
    await reader.read();
    expect(taken).toBeLessThan(3);
    while (!(await reader.read()).done);
    expect(taken).toBe(3);
  });
});

it('searches', () => {
  log.searchPerformed({
    at: new Date(T0).toISOString(),
    client: { name: 'agent' },
    era: 'modern',
    query: '=HYPERLINK("x")',
    limit: 5,
    resultCount: 2,
    results: ['files__read', 'files__write'],
    durationMs: 2,
  });
  const json = [...exportSearches(log, {}, { format: 'json', exportedAt })].join('');
  const file = JSON.parse(json) as { format: string; searches: SearchSummary[] };
  expect(file.format).toBe('mcpier-searches');
  expect(file.searches).toHaveLength(1);
  const [row] = readCsv([...exportSearches(log, {}, { format: 'csv', exportedAt })].join('').slice(1));
  expect(row).toMatchObject({ query: `'=HYPERLINK("x")`, results: 'files__read files__write' });
});

describe('the routes', () => {
  it("answer a file with the filters applied, a script's own calls in it, and refuse what the list refuses", async () => {
    const t = await startTestGateway({});
    try {
      const get = (path: string, token = t.token) =>
        fetch(`${t.gateway.url}${path}`, { headers: { authorization: `Bearer ${token}` } });
      const run = await fetch(`${t.gateway.url}/api/code/run`, {
        method: 'POST',
        headers: { authorization: `Bearer ${t.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ code: 'try { await mcp.call("nope__x", {}) } catch {} return 1' }),
      });
      expect(run.status).toBe(200);
      const answer = await get(`${CALL_LOG_PATHS.exportCalls}?format=json`);
      expect(answer.status).toBe(200);
      expect(answer.headers.get('content-disposition')).toMatch(
        /^attachment; filename="mcpier-calls-\d{4}-\d\d-\d\d\.json"$/,
      );
      expect(answer.headers.get('cache-control')).toBe('no-store');
      const { calls } = (await answer.json()) as { calls: ExportedCall[] };
      const script = calls.find((call) => call.script)!;
      expect(calls.find((call) => call.tool === 'nope__x')?.parentId).toBe(script.id);
      const csv = await get(`${CALL_LOG_PATHS.exportCalls}?format=csv&outcome=not_found`);
      expect(csv.headers.get('content-type')).toBe('text/csv; charset=utf-8');
      expect(readCsv(await csv.text())).toHaveLength(1);
      expect((await get(`${CALL_LOG_PATHS.exportSearches}?format=csv`)).status).toBe(200);
      for (const wrong of ['format=xml', 'bodies=yes', 'outcome=great', 'from=yesterday'])
        expect((await get(`${CALL_LOG_PATHS.exportCalls}?${wrong}`)).status, wrong).toBe(400);
      expect((await get(CALL_LOG_PATHS.exportCalls, 'wrong')).status).toBe(401);
    } finally {
      await t.cleanup();
    }
  });
});

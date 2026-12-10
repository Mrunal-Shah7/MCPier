// Sprint 9: migration 4 adds the parent id (calls and searches made inside a script point at their
// `execute` row) and marks `execute` rows as scripts. Earlier rows are neither. The call log assigns
// every id itself, so an id reserved for a running script is never taken by another call.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { defaultConfig } from '@mcpier/shared';
import {
  CallLog,
  createGatewayLogger,
  migrate,
  openDatabase,
  SCHEMA_VERSION,
  type Db,
  type GatewayLogger,
} from '../src/index.js';
import { createTempHome, type TempHome } from '../../../test/helpers/temp-home.js';

let home: TempHome;
let log: GatewayLogger;
let file: string;
const open: Db[] = [];

beforeEach(() => {
  home = createTempHome();
  mkdirSync(home.dir, { recursive: true });
  log = createGatewayLogger({ file: join(home.dir, '..', 'test.log') });
  file = join(home.dir, 'mcpier.db');
});

afterEach(async () => {
  for (const db of open.splice(0)) if (db.open) db.close();
  log.close();
  await home.cleanup();
});

const columns = (db: Db, table: string) =>
  (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((column) => column.name);
const indexes = (db: Db) =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[]).map(
    (index) => index.name,
  );

const event = (tool: string, extra: Record<string, unknown> = {}) => ({
  at: new Date().toISOString(),
  client: { name: 'c', version: '1' },
  era: 'modern' as const,
  tool,
  durationMs: 1,
  outcome: 'ok' as const,
  resultBytes: 400,
  ...extra,
});

describe('migration 4', () => {
  it('moves a populated version-3 database to 4: existing rows have no parent and are not scripts', () => {
    const db = new Database(file);
    open.push(db);
    expect(migrate(db, 3)).toBe(3);
    expect(columns(db, 'calls')).not.toContain('parent_id');
    const insert = db.prepare(
      `INSERT INTO calls (at, era, tool, server, duration_ms, outcome) VALUES (?, 'modern', 't', 's', 1, 'ok')`,
    );
    for (let at = 1; at <= 4; at++) insert.run(at);
    db.prepare(
      `INSERT INTO searches (at, era, query, result_count, results, duration_ms) VALUES (1, 'modern', 'q', 0, '[]', 1)`,
    ).run();
    expect(migrate(db, 4)).toBe(4);
    expect(SCHEMA_VERSION).toBe(6);
    expect(columns(db, 'calls')).toEqual(expect.arrayContaining(['parent_id', 'script']));
    expect(columns(db, 'searches')).toContain('parent_id');
    expect(db.prepare('SELECT DISTINCT parent_id, script FROM calls').all()).toEqual([
      { parent_id: null, script: 0 },
    ]);
    expect(db.prepare('SELECT parent_id FROM searches').all()).toEqual([{ parent_id: null }]);
    expect(indexes(db)).toEqual(expect.arrayContaining(['calls_parent', 'searches_parent']));
    expect(migrate(db, 4)).toBe(4);
  });

  it('a new database: a script and its calls and searches are linked; reserved ids are never taken', async () => {
    const opened = openDatabase(file, log.logger);
    open.push(opened.db!);
    const calls = new CallLog(opened.db!, { settings: () => defaultConfig().settings, logger: log.logger });
    // Rows from before, then cleared: ids never go back (AUTOINCREMENT's sequence is respected).
    calls.toolCalled(event('a__before'));
    calls.flush();
    calls.clear();
    const script = calls.reserveCallId();
    expect(script).toBe(2);
    // An ordinary call recorded while the script runs takes the next id, not the reserved one.
    calls.toolCalled(event('a__other'));
    calls.toolCalled(event('a__inner', { parentId: script }));
    calls.searchPerformed({ ...event('x'), query: 'q', resultCount: 0, results: [], parentId: script });
    calls.toolCalled(event('execute', { id: script, script: true, resultBytes: 100 }));
    calls.flush();
    expect(opened.db!.prepare('SELECT id, tool, parent_id, script FROM calls ORDER BY id').all()).toEqual([
      { id: 2, tool: 'execute', parent_id: null, script: 1 },
      { id: 3, tool: 'a__other', parent_id: null, script: 0 },
      { id: 4, tool: 'a__inner', parent_id: 2, script: 0 },
    ]);
    const listed = calls.listCalls().calls;
    expect(listed.map((call) => call.tool)).toEqual(['a__other', 'execute']);
    // 100 inner tokens (400 bytes) minus 25 for the script's own result: 75 kept out.
    expect(listed[1]).toMatchObject({ script: true, innerCalls: 1, keptOutTokens: 75 });
    expect(calls.listCalls({ kind: 'direct' }).calls.map((call) => call.tool)).toEqual(['a__other']);
    expect(calls.listCalls({ kind: 'script' }).calls.map((call) => call.tool)).toEqual(['execute']);
    expect(calls.listCalls({ server: undefined, tool: 'inner' }).calls[0]).toMatchObject({ parentId: 2 });
    const detail = calls.getCall(2)!;
    expect(detail.calls!.map((call) => call.tool)).toEqual(['a__inner']);
    expect(detail.searches).toBe(1);
    expect(calls.listSearches().searches[0]).toMatchObject({ parentId: 2 });
    await calls.close();
  });
});

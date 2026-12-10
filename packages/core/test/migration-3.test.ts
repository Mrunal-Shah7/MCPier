// Sprint 8: migration 3 adds the profile of each call and search. Rows recorded before it came
// through /mcp, the CLI or the dashboard, so they are backfilled with `default`.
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

describe('migration 3', () => {
  it('moves a populated version-2 database to 3 and backfills every row with default', () => {
    const db = new Database(file);
    open.push(db);
    expect(migrate(db, 2)).toBe(2);
    expect(columns(db, 'calls')).not.toContain('profile');
    const insertCall = db.prepare(
      `INSERT INTO calls (at, era, tool, server, duration_ms, outcome, result_bytes) VALUES (?, 'modern', 't', 's', 1, 'ok', 10)`,
    );
    for (let at = 1; at <= 5; at++) insertCall.run(at);
    db.prepare(
      `INSERT INTO searches (at, era, query, result_count, results, duration_ms) VALUES (1, 'legacy', 'q', 0, '[]', 1)`,
    ).run();

    // Sprint 9 added migration 4; this test moves the database to 3 only.
    expect(migrate(db, 3)).toBe(3);
    expect(SCHEMA_VERSION).toBe(6);
    expect(db.prepare('SELECT version FROM schema_version').get()).toEqual({ version: 3 });
    expect(db.prepare('SELECT DISTINCT profile FROM calls').all()).toEqual([{ profile: 'default' }]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM calls').get()).toEqual({ n: 5 });
    expect(db.prepare('SELECT profile FROM searches').all()).toEqual([{ profile: 'default' }]);
    expect(indexes(db)).toEqual(expect.arrayContaining(['calls_profile_at', 'searches_profile_at']));
    // Running it again changes nothing.
    expect(migrate(db, 3)).toBe(3);
  });

  it('a new database has the column from the start, and new rows record their profile', async () => {
    const opened = openDatabase(file, log.logger);
    open.push(opened.db!);
    expect(columns(opened.db!, 'calls')).toContain('profile');
    expect(columns(opened.db!, 'searches')).toContain('profile');
    const calls = new CallLog(opened.db!, { settings: () => defaultConfig().settings, logger: log.logger });
    const event = {
      at: new Date().toISOString(),
      client: { name: 'c' },
      era: 'modern' as const,
      tool: 'a__b',
      durationMs: 1,
      outcome: 'ok' as const,
    };
    calls.toolCalled({ ...event, profile: 'work' });
    calls.toolCalled(event);
    calls.searchPerformed({ ...event, query: 'x', resultCount: 0, results: [], profile: 'work' });
    calls.flush();
    expect(opened.db!.prepare('SELECT profile FROM calls ORDER BY id').all()).toEqual([
      { profile: 'work' },
      { profile: 'default' },
    ]);
    expect(calls.listCalls({ profile: 'work' }).calls.map((call) => call.profile)).toEqual(['work']);
    expect(calls.listCalls({ profile: 'default' }).calls).toHaveLength(1);
    expect(calls.listSearches({ profile: 'work' }).searches).toHaveLength(1);
    expect(calls.stats({ profile: 'work' }).calls.total).toBe(1);
    expect(calls.stats({ profile: 'default' }).searches.total).toBe(0);
    const usage = calls.usage({ from: 0, to: Date.now() + 1000, bucket: 'day' });
    expect(usage.byProfile).toEqual([
      { profile: 'default', calls: 1, share: 0.5 },
      { profile: 'work', calls: 1, share: 0.5 },
    ]);
    expect(calls.usage({ from: 0, to: Date.now() + 1000, bucket: 'day', profile: 'work' }).totals.calls).toBe(
      1,
    );
    await calls.close();
  });
});

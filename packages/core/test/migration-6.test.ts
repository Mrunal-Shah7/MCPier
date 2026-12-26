// Several accounts per server: migration 6 adds `account` to calls (the account a call used, when
// it was not "default"). Earlier rows have none; the list filters by account.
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

const event = (tool: string, extra: Record<string, unknown> = {}) => ({
  at: new Date().toISOString(),
  client: { name: 'c', version: '1' },
  era: 'modern' as const,
  tool,
  server: tool.split('__')[0],
  durationMs: 1,
  outcome: 'ok' as const,
  resultBytes: 10,
  ...extra,
});

describe('migration 6', () => {
  it('moves a version-5 database to 6: existing calls have no account', () => {
    const db = new Database(file);
    open.push(db);
    expect(migrate(db, 5)).toBe(5);
    db.prepare(
      `INSERT INTO calls (at, era, tool, server, duration_ms, outcome) VALUES (1, 'modern', 't', 's', 1, 'ok')`,
    ).run();
    expect(migrate(db, 6)).toBe(6);
    expect(SCHEMA_VERSION).toBe(8);
    expect(db.prepare('SELECT account FROM calls').all()).toEqual([{ account: null }]);
    expect(migrate(db, 6)).toBe(6);
  });

  it('a call made with another account keeps it; the list filters by account', () => {
    const opened = openDatabase(file, log.logger);
    open.push(opened.db!);
    const calls = new CallLog(opened.db!, { settings: () => defaultConfig().settings, logger: log.logger });
    calls.toolCalled(event('github__whoami', { account: 'work' }));
    calls.toolCalled(event('github__whoami'));
    calls.flush();
    const listed = calls.listCalls({}).calls;
    expect(listed.map((call) => call.account)).toEqual([undefined, 'work']);
    expect(calls.listCalls({ account: 'work' }).calls).toHaveLength(1);
    expect(calls.listCalls({ account: 'default' }).calls.map((call) => call.account)).toEqual([undefined]);
    expect(calls.getCall(listed[1]!.id)?.account).toBe('work');
  });
});

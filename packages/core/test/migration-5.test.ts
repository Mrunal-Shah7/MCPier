// Cards in the chat: migration 5 adds `card` to calls (the card a client was shown with the
// result). Earlier rows have none.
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

describe('migration 5', () => {
  it('moves a version-4 database to 5: existing calls have no card', () => {
    const db = new Database(file);
    open.push(db);
    expect(migrate(db, 4)).toBe(4);
    db.prepare(
      `INSERT INTO calls (at, era, tool, server, duration_ms, outcome) VALUES (1, 'modern', 't', 's', 1, 'ok')`,
    ).run();
    expect(migrate(db, 5)).toBe(5);
    expect(SCHEMA_VERSION).toBe(6);
    expect(db.prepare('SELECT card FROM calls').all()).toEqual([{ card: null }]);
    expect(migrate(db, 5)).toBe(5);
  });

  it('a call that showed a card keeps it, in the list and the detail', () => {
    const opened = openDatabase(file, log.logger);
    open.push(opened.db!);
    const calls = new CallLog(opened.db!, { settings: () => defaultConfig().settings, logger: log.logger });
    const uri = 'ui://mcpier/board/board/view.html';
    calls.toolCalled(event('board__show_board', { card: uri }));
    calls.toolCalled(event('board__plain'));
    calls.flush();
    const listed = calls.listCalls({}).calls;
    expect(listed.find((call) => call.tool === 'board__show_board')?.card).toBe(uri);
    expect(listed.find((call) => call.tool === 'board__plain')?.card).toBeUndefined();
    const first = listed.find((call) => call.tool === 'board__show_board')!;
    expect(calls.getCall(first.id)?.card).toBe(uri);
  });
});

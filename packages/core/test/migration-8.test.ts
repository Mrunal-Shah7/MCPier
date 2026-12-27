// Tool changes (change 029): migration 8 adds the versions the owner has seen, filled from the tool
// cache, so upgrading from 2.5.0 lists nothing. A cached list that cannot be read never fails it.
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import {
  createGatewayLogger,
  migrate,
  openDatabase,
  SCHEMA_VERSION,
  ToolChanges,
  type Db,
  type GatewayLogger,
  type Tool,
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

const tool = (name: string, description = 'As it was') =>
  ({ name, description, inputSchema: { type: 'object' } }) as Tool;

/** A database as 2.5.0 left it, with this tool cache. */
function version7(cache: Record<string, string>): void {
  const db = new Database(file);
  open.push(db);
  expect(migrate(db, 7)).toBe(7);
  const add = db.prepare('INSERT INTO tool_cache (server, tools, listed_at) VALUES (?, ?, 1)');
  for (const [server, tools] of Object.entries(cache)) add.run(server, tools);
  db.close();
}

function upgraded(): { db: Db; changes: ToolChanges } {
  const opened = openDatabase(file, log.logger);
  open.push(opened.db!);
  // Not set aside as damaged.
  expect(opened.movedTo).toBeUndefined();
  expect(readdirSync(home.dir).filter((name) => name.includes('corrupt'))).toEqual([]);
  return { db: opened.db!, changes: new ToolChanges(opened.db!, log.logger) };
}

describe('migration 8', () => {
  it('takes the cached tools as seen: nothing is listed, a later change is (AC-4)', () => {
    version7({
      github: JSON.stringify([tool('a'), tool('b')]),
      notes: JSON.stringify([tool('x')]),
      none: '[]',
    });
    const { db, changes } = upgraded();
    expect(SCHEMA_VERSION).toBe(9);
    expect(migrate(db)).toBe(SCHEMA_VERSION);
    expect(db.prepare('SELECT server, name FROM seen_versions ORDER BY server, name').all()).toEqual([
      { server: 'github', name: 'a' },
      { server: 'github', name: 'b' },
      { server: 'notes', name: 'x' },
    ]);
    expect(changes.list('github').entries).toEqual([]);
    expect(changes.record('github', [tool('a'), tool('b')])).toBe(false);
    expect(changes.record('github', [tool('a', 'Not as it was'), tool('b')])).toBe(true);
    expect(changes.list('github').entries).toMatchObject([
      { name: 'a', before: { description: 'As it was' }, after: { description: 'Not as it was' } },
    ]);
    expect(changes.record('none', [tool('first')])).toBe(true);
  });

  it('skips what it cannot read; that server starts at its next listing', () => {
    version7({
      broken: '[{"name":',
      object: '{"name":"a"}',
      mixed: JSON.stringify([
        null,
        7,
        { description: 'no name' },
        { name: '' },
        tool('a', 'First'),
        tool('a', 'Second'),
        tool('b'),
      ]),
      good: JSON.stringify([tool('g')]),
    });
    const { db, changes } = upgraded();
    expect(db.prepare('SELECT server FROM seen_lists ORDER BY server').all()).toEqual([
      { server: 'good' },
      { server: 'mixed' },
    ]);
    // Listed as it was, the name that is there twice included: nothing changed.
    expect(changes.record('mixed', [tool('a', 'First'), tool('a', 'Second'), tool('b')])).toBe(false);
    expect(changes.record('good', [tool('g')])).toBe(false);
    for (const server of ['broken', 'object']) {
      expect(changes.record(server, [tool('a')])).toBe(false);
      expect(changes.record(server, [tool('b')])).toBe(true);
    }
  });
});

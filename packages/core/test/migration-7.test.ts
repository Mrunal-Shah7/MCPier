// Images in results (change 009): migration 7 adds `call_images` and the trigger that removes a
// call's images with the call. Calls recorded before it read the same and have no images.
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

describe('migration 7', () => {
  it('moves a version-6 database to 7; old calls open as before, with no images (AC-10)', () => {
    const db = new Database(file);
    open.push(db);
    expect(migrate(db, 6)).toBe(6);
    const result = JSON.stringify({ content: [{ type: 'image', mimeType: 'image/png', data: 'iVBORw0K' }] });
    db.prepare(
      `INSERT INTO calls (at, era, tool, server, duration_ms, outcome, bodies_stored, arguments, result)
       VALUES (?, 'modern', 's__t', 's', 1, 'ok', 1, '{}', ?)`,
    ).run(Date.now(), result);
    expect(migrate(db, 7)).toBe(7);
    expect(SCHEMA_VERSION).toBe(8);
    expect(migrate(db, 7)).toBe(7);
    db.close();

    const opened = openDatabase(file, log.logger);
    open.push(opened.db!);
    const calls = new CallLog(opened.db!, {
      settings: () => defaultConfig().settings,
      logger: log.logger,
    });
    const id = calls.listCalls().calls[0]!.id;
    const detail = calls.getCall(id)!;
    expect(detail.result).toEqual({ text: result, truncated: false });
    expect(detail.images).toBeUndefined();
  });

  it('deleting a call deletes its images', () => {
    const db = new Database(file);
    open.push(db);
    migrate(db);
    db.prepare(
      `INSERT INTO calls (id, at, era, tool, duration_ms, outcome) VALUES (1, 1, 'modern', 't', 1, 'ok')`,
    ).run();
    db.prepare(
      `INSERT INTO calls (id, at, era, tool, duration_ms, outcome) VALUES (2, 1, 'modern', 't', 1, 'ok')`,
    ).run();
    const image = db.prepare(
      `INSERT INTO call_images (call_id, idx, mime_type, bytes, data) VALUES (?, 0, 'image/png', 1, x'00')`,
    );
    image.run(1);
    image.run(2);
    db.prepare('DELETE FROM calls WHERE id = 1').run();
    expect(db.prepare('SELECT call_id FROM call_images').all()).toEqual([{ call_id: 2 }]);
  });
});

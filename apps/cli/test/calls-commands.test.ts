// `mcpier calls export` (change 041): the built CLI against a gateway with a few calls.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { ExportedCall } from '@mcpier/shared';
import { runCli } from '../../../test/helpers/cli.js';
import { startTestGateway, type TestGateway } from '../../../test/helpers/gateway.js';
import { timeOption } from '../src/commands/calls.js';

let t: TestGateway;
let dir: string;
const cli = (...args: string[]) => runCli(['calls', 'export', ...args], t.home.env(t.port));

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'mcpier-cli-calls-'));
  t = await startTestGateway({});
  for (const tool of ['nope__one', 'nope__two']) {
    await fetch(`${t.gateway.url}/api/tools/${tool}/call`, {
      method: 'POST',
      headers: { authorization: `Bearer ${t.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ arguments: { mark: 'body-mark' } }),
    });
  }
});
afterAll(async () => {
  await t.cleanup();
  rmSync(dir, { recursive: true, force: true });
});

it('writes a new file, never over another without --force, and prints with - (AC-6)', async () => {
  const file = join(dir, 'calls.json');
  const made = await cli(file, '--tool', 'nope__one', '--since', '1h');
  expect(made.code, made.stderr).toBe(0);
  expect(made.stdout).toContain(`Saved the calls to ${file}.`);
  const { calls } = JSON.parse(readFileSync(file, 'utf8')) as { calls: ExportedCall[] };
  expect(calls.map((call) => call.tool)).toEqual(['nope__one']);
  expect(readFileSync(file, 'utf8')).not.toContain('body-mark');

  writeFileSync(file, 'mine');
  const again = await cli(file);
  expect(again.code).toBe(1);
  expect(again.stderr).toContain('already exists');
  expect(readFileSync(file, 'utf8')).toBe('mine');
  const forced = await cli(file, '--force', '--bodies');
  expect(forced.code, forced.stderr).toBe(0);
  expect(forced.stdout).toContain('can be private');
  expect(readFileSync(file, 'utf8')).toContain('body-mark');

  const printed = await cli('-', '--format', 'csv');
  expect(printed.stdout.split('\r\n')).toHaveLength(4);
  expect(printed.stdout).not.toContain('Saved');
  expect(readdirSync(dir)).toEqual(['calls.json']);
}, 60_000);

it("takes the form from the file's name; refuses what does not fit", async () => {
  const csv = join(dir, 'x.csv');
  expect((await cli(csv, '--searches')).code).toBe(0);
  expect(readFileSync(csv, 'utf8')).toContain('id,time,client,client version,query');
  for (const [args, message] of [
    [['--format', 'xml'], '--format must be one of: json, csv.'],
    [['--outcome', 'great'], '--outcome must be one of'],
    [['--since', 'yesterday'], '--since is not a time: "yesterday".'],
    [['--searches', '--server', 'x'], '--server is for calls'],
  ] as const) {
    const file = join(dir, 'not-there.json');
    const refused = await cli(file, ...args);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain(message);
    expect(existsSync(file)).toBe(false);
  }
}, 60_000);

it('counts a time back from now', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  expect(timeOption('24h', '--since', now)).toBe('2026-12-27T12:00:00.000Z');
  expect(timeOption('7d', '--since', now)).toBe('2026-12-21T12:00:00.000Z');
  // A day is this computer's day, all of it.
  expect(timeOption('2026-12-01', '--since', now)).toBe(new Date(2026, 11, 1).toISOString());
  expect(timeOption('2026-12-01', '--until', now)).toBe(new Date(2026, 11, 1, 23, 59, 59, 999).toISOString());
  expect(timeOption('2026-12-01T00:00:00Z', '--since', now)).toBe('2026-12-01T00:00:00.000Z');
});

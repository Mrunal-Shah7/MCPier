// Sprint 9, Phase 2: the browser session store (decision record D-094). Hashes only on disk, the
// sliding 30-day expiry with its once-an-hour write, expiry, restarts, the 20-session cap, the purge
// at start, and the file's restricted permissions.
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  BrowserSessions,
  createGatewayLogger,
  FakeFileSecurity,
  getPlatform,
  sessionInfo,
  sessionLabel,
} from '../src/index.js';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function setup(options: { files?: FakeFileSecurity | ReturnType<typeof getPlatform>['files'] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'mcpier-sessions-'));
  dirs.push(dir);
  const file = join(dir, 'sessions.json');
  const log = createGatewayLogger({ file: join(dir, 'gateway.log') });
  const clock = { now: Date.parse('2026-10-28T10:00:00.000Z') };
  const files = options.files ?? new FakeFileSecurity();
  const open = () => new BrowserSessions({ file, files, logger: log.logger, now: () => clock.now });
  return { dir, file, clock, files, open, raw: () => readFileSync(file, 'utf8'), close: () => log.close() };
}

describe('the session store', () => {
  it('creates a session, finds it by its cookie, and stores only the hash', async () => {
    const s = setup();
    const store = s.open();
    const { token, session } = store.create('127.0.0.1:47800', 'Mozilla/5.0 (Windows NT 10.0) Edg/140.0');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(session.id).toMatch(/^[0-9a-f]{12}$/);
    expect(session).toMatchObject({ host: '127.0.0.1:47800', label: 'Edge on Windows' });
    expect(store.find(token)?.id).toBe(session.id);
    // Another last character (a fixed "A" was the same token when the token ended in "A").
    expect(store.find(`${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`)).toBeUndefined();
    expect(store.find('not a token')).toBeUndefined();
    expect(store.find(undefined)).toBeUndefined();
    await store.flush();
    const raw = s.raw();
    expect(raw).not.toContain(token);
    const stored = JSON.parse(raw) as { format: string; sessions: Record<string, string>[] };
    expect(stored.format).toBe('mcpier-sessions');
    expect(Object.keys(stored.sessions[0]!).sort()).toEqual(
      ['createdAt', 'expiresAt', 'hash', 'host', 'id', 'label', 'lastUsedAt'].sort(),
    );
    expect(stored.sessions[0]!.hash).toMatch(/^[0-9a-f]{64}$/);
    // The public view never carries the hash.
    expect(sessionInfo(session, session.id)).not.toHaveProperty('hash');
    expect(sessionInfo(session, session.id).current).toBe(true);
    await store.close();
    s.close();
  });

  it('slides the expiry 30 days ahead, writing at most once an hour', async () => {
    const s = setup();
    const store = s.open();
    const { token, session } = store.create('127.0.0.1:47800', undefined);
    await store.flush();
    const written = () => statSync(s.file).mtimeMs + readFileSync(s.file, 'utf8').length;
    const first = s.raw();
    s.clock.now += 30 * 60_000;
    expect(store.touch(session)).toBe(false);
    await store.flush();
    expect(s.raw()).toBe(first);
    s.clock.now += 31 * 60_000;
    expect(store.touch(session)).toBe(true);
    await store.flush();
    expect(s.raw()).not.toBe(first);
    const found = store.find(token)!;
    expect(Date.parse(found.expiresAt)).toBe(s.clock.now + 30 * DAY);
    expect(written()).toBeGreaterThan(0);
    // The throttle is adjustable for tests.
    store.setTouchIntervalForTests(0);
    s.clock.now += 1;
    expect(store.touch(session)).toBe(true);
    await store.close();
    s.close();
  });

  it('a session idle for 30 days is gone', async () => {
    const s = setup();
    const store = s.open();
    const { token } = store.create('127.0.0.1:47800', undefined);
    s.clock.now += 30 * DAY - 1;
    expect(store.find(token)).toBeDefined();
    s.clock.now += 1;
    expect(store.find(token)).toBeUndefined();
    expect(store.list()).toEqual([]);
    await store.close();
    s.close();
  });

  it('sessions survive a restart (a new store on the same file)', async () => {
    const s = setup();
    const first = s.open();
    const { token, session } = first.create('127.0.0.1:47800', undefined);
    await first.close();
    const second = s.open();
    expect(second.find(token)?.id).toBe(session.id);
    await second.close();
    s.close();
  });

  it('the 21st session removes the one used longest ago', async () => {
    const s = setup();
    const store = s.open();
    const tokens: string[] = [];
    for (let index = 0; index < 20; index++) {
      tokens.push(store.create('127.0.0.1:47800', undefined).token);
      s.clock.now += HOUR + 1;
    }
    // Use the first one again, so the second is now the one used longest ago.
    store.touch(store.find(tokens[0])!);
    const second = store.find(tokens[1])!.id;
    const changes: { removed: string[] }[] = [];
    store.on('changed', (change) => changes.push(change));
    store.create('127.0.0.1:47800', undefined);
    expect(store.list()).toHaveLength(20);
    expect(store.find(tokens[1])).toBeUndefined();
    expect(store.find(tokens[0])).toBeDefined();
    expect(changes.at(-1)?.removed).toEqual([second]);
    await store.close();
    s.close();
  });

  it('expired sessions are purged at start, and the file is rewritten', async () => {
    const s = setup();
    const store = s.open();
    const old = store.create('127.0.0.1:47800', undefined);
    s.clock.now += 20 * DAY;
    const fresh = store.create('127.0.0.1:47800', undefined);
    await store.close();
    s.clock.now += 11 * DAY;
    const reopened = s.open();
    expect(reopened.list().map((session) => session.id)).toEqual([fresh.session.id]);
    await reopened.flush();
    expect(s.raw()).not.toContain(old.session.id);
    await reopened.close();
    s.close();
  });

  it('a damaged file is ignored (every browser signs in again)', async () => {
    const s = setup();
    writeFileSync(s.file, '{ not json');
    const store = s.open();
    expect(store.list()).toEqual([]);
    await store.close();
    s.close();
  });

  it('revoke, revoke all others, and the change events carry ids only', async () => {
    const s = setup();
    const store = s.open();
    const a = store.create('127.0.0.1:47800', undefined);
    const b = store.create('127.0.0.1:47800', undefined);
    const c = store.create('127.0.0.1:47800', undefined);
    const changes: unknown[] = [];
    store.on('changed', (change) => changes.push(change));
    expect(store.revoke(b.session.id)).toBe(true);
    expect(store.revoke(b.session.id)).toBe(false);
    expect(store.revokeAll(a.session.id)).toEqual([c.session.id]);
    expect(store.list().map((session) => session.id)).toEqual([a.session.id]);
    expect(changes).toEqual([
      { ids: [a.session.id, c.session.id], removed: [b.session.id] },
      { ids: [a.session.id], removed: [c.session.id] },
    ]);
    expect(JSON.stringify(changes)).not.toContain(a.token);
    await store.close();
    s.close();
  });

  it('each write is restricted before anything is written into it (fake), and on disk (real)', async () => {
    const fake = new FakeFileSecurity();
    const s = setup({ files: fake });
    const store = s.open();
    store.create('127.0.0.1:47800', undefined);
    await store.flush();
    expect(fake.restricted.length).toBeGreaterThan(0);
    expect(fake.restricted.every((entry) => entry.kind === 'file' && entry.path.endsWith('.tmp'))).toBe(true);
    await store.close();
    s.close();

    const real = setup({ files: getPlatform().files });
    const onDisk = real.open();
    onDisk.create('127.0.0.1:47800', undefined);
    await onDisk.flush();
    const access = await getPlatform().files.describeAccess(real.file);
    expect(access.restricted).toBe(true);
    expect(access.others).toEqual([]);
    await onDisk.close();
    real.close();
  });
});

describe('session labels', () => {
  it.each([
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0',
      'Edge on Windows',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36',
      'Chrome on Windows',
    ],
    ['Mozilla/5.0 (Windows NT 10.0; rv:140.0) Gecko/20100101 Firefox/140.0', 'Firefox on Windows'],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15',
      'Safari on macOS',
    ],
    ['curl/8.0', 'Browser'],
    [undefined, 'Browser'],
  ])('%s → %s', (userAgent, label) => {
    expect(sessionLabel(userAgent)).toBe(label);
  });
});

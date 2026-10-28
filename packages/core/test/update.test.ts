// Sprint 8, Phase 5: the update check (decision record D-091) against a fixture registry: a newer,
// the same and an older version, pre-releases, a 404, a slow answer, an invalid body; the 24-hour
// schedule with an injected clock; no request at all when turned off; and nothing sent but the
// request itself.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  compareVersions,
  createGatewayLogger,
  defaultUpdateFetcher,
  newestVersion,
  UPDATE_INTERVAL_MS,
  UpdateChecker,
  type GatewayLogger,
} from '../src/index.js';

/** A registry on 127.0.0.1 that answers per path and records every request's headers. */
interface Fixture {
  url: (path: string) => string;
  requests: { path: string; headers: IncomingHttpHeaders }[];
  close(): Promise<void>;
}

async function fixtureRegistry(): Promise<Fixture> {
  const requests: Fixture['requests'] = [];
  const doc = (versions: string[], latest: string) =>
    JSON.stringify({
      name: 'mcpier',
      'dist-tags': { latest },
      versions: Object.fromEntries(versions.map((v) => [v, {}])),
    });
  const server: Server = createServer((req, res) => {
    requests.push({ path: req.url ?? '', headers: req.headers });
    const send = (status: number, body: string) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(body);
    };
    switch (req.url) {
      case '/newer':
        return send(200, doc(['1.1.0', '1.2.0', '1.3.0', '1.4.0-beta.1'], '1.3.0'));
      case '/same':
        return send(200, doc(['1.1.0', '1.2.0'], '1.2.0'));
      case '/older':
        return send(200, doc(['0.9.0', '1.0.0'], '1.0.0'));
      case '/prerelease':
        return send(200, doc(['1.2.0', '1.3.0-rc.1', '1.3.0-rc.2'], '1.2.0'));
      case '/missing':
        return send(404, '{"error":"Not found"}');
      case '/invalid':
        return send(200, '<html>not json');
      case '/slow':
        return void setTimeout(() => send(200, doc(['9.9.9'], '9.9.9')), 8000);
      default:
        return send(500, '{}');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: (path) => `http://127.0.0.1:${port}${path}`,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

let registry: Fixture;
let dir: string;
let log: GatewayLogger;
const checkers: UpdateChecker[] = [];

beforeAll(async () => {
  registry = await fixtureRegistry();
});
afterAll(async () => registry.close());
afterEach(() => {
  for (const checker of checkers.splice(0)) checker.close();
  log?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

function checker(
  path: string,
  options: { version?: string; enabled?: () => boolean; now?: () => number } = {},
) {
  dir = mkdtempSync(join(tmpdir(), 'mcpier-update-'));
  log = createGatewayLogger({ file: join(dir, 'gateway.log') });
  const timers: { run: () => void; ms: number }[] = [];
  const instance = new UpdateChecker({
    file: join(dir, 'update-check.json'),
    version: options.version ?? '1.2.0',
    mode: 'global',
    enabled: options.enabled ?? (() => true),
    logger: log.logger,
    fetcher: defaultUpdateFetcher,
    registryUrl: registry.url(path),
    ...(options.now ? { now: options.now } : {}),
    timers: { set: (run, ms) => timers.push({ run, ms }), clear: () => {} },
  });
  checkers.push(instance);
  return {
    instance,
    timers,
    file: join(dir, 'update-check.json'),
    logText: () => readFileSync(join(dir, 'gateway.log'), 'utf8'),
  };
}

describe('versions', () => {
  it('compares semantic versions, pre-releases before their release', () => {
    expect(compareVersions('1.3.0', '1.2.9')).toBeGreaterThan(0);
    expect(compareVersions('1.3.0-rc.1', '1.3.0')).toBeLessThan(0);
    expect(compareVersions('1.3.0-rc.10', '1.3.0-rc.2')).toBeGreaterThan(0);
    expect(compareVersions('1.3.0-alpha', '1.3.0-beta')).toBeLessThan(0);
    expect(compareVersions('2.0.0', '2.0.0')).toBe(0);
  });

  it('a newer stable version counts; pre-releases only for a pre-release', () => {
    expect(newestVersion(['1.2.0', '1.3.0', '1.4.0-beta.1'], '1.2.0')).toBe('1.3.0');
    expect(newestVersion(['1.2.0', '1.3.0-rc.1'], '1.2.0')).toBeUndefined();
    expect(newestVersion(['1.2.0', '1.3.0-rc.1'], '1.3.0-rc.0')).toBe('1.3.0-rc.1');
    expect(newestVersion(['1.0.0', '1.2.0'], '1.2.0')).toBeUndefined();
  });
});

describe('the update check against a fixture registry', () => {
  it('a newer stable version gives a notice with the command for the install mode', async () => {
    const { instance, file } = checker('/newer');
    const status = await instance.check();
    expect(status).toMatchObject({
      latest: '1.3.0',
      available: true,
      notice: true,
      command: 'npm install -g mcpier-gateway@latest',
    });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ latest: '1.3.0' });
    // Dismissed per version: the notice goes, the update is still known.
    expect(instance.dismiss('1.3.0')).toMatchObject({ available: true, notice: false, dismissed: '1.3.0' });
  });

  it.each(['/same', '/older'])('%s: no notice', async (path) => {
    const status = await checker(path).instance.check();
    expect(status).toMatchObject({ available: false, notice: false });
  });

  it('a pre-release is ignored, and shown when the running version is a pre-release', async () => {
    expect(await checker('/prerelease').instance.check()).toMatchObject({ available: false });
    expect(await checker('/prerelease', { version: '1.3.0-rc.1' }).instance.check()).toMatchObject({
      latest: '1.3.0-rc.2',
      available: true,
    });
  });

  it.each([
    ['/missing', /not on the npm registry yet/],
    ['/invalid', /Update check failed/],
  ])('%s is silent: no notice, one log line', async (path, line) => {
    const { instance, logText } = checker(path);
    const status = await instance.check();
    expect(status).toMatchObject({ available: false, notice: false });
    expect(status.checkedAt).toBeDefined();
    expect(
      logText()
        .split('\n')
        .filter((entry) => line.test(entry)),
    ).toHaveLength(1);
  });

  it('a slow registry times out after 5 seconds, silently', async () => {
    const { instance, logText } = checker('/slow');
    const started = Date.now();
    const status = await instance.check();
    expect(Date.now() - started).toBeLessThan(7000);
    expect(status.available).toBe(false);
    const line = logText()
      .split(String.fromCharCode(10))
      .find((entry) => entry.includes('Update check failed'));
    expect(line).toContain('no answer within 5 seconds');
  }, 15_000);

  it('runs at start when the last check is old, then every 24 hours (injected clock)', async () => {
    let now = Date.parse('2026-10-24T10:00:00Z');
    const { instance, timers } = checker('/same', { now: () => now });
    instance.start();
    expect(timers.at(-1)!.ms).toBe(0); // never checked: at once
    const before = registry.requests.length;
    timers.at(-1)!.run();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(registry.requests.length).toBe(before + 1);
    expect(timers.at(-1)!.ms).toBe(UPDATE_INTERVAL_MS);
    // A restart soon after does not check again before the 24 hours are up.
    now += 3 * 60 * 60_000;
    instance.start();
    expect(timers.at(-1)!.ms).toBe(UPDATE_INTERVAL_MS - 3 * 60 * 60_000);
  });

  it('turned off, it makes no request at all', async () => {
    let enabled = false;
    const { instance, timers } = checker('/newer', { enabled: () => enabled });
    const before = registry.requests.length;
    instance.start();
    timers.at(-1)!.run();
    await instance.check();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(registry.requests.length).toBe(before);
    expect(instance.status()).toMatchObject({ enabled: false, available: false });
    enabled = true;
    await instance.check();
    expect(registry.requests.length).toBe(before + 1);
  });

  it('sends only the user agent and standard headers: no cookie, no Authorization, no identifier', async () => {
    const before = registry.requests.length;
    await checker('/same').instance.check();
    const { headers } = registry.requests[before]!;
    expect(Object.keys(headers).sort()).toEqual(['accept', 'connection', 'host', 'user-agent']);
    expect(headers['user-agent']).toBe('MCPier/1.2.0');
    expect(headers.accept).toBe('application/vnd.npm.install-v1+json');
    expect(headers.cookie).toBeUndefined();
    expect(headers.authorization).toBeUndefined();
  });
});

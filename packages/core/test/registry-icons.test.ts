// The registry tab's icons and its "recently updated" list: the icon a registry entry names (served
// by the gateway, cached, never the website without being asked), the website's favicon for the
// details, the icon a new entry carries, and recent servers newest first with their own cursor.
// Against the fixture registry host; icons through a fake network.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { echoEntry, solidPng, startRegistryHost, type RegistryHost } from '@mcpier/test-fixtures';
import {
  ConfigService,
  createGatewayLogger,
  IconFetcher,
  preferredIconUrl,
  RegistryClient,
  RegistryIcons,
  RegistryService,
  saveConfig,
  type IconFetch,
} from '../src/index.js';

const PNG = solidPng(64, [10, 20, 30]);
const FAVICON = solidPng(32, [40, 50, 60]);
const NOW = Date.parse('2026-10-28T10:00:00.000Z');

let host: RegistryHost;
const cleanups: (() => void)[] = [];
beforeAll(async () => {
  host = await startRegistryHost();
});
afterAll(async () => {
  for (const cleanup of cleanups) cleanup();
  await host.close();
});

function entry(name: string, updatedAt: string, extra: Record<string, unknown> = {}) {
  const base = echoEntry('1.0.0');
  return {
    server: { ...base.server, name, title: name.split('/').pop(), ...extra },
    _meta: {
      'io.modelcontextprotocol.registry/official': {
        status: 'active',
        isLatest: true,
        publishedAt: updatedAt,
        updatedAt,
      },
    },
  };
}

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'mcpier-registry-icons-'));
  const log = createGatewayLogger({ file: join(dir, 'gateway.log') });
  await saveConfig(join(dir, 'config.json'), { settings: {}, servers: [] } as never);
  const config = await ConfigService.load(join(dir, 'config.json'), log.logger, 10);
  const requests: string[] = [];
  const fetchFn: IconFetch = async (url) => {
    requests.push(url);
    if (url === 'https://icons.example/logo.png') return new Response(new Uint8Array(PNG));
    if (url === 'https://example.com/echo')
      return new Response('<html><head><link rel="icon" href="/brand.png"></head></html>');
    if (url === 'https://example.com/brand.png') return new Response(new Uint8Array(FAVICON));
    return new Response('no', { status: 404 });
  };
  const service = new RegistryService({
    client: new RegistryClient({ baseUrl: host.base, version: '2.0.0', logger: log.logger, now: () => NOW }),
    config,
    logger: log.logger,
    stateFile: join(dir, 'registry-check.json'),
    runtime: (command) => `C:\\bin\\${command}.cmd`,
    enabled: () => false,
    now: () => NOW,
    icons: new RegistryIcons({
      fetcher: new IconFetcher({ fetchFn, userAgent: 'MCPier/test' }),
      logger: log.logger,
      now: () => NOW,
    }),
  });
  cleanups.push(() => {
    service.close();
    config.close();
    log.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { service, requests };
}

const ICONS = [
  { src: 'https://icons.example/logo.svg', mimeType: 'image/svg+xml' },
  { src: 'https://icons.example/logo.png', mimeType: 'image/png', sizes: ['64x64'] },
  { src: 'http://icons.example/plain.png', mimeType: 'image/png', sizes: ['64x64'] },
];

describe('registry icons', () => {
  it('a result says whether its entry names an icon; the gateway fetches it once and keeps it', async () => {
    host.publish(entry('io.github.mcpier-fixture/iconic', '2026-10-01T00:00:00Z', { icons: ICONS }) as never);
    try {
      const t = await setup();
      const search = await t.service.search('mcpier-fixture');
      const byName = Object.fromEntries(search.results.map((result) => [result.name, result]));
      expect(byName['io.github.mcpier-fixture/iconic']?.icon).toBe(true);
      expect(byName['io.github.mcpier-fixture/echo']?.icon).toBeUndefined();

      const icon = await t.service.icon('io.github.mcpier-fixture/iconic', '1.0.0');
      expect(icon).toMatchObject({
        source: 'registry',
        contentType: 'image/png',
        url: 'https://icons.example/logo.png',
      });
      expect(Buffer.from(icon!.bytes).equals(PNG)).toBe(true);
      // The PNG of 64 px is chosen first; plain http is never fetched.
      expect(t.requests).toEqual(['https://icons.example/logo.png']);
      await t.service.icon('io.github.mcpier-fixture/iconic', '1.0.0');
      expect(t.requests).toHaveLength(1);
    } finally {
      host.unpublish('io.github.mcpier-fixture/iconic');
    }
  });

  it("the website's favicon is fetched only when asked (the details), and a miss is remembered", async () => {
    const t = await setup();
    await t.service.search('mcpier-fixture');
    expect(await t.service.icon('io.github.mcpier-fixture/echo', '1.0.0')).toBeUndefined();
    expect(t.requests).toEqual([]);
    const favicon = await t.service.icon('io.github.mcpier-fixture/echo', '1.0.0', { website: true });
    expect(favicon).toMatchObject({ source: 'website', url: 'https://example.com/brand.png' });
    expect(t.requests).toEqual(['https://example.com/echo', 'https://example.com/brand.png']);
  });

  it('Add carries the icon: the entry names one, or the favicon the details showed', async () => {
    host.publish(entry('io.github.mcpier-fixture/iconic', '2026-10-01T00:00:00Z', { icons: ICONS }) as never);
    try {
      const t = await setup();
      const iconic = await t.service.prefill({ name: 'io.github.mcpier-fixture/iconic' });
      expect(iconic.entry.icon).toBe('https://icons.example/logo.png');
      // Nothing is fetched to fill the form.
      expect(t.requests).toEqual([]);
      const before = await t.service.prefill({ name: 'io.github.mcpier-fixture/echo' });
      expect(before.entry.icon).toBeUndefined();
      await t.service.icon('io.github.mcpier-fixture/echo', '1.0.0', { website: true, theme: 'dark' });
      const after = await t.service.prefill({ name: 'io.github.mcpier-fixture/echo' });
      expect(after.entry.icon).toBe('https://example.com/brand.png');
    } finally {
      host.unpublish('io.github.mcpier-fixture/iconic');
    }
  });

  it('the preferred icon is https and follows the same order as installed servers', () => {
    expect(preferredIconUrl([])).toBeUndefined();
    expect(preferredIconUrl([{ src: 'data:image/png;base64,AAAA' }])).toBeUndefined();
    expect(
      preferredIconUrl([
        { src: 'https://a.example/dark.png', theme: 'dark', sizes: ['64x64'] },
        { src: 'https://a.example/small.png', sizes: ['16x16'] },
      ]),
    ).toBe('https://a.example/small.png');
  });
});

describe('recently updated', () => {
  it('lists servers updated lately, newest first, 30 a page with its own cursor', async () => {
    const names = Array.from({ length: 32 }, (_, index) => `io.github.mcpier-fixture/recent-${index}`);
    names.forEach((name, index) =>
      host.publish(entry(name, new Date(NOW - (index + 1) * 60_000).toISOString()) as never),
    );
    try {
      const t = await setup();
      const before = host.requests().length;
      const first = await t.service.search('', undefined, { recent: true });
      expect(first.recent).toBe(true);
      expect(first.results.map((result) => result.name)).toEqual(names.slice(0, 30));
      expect(first.results[0]!.updatedAt).toBe(new Date(NOW - 60_000).toISOString());
      expect(first.nextCursor).toBe('recent:30');
      const asked = host.requests().slice(before);
      // The 2-hour window held enough: no wider window was read.
      expect(asked).toHaveLength(1);
      expect(asked[0]).toContain(`updated_since=${encodeURIComponent('2026-10-28T08:00:00.000Z')}`);
      const second = await t.service.search('', 'recent:30', { recent: true });
      expect(second.results.map((result) => result.name)).toEqual(names.slice(30));
      expect(second.nextCursor).toBeUndefined();
      await expect(t.service.search('', 'abc', { recent: true })).rejects.toThrow('cursor');
    } finally {
      for (const name of names) host.unpublish(name);
    }
  });

  it('a quiet registry widens the window to a day', async () => {
    host.publish(entry('io.github.mcpier-fixture/lately', '2026-10-27T20:00:00Z') as never);
    try {
      const t = await setup();
      const before = host.requests().length;
      const recent = await t.service.search('', undefined, { recent: true });
      expect(recent.results.map((result) => result.name)).toEqual(['io.github.mcpier-fixture/lately']);
      expect(host.requests().slice(before).at(-1)).toContain(
        `updated_since=${encodeURIComponent('2026-10-27T10:00:00.000Z')}`,
      );
    } finally {
      host.unpublish('io.github.mcpier-fixture/lately');
    }
  });

  it('a search with text is unchanged by recent', async () => {
    const t = await setup();
    const search = await t.service.search('mcpier-fixture', undefined, { recent: true });
    expect(search.recent).toBeUndefined();
    expect(search.results.map((result) => result.name)).toContain('io.github.mcpier-fixture/echo');
  });
});

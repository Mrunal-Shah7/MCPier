// Sprint 8, Phase 2: profiles in the admin API. Every operation and refusal, the server
// responses, adding a server to profiles in the same write, removing a server from every
// profile, the profile filters of the call log routes, and the `profiles_changed` event.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { MODERN_PROTOCOL_VERSION } from '@mcpier/core';
import type {
  ConnectResponse,
  GatewayEvent,
  ProfileListResponse,
  ProfileResponse,
  ServerDetailResponse,
  ServerListResponse,
  UsageResponse,
} from '@mcpier/shared';
import { fixtureScripts } from '@mcpier/test-fixtures';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  waitUntil,
  type TestGateway,
} from '../../../test/helpers/gateway.js';

let t: TestGateway;
const events: GatewayEvent[] = [];

const stdio = (name: string) => ({
  name,
  transport: 'stdio' as const,
  command: process.execPath,
  args: [fixtureScripts.stdio],
});

beforeAll(async () => {
  t = await startTestGateway({
    timing: FAST_TIMING,
    config: { servers: [stdio('alpha'), stdio('beta'), stdio('gamma')] } as never,
  });
  for (const name of ['alpha', 'beta', 'gamma']) await waitForStatus(t.gateway, name, 'ready');
  t.gateway.meta.refresh();
  t.gateway.events.on('event', (event) => events.push(event));
});

afterAll(async () => t.cleanup());

async function api<T = unknown>(method: string, path: string, body?: unknown) {
  const response = await fetch(`${t.gateway.url}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${t.token}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await response.json()) as T & {
    error?: { code: string; message: string; problems?: string[] };
  };
  return { status: response.status, body: json };
}

const storedProfiles = () =>
  (JSON.parse(readFileSync(t.home.paths.config, 'utf8')) as { profiles?: unknown[] }).profiles;

describe('profile routes', () => {
  it('lists only the built-in default profile at first', async () => {
    const { status, body } = await api<ProfileListResponse>('GET', '/api/profiles');
    expect(status).toBe(200);
    expect(body.profiles).toHaveLength(1);
    expect(body.profiles[0]).toMatchObject({
      name: 'default',
      builtIn: true,
      servers: ['alpha', 'beta', 'gamma'],
      endpoint: `http://127.0.0.1:${t.port}/mcp`,
    });
    expect(body.profiles[0]!.enabledTools).toBe(
      t.gateway.manager.tools().filter((tool) => tool.enabled).length,
    );
  });

  it('creates a profile and lists it after the default', async () => {
    const created = await api<ProfileResponse>('POST', '/api/profiles', {
      name: 'work',
      description: 'Day job',
      servers: ['alpha', 'beta', 'alpha'],
    });
    expect(created.status).toBe(201);
    expect(created.body.profile).toEqual({
      name: 'work',
      description: 'Day job',
      builtIn: false,
      servers: ['alpha', 'beta'],
      enabledTools: t.gateway.manager.tools().filter((tool) => tool.enabled && tool.server !== 'gamma')
        .length,
      endpoint: `http://127.0.0.1:${t.port}/mcp/p/work`,
    });
    expect(storedProfiles()).toEqual([{ name: 'work', description: 'Day job', servers: ['alpha', 'beta'] }]);
    const list = await api<ProfileListResponse>('GET', '/api/profiles');
    expect(list.body.profiles.map((profile) => profile.name)).toEqual(['default', 'work']);
    expect((await api<ProfileResponse>('GET', '/api/profiles/work')).body.profile.name).toBe('work');
    expect((await api<ProfileResponse>('GET', '/api/profiles/default')).body.profile.builtIn).toBe(true);
  });

  it.each([
    [{ name: 'default', servers: [] }, /^name: "default" is the built-in profile/],
    [{ name: 'Work Stuff', servers: [] }, /^name: must be a lowercase slug/],
    [{ name: 'a__b' }, /^name: must not contain "__"/],
    [{ name: 'ghosts', servers: ['alpha', 'nobody'] }, /^servers\[1\]: there is no server named "nobody"$/],
    [{ servers: [] }, /^name: is required/],
  ])('refuses an invalid profile: %j', async (body, problem) => {
    const { status, body: answer } = await api('POST', '/api/profiles', body);
    expect(status).toBe(400);
    expect(answer.error!.code).toBe('invalid_request');
    expect(answer.error!.problems).toEqual([expect.stringMatching(problem)]);
  });

  it('refuses a duplicate name', async () => {
    const { status, body } = await api('POST', '/api/profiles', { name: 'work', servers: [] });
    expect(status).toBe(409);
    expect(body.error!.code).toBe('exists');
  });

  it('replaces the description and servers; a different name and the default are refused', async () => {
    const replaced = await api<ProfileResponse>('PUT', '/api/profiles/work', { servers: ['gamma'] });
    expect(replaced.status).toBe(200);
    expect(replaced.body.profile).toMatchObject({ name: 'work', servers: ['gamma'] });
    expect(replaced.body.profile).not.toHaveProperty('description');
    expect(storedProfiles()).toEqual([{ name: 'work', servers: ['gamma'] }]);

    const renamed = await api('PUT', '/api/profiles/work', { name: 'job', servers: [] });
    expect(renamed.status).toBe(400);
    expect(renamed.body.error!.problems).toEqual([
      expect.stringMatching(/^name: must stay "work"; a profile cannot be renamed/),
    ]);
    const unknown = await api('PUT', '/api/profiles/work', { servers: ['nobody'] });
    expect(unknown.status).toBe(400);
    const builtIn = await api('PUT', '/api/profiles/default', { servers: [] });
    expect(builtIn.status).toBe(400);
    expect(builtIn.body.error!.message).toMatch(/default profile is built in/);
    expect((await api('PUT', '/api/profiles/nope', { servers: [] })).status).toBe(404);
  });

  it('the profiles_changed event carries names only', async () => {
    await waitUntil(() => events.some((event) => event.type === 'profiles_changed'));
    for (const event of events.filter((entry) => entry.type === 'profiles_changed')) {
      expect(Object.keys(event.data).sort()).toEqual(['names', 'removed']);
      const data = event.data as { names: unknown[]; removed: unknown[] };
      for (const value of [...data.names, ...data.removed]) expect(typeof value).toBe('string');
      expect(JSON.stringify(event.data)).not.toMatch(/Day job|servers|alpha|beta|gamma/);
    }
  });

  it('server list and detail carry the profiles that include each server', async () => {
    await api('POST', '/api/profiles', { name: 'solo', servers: ['gamma'] });
    const list = await api<ServerListResponse>('GET', '/api/servers');
    const byName = new Map(list.body.servers.map((server) => [server.name, server.profiles]));
    expect(byName.get('alpha')).toEqual([]);
    expect(byName.get('gamma')).toEqual(['work', 'solo']);
    const detail = await api<ServerDetailResponse>('GET', '/api/servers/gamma');
    expect(detail.body.server.profiles).toEqual(['work', 'solo']);
  });

  it('adds a new server to profiles in the same write, and never stores "profiles" in the entry', async () => {
    const added = await api<{ server: { name: string; profiles: string[] } }>('POST', '/api/servers', {
      ...stdio('delta'),
      enabled: false,
      profiles: ['work', 'solo', 'default'],
    });
    expect(added.status).toBe(201);
    expect(added.body.server.profiles).toEqual(['work', 'solo']);
    const config = JSON.parse(readFileSync(t.home.paths.config, 'utf8')) as {
      servers: Record<string, unknown>[];
      profiles: { name: string; servers: string[] }[];
    };
    expect(config.servers.find((server) => server.name === 'delta')).not.toHaveProperty('profiles');
    expect(config.profiles.map((profile) => profile.servers)).toEqual([
      ['gamma', 'delta'],
      ['gamma', 'delta'],
    ]);

    const refused = await api('POST', '/api/servers', { ...stdio('epsilon'), profiles: ['nope'] });
    expect(refused.status).toBe(400);
    expect(refused.body.error!.problems).toEqual(['profiles: there is no profile named "nope"']);
    expect(t.gateway.manager.has('epsilon')).toBe(false);
    expect((await api('POST', '/api/servers', { ...stdio('epsilon'), profiles: 'work' })).status).toBe(400);
  });

  it('deleting a server through the API removes it from every profile', async () => {
    expect((await api('DELETE', '/api/servers/delta')).status).toBe(200);
    expect(storedProfiles()).toEqual([
      { name: 'work', servers: ['gamma'] },
      { name: 'solo', servers: ['gamma'] },
    ]);
    expect(t.gateway.config.warnings).toBeUndefined();
  });

  it('the connect route points every snippet at a profile', async () => {
    const plain = await api<ConnectResponse>('GET', '/api/connect');
    expect(plain.body.url).toBe(`http://127.0.0.1:${t.port}/mcp`);
    const work = await api<ConnectResponse>('GET', '/api/connect?profile=work');
    expect(work.body.url).toBe(`http://127.0.0.1:${t.port}/mcp/p/work`);
    expect(work.body.profile).toBe('work');
    const cursor = work.body.clients.find((client) => client.client === 'cursor')!;
    expect(JSON.parse(cursor.snippet)).toEqual({
      mcpServers: { 'mcpier-work': { url: `http://127.0.0.1:${t.port}/mcp/p/work` } },
    });
    expect((await api('GET', '/api/connect?profile=nope')).status).toBe(404);
  });

  it('deleting a profile: refused for the default, ends its sessions, then 404', async () => {
    expect((await api('DELETE', '/api/profiles/default')).status).toBe(400);
    expect((await api('DELETE', '/api/profiles/nope')).status).toBe(404);
    const init = await fetch(`${t.gateway.url}/mcp/p/solo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'x', version: '1' } },
      }),
    });
    const session = init.headers.get('mcp-session-id')!;
    await init.text();
    expect(t.gateway.mcp.sessionIds()).toContain(session);

    const removed = await api('DELETE', '/api/profiles/solo');
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ removed: 'solo' });
    await waitUntil(() => !t.gateway.mcp.sessionIds().includes(session));
    expect((await api('GET', '/api/profiles/solo')).status).toBe(404);
    expect(storedProfiles()).toEqual([{ name: 'work', servers: ['gamma'] }]);
    await waitUntil(() =>
      events.some(
        (event) =>
          event.type === 'profiles_changed' && (event.data as { removed: string[] }).removed.includes('solo'),
      ),
    );
  });
});

describe('the call log routes filter by profile', () => {
  it('calls, searches, stats and usage', async () => {
    const client = new Client(
      { name: 'filter-client', version: '1' },
      { versionNegotiation: { mode: { pin: MODERN_PROTOCOL_VERSION } } as never },
    );
    await client.connect(new StreamableHTTPClientTransport(new URL(`${t.gateway.url}/mcp/p/work`)));
    await client.callTool({ name: 'search_tools', arguments: { query: 'echo' } });
    await client.callTool({
      name: 'call_tool',
      arguments: { name: 'gamma__echo', arguments: { text: 'x' } },
    });
    await client.close();
    const plain = new Client(
      { name: 'filter-plain', version: '1' },
      { versionNegotiation: { mode: { pin: MODERN_PROTOCOL_VERSION } } as never },
    );
    await plain.connect(new StreamableHTTPClientTransport(new URL(`${t.gateway.url}/mcp`)));
    await plain.callTool({ name: 'call_tool', arguments: { name: 'alpha__echo', arguments: { text: 'y' } } });
    await plain.close();

    const work = await api<{ calls: { profile?: string; tool: string }[] }>('GET', '/api/calls?profile=work');
    expect(work.body.calls.map((call) => [call.tool, call.profile])).toEqual([['gamma__echo', 'work']]);
    const byDefault = await api<{ calls: { profile?: string }[] }>('GET', '/api/calls?profile=default');
    expect(byDefault.body.calls.length).toBeGreaterThan(0);
    expect(byDefault.body.calls.every((call) => call.profile === undefined)).toBe(true);
    const searches = await api<{ searches: { profile?: string }[] }>('GET', '/api/searches?profile=work');
    expect(searches.body.searches.map((search) => search.profile)).toEqual(['work']);
    const stats = await api<{ calls: { total: number } }>('GET', '/api/calls/stats?profile=work');
    expect(stats.body.calls.total).toBe(1);
    const usage = await api<UsageResponse>('GET', '/api/usage?range=24h');
    expect(usage.body.byProfile).toEqual(
      expect.arrayContaining([expect.objectContaining({ profile: 'work', calls: 1 })]),
    );
    const scoped = await api<UsageResponse>('GET', '/api/usage?range=24h&profile=work');
    expect(scoped.body.totals.calls).toBe(1);
    expect(scoped.body.profile).toBe('work');
    expect((await api('GET', '/api/calls?profile=Not%20A%20Name')).status).toBe(400);
  });

  it('the Tester runs "as call_tool would" on a profile; raw mode ignores profiles', async () => {
    const outside = await api<{ outcome: string; result: { content: { text: string }[] } }>(
      'POST',
      '/api/tools/alpha__echo/test',
      { mode: 'model', arguments: { text: 'z' }, profile: 'work' },
    );
    expect(outside.body.outcome).toBe('not_found');
    expect(outside.body.result.content[0]!.text).toMatch(/^There is no tool named "alpha__echo"/);
    const inside = await api<{ outcome: string }>('POST', '/api/tools/gamma__echo/test', {
      mode: 'model',
      arguments: { text: 'z' },
      profile: 'work',
    });
    expect(inside.body.outcome).toBe('ok');
    const raw = await api<{ outcome: string }>('POST', '/api/tools/alpha__echo/test', {
      mode: 'raw',
      arguments: { text: 'z' },
      profile: 'work',
    });
    expect(raw.body.outcome).toBe('ok');
    expect(
      (await api('POST', '/api/tools/alpha__echo/test', { mode: 'model', arguments: {}, profile: 'nope' }))
        .status,
    ).toBe(404);
    const recorded = await api<{ calls: { tool: string }[] }>(
      'GET',
      '/api/calls?profile=work&client=dashboard-tester',
    );
    expect(recorded.body.calls.map((call) => call.tool)).toEqual(['gamma__echo', 'alpha__echo']);
  });
});

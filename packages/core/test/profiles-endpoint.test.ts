// Sprint 8: /mcp/p/<profile> end to end, in both protocol eras, with the same Host and Origin
// checks as /mcp. Bad paths get a JSON-RPC 404 (sent raw, since fetch would resolve `..` itself),
// legacy sessions belong to their profile, deleting a profile ends them, and every call and
// search records the profile it came through. Hand-edited profile problems never stop the gateway.
import { readFileSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { MODERN_PROTOCOL_VERSION } from '@mcpier/core';
import { fixtureScripts, startStatelessServer, type RunningFixture } from '@mcpier/test-fixtures';
import { httpRequest } from '../../../test/helpers/http.js';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  waitUntil,
  type TestGateway,
} from '../../../test/helpers/gateway.js';

type Era = 'modern' | 'legacy';
const ERAS: Era[] = ['modern', 'legacy'];

let t: TestGateway;
let stateless: RunningFixture;
const open: Client[] = [];

const stdio = (name: string) => ({
  name,
  transport: 'stdio' as const,
  command: process.execPath,
  args: [fixtureScripts.stdio],
});

beforeAll(async () => {
  stateless = await startStatelessServer();
  t = await startTestGateway({
    timing: FAST_TIMING,
    config: {
      servers: [
        stdio('alpha'),
        stdio('beta'),
        stdio('gamma'),
        { name: 'modern', transport: 'http', url: stateless.url },
      ],
      profiles: [
        { name: 'work', description: 'Work things', servers: ['alpha', 'modern'] },
        { name: 'solo', servers: ['gamma'] },
        { name: 'spare', servers: ['beta'] },
      ],
    } as never,
  });
  for (const name of ['alpha', 'beta', 'gamma', 'modern']) await waitForStatus(t.gateway, name, 'ready');
  t.gateway.meta.refresh();
});

afterAll(async () => {
  await Promise.all(open.map((client) => client.close().catch(() => {})));
  await t.cleanup();
  await stateless.close();
});

async function connect(era: Era, path: string, name = `client-${era}`): Promise<Client> {
  const client = new Client(
    { name, version: '1.0' },
    {
      versionNegotiation: { mode: era === 'modern' ? { pin: MODERN_PROTOCOL_VERSION } : 'legacy' } as never,
    },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(`${t.gateway.url}${path}`)));
  open.push(client);
  return client;
}

const listed = async (client: Client) =>
  (
    (await client.callTool({ name: 'list_servers', arguments: {} })).structuredContent as {
      servers: { name: string }[];
    }
  ).servers.map((server) => server.name);

const raw = (path: string, headers: Record<string, string> = {}, body?: unknown) =>
  httpRequest(t.port, {
    method: 'POST',
    path,
    headers: {
      host: `127.0.0.1:${t.port}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: JSON.stringify(
      body ?? {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'raw', version: '1' },
        },
      },
    ),
  });

/** A legacy handshake by hand on a path; returns the session id. */
async function legacySession(path: string): Promise<string> {
  const response = await raw(path);
  expect(response.status).toBe(200);
  const id = response.headers['mcp-session-id'] as string;
  expect(id).toBeTruthy();
  const initialized = await raw(
    path,
    { 'mcp-session-id': id, 'mcp-protocol-version': '2025-11-25' },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
  );
  expect(initialized.status).toBe(202);
  return id;
}

const ping = (path: string, session: string) =>
  raw(
    path,
    { 'mcp-session-id': session, 'mcp-protocol-version': '2025-11-25' },
    { jsonrpc: '2.0', id: 9, method: 'ping' },
  );

describe.each(ERAS)('%s clients on profile paths', (era) => {
  it('each profile path works and sees only its servers', async () => {
    expect(await listed(await connect(era, '/mcp/p/work'))).toEqual(['alpha', 'modern']);
    expect(await listed(await connect(era, '/mcp/p/solo'))).toEqual(['gamma']);
  });

  it('/mcp and /mcp/p/default see every enabled server', async () => {
    expect(await listed(await connect(era, '/mcp'))).toEqual(['alpha', 'beta', 'gamma', 'modern']);
    expect(await listed(await connect(era, '/mcp/p/default'))).toEqual(['alpha', 'beta', 'gamma', 'modern']);
  });

  it('a named profile is named in serverInfo.title only', async () => {
    const work = await connect(era, '/mcp/p/work');
    expect(work.getServerVersion()).toMatchObject({ name: 'mcpier', title: 'MCPier · work' });
    const plain = await connect(era, '/mcp');
    expect(plain.getServerVersion()).toMatchObject({ name: 'mcpier', title: 'MCPier' });
    expect(work.getInstructions()).toBe(plain.getInstructions());
    expect(work.getServerCapabilities()).toEqual(plain.getServerCapabilities());
  });

  it('search and call stay inside the profile', async () => {
    const work = await connect(era, '/mcp/p/work');
    const found = await work.callTool({ name: 'search_tools', arguments: { query: 'echo', limit: 20 } });
    const results = (found.structuredContent as { results: { name: string }[] }).results.map((r) => r.name);
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((name) => name.startsWith('alpha__') || name.startsWith('modern__'))).toBe(true);
    const outside = await work.callTool({
      name: 'call_tool',
      arguments: { name: 'gamma__echo', arguments: {} },
    });
    expect(outside.isError).toBe(true);
    expect(JSON.stringify(outside.content)).toMatch(/There is no tool named \\"gamma__echo\\"/);
    const inside = await work.callTool({
      name: 'call_tool',
      arguments: { name: 'alpha__echo', arguments: { text: 'hi' } },
    });
    expect(inside.isError).toBeFalsy();
  });
});

describe('paths that are not a profile', () => {
  it.each([
    '/mcp/p/nope',
    '/mcp/p/Work',
    '/mcp/p/a%2Fb',
    '/mcp/p/..',
    '/mcp/p/work/x',
    '/mcp/p/work/',
    '/mcp/p/',
    '/mcp/',
  ])('%s gets a 404 JSON-RPC error', async (path) => {
    const response = await raw(path);
    expect(response.status).toBe(404);
    const body = response.json<{ jsonrpc: string; error: { code: number; message: string } }>();
    expect(body.jsonrpc).toBe('2.0');
    expect(body.error.message).toMatch(/^MCPier has no profile .*Connect page/);
    // The path is never echoed.
    expect(body.error.message).not.toMatch(/%2F|\.\.|Work/);
  });

  // The web server refuses an encoded ".." itself since @hono/node-server 2.1.6 (TR-089).
  it('/mcp/p/%2e%2e is refused before MCPier reads it', async () => {
    const response = await raw('/mcp/p/%2e%2e');
    expect(response.status).toBe(400);
    expect(response.body).not.toMatch(/%2e|\.\./);
  });

  it('names an unknown profile that is a valid name', async () => {
    const body = (await raw('/mcp/p/nope')).json<{ error: { message: string } }>();
    expect(body.error.message).toMatch(/^MCPier has no profile named "nope"\./);
  });

  it('Host and Origin checks run on profile paths as on /mcp', async () => {
    const host = await raw('/mcp/p/work', { host: `evil.example:${t.port}` });
    expect(host.status).toBe(403);
    expect(host.json<{ error: { code: string } }>().error.code).toBe('forbidden_host');
    const origin = await raw('/mcp/p/work', { origin: 'http://evil.example' });
    expect(origin.status).toBe(403);
    expect(origin.json<{ error: { code: string } }>().error.code).toBe('forbidden_origin');
    // Even an unknown profile is refused for a foreign Host before anything else.
    expect((await raw('/mcp/p/nope', { host: `evil.example:${t.port}` })).status).toBe(403);
  });
});

describe('legacy sessions and profiles', () => {
  it('a session ID used on another profile path is unknown', async () => {
    const session = await legacySession('/mcp/p/work');
    expect((await ping('/mcp/p/work', session)).status).toBe(200);
    for (const other of ['/mcp/p/solo', '/mcp', '/mcp/p/default']) {
      const response = await ping(other, session);
      expect(response.status, other).toBe(404);
      expect(response.json<{ error: { code: number } }>().error.code).toBe(-32001);
    }
    // Still fine on its own path.
    expect((await ping('/mcp/p/work', session)).status).toBe(200);
  });

  it('editing a profile keeps its sessions; deleting it ends them and its path gets the 404', async () => {
    const session = await legacySession('/mcp/p/spare');
    const modern = await connect('modern', '/mcp/p/spare');
    await t.gateway.config.update((draft) => {
      (draft.profiles as { name: string; servers: string[] }[]).find((p) => p.name === 'spare')!.servers = [
        'beta',
        'gamma',
      ];
    });
    expect((await ping('/mcp/p/spare', session)).status).toBe(200);
    expect(await listed(modern)).toEqual(['beta', 'gamma']);

    await t.gateway.config.update((draft) => {
      draft.profiles = (draft.profiles as { name: string }[]).filter((p) => p.name !== 'spare');
    });
    await waitUntil(() => !t.gateway.mcp.sessionIds().includes(session));
    const after = await ping('/mcp/p/spare', session);
    expect(after.status).toBe(404);
    expect(after.json<{ error: { message: string } }>().error.message).toMatch(/no profile named "spare"/);
    expect((await raw('/mcp/p/spare')).status).toBe(404);
  });

  it('a profile removed by hand in config.json ends its sessions too', async () => {
    await t.gateway.config.update((draft) => {
      (draft.profiles as unknown[]).push({ name: 'temp', servers: ['beta'] });
    });
    const session = await legacySession('/mcp/p/temp');
    const config = JSON.parse(readFileSync(t.home.paths.config, 'utf8')) as { profiles: { name: string }[] };
    config.profiles = config.profiles.filter((profile) => profile.name !== 'temp');
    writeFileSync(t.home.paths.config, JSON.stringify(config, null, 2));
    await t.gateway.config.reload();
    await waitUntil(() => !t.gateway.mcp.sessionIds().includes(session));
    expect((await ping('/mcp/p/temp', session)).status).toBe(404);
  });
});

describe('recording', () => {
  it('calls and searches through each path record the profile they came through', async () => {
    const work = await connect('modern', '/mcp/p/work', 'recorder-work');
    const old = await connect('legacy', '/mcp/p/solo', 'recorder-solo');
    const plain = await connect('modern', '/mcp', 'recorder-plain');
    await work.callTool({ name: 'search_tools', arguments: { query: 'echo' } });
    await work.callTool({ name: 'call_tool', arguments: { name: 'alpha__echo', arguments: { text: 'w' } } });
    await old.callTool({ name: 'call_tool', arguments: { name: 'gamma__echo', arguments: { text: 's' } } });
    await plain.callTool({ name: 'call_tool', arguments: { name: 'beta__echo', arguments: { text: 'p' } } });
    await plain.callTool({ name: 'search_tools', arguments: { query: 'echo' } });

    const log = t.gateway.callLog!;
    const byClient = (name: string) => log.listCalls({ client: name }).calls;
    expect(byClient('recorder-work')[0]).toMatchObject({ tool: 'alpha__echo', profile: 'work' });
    expect(byClient('recorder-solo')[0]).toMatchObject({ tool: 'gamma__echo', profile: 'solo' });
    expect(byClient('recorder-plain')[0]).not.toHaveProperty('profile');
    expect(log.listCalls({ profile: 'work' }).calls.every((call) => call.profile === 'work')).toBe(true);
    expect(log.listCalls({ profile: 'default', client: 'recorder-plain' }).calls).toHaveLength(1);

    const searches = log.listSearches({ client: 'recorder-work' }).searches;
    expect(searches[0]).toMatchObject({ profile: 'work' });
    expect(log.listSearches({ client: 'recorder-plain' }).searches[0]).not.toHaveProperty('profile');
    expect(log.listSearches({ profile: 'work' }).searches.length).toBeGreaterThan(0);

    const row = log.db.prepare("SELECT profile FROM calls WHERE client_name = 'recorder-plain'").get();
    expect(row).toEqual({ profile: 'default' });
  });
});

describe('hand-edited profiles with problems', () => {
  it('are reported with their path, ignored, and the gateway keeps serving', async () => {
    const config = JSON.parse(readFileSync(t.home.paths.config, 'utf8')) as { profiles: unknown[] };
    config.profiles.push(
      { name: 'default', servers: ['alpha'] },
      { name: 'Bad Name', servers: [] },
      { name: 'work', servers: ['beta'] },
      { name: 'ghosts', servers: ['gamma', 'nobody'] },
    );
    writeFileSync(t.home.paths.config, JSON.stringify(config, null, 2));
    await t.gateway.config.reload();

    const problems = t.gateway.config.warnings!.problems;
    expect(problems.some((p) => /^profiles\[\d+\]\.name: "default" is the built-in profile/.test(p))).toBe(
      true,
    );
    expect(problems.some((p) => /^profiles\[\d+\]\.name: must be a lowercase slug/.test(p))).toBe(true);
    expect(problems.some((p) => /^profiles\[\d+\]\.name: duplicates the name of profiles\[0\]/.test(p))).toBe(
      true,
    );
    expect(problems).toContain(
      `profiles[${config.profiles.length - 1}].servers[1]: there is no server named "nobody"; this name is ignored`,
    );
    // Not a config problem: nothing is refused and the servers keep running.
    expect(t.gateway.config.problem).toBeUndefined();
    const status = await httpRequest(t.port, {
      path: '/api/status',
      headers: { host: `127.0.0.1:${t.port}`, authorization: `Bearer ${t.token}` },
    });
    expect(status.json<{ configWarnings?: { problems: string[] } }>().configWarnings?.problems).toEqual(
      problems,
    );
    expect(await listed(await connect('modern', '/mcp'))).toEqual(['alpha', 'beta', 'gamma', 'modern']);
    // The valid part of a profile with an unknown server applies; the first "work" stays as it was.
    expect(await listed(await connect('modern', '/mcp/p/ghosts'))).toEqual(['gamma']);
    expect(await listed(await connect('modern', '/mcp/p/work'))).toEqual(['alpha', 'modern']);
    // An unrelated change through MCPier keeps the hand-written profiles exactly as written.
    await t.gateway.config.update((draft) => {
      draft.settings.logRetentionDays = 29;
    });
    const saved = JSON.parse(readFileSync(t.home.paths.config, 'utf8')) as { profiles: unknown[] };
    expect(saved.profiles).toEqual(config.profiles);
  });
});

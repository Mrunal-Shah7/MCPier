// Sprint 10, Phase 4: the registry routes on a gateway in this process, against the fixture
// registry. Search, details, versions, prefill and add through POST /api/servers (a secret
// variable stored in the fake store, the entry holding the reference, provenance stored), the
// update state, the plan, and the confirm that rewrites the entry and restarts the server. The npm
// fixture runs a local fixture instead of a real package (an injected command resolver).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  REGISTRY_API_PATHS,
  type RegistryPrefillResponse,
  type RegistrySearchResponse,
  type RegistryServerResponse,
  type RegistryUpdatePlan,
  type RegistryUpdatesResponse,
} from '@mcpier/shared';
import { echoEntry, fixtureScripts, startRegistryHost, type RegistryHost } from '@mcpier/test-fixtures';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  waitUntil,
  type TestGateway,
} from '../../../test/helpers/gateway.js';

let host: RegistryHost;
let t: TestGateway;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>';

async function call<T>(method: string, path: string, body?: unknown): Promise<{ status: number; json: T }> {
  const response = await fetch(`http://127.0.0.1:${t.port}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${t.token}`,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, json: (text ? JSON.parse(text) : {}) as T };
}

beforeAll(async () => {
  host = await startRegistryHost();
  t = await startTestGateway({
    timing: FAST_TIMING,
    extra: {
      // Registry icons through a fake network: one SVG, nothing else.
      icons: {
        fetchFn: async (url: string) => {
          // A slow publisher's site: answers after 4 s (TR-019).
          if (url === 'https://icons.example/slow.svg') await new Promise((done) => setTimeout(done, 4_000));
          return url === 'https://icons.example/logo.svg' || url === 'https://icons.example/slow.svg'
            ? new Response(SVG, { headers: { 'content-type': 'image/svg+xml' } })
            : new Response('no', { status: 404 });
        },
      },
      registry: {
        url: host.base,
        commandFor: (_kind, _identifier, version) => ({
          command: process.execPath,
          spec: fixtureScripts.stdio,
          before: [],
          after: [`--fixture-version=${version}`],
        }),
      },
    },
  });
});
afterAll(async () => {
  await t.cleanup();
  await host.close();
});

describe('registry routes', () => {
  it('icons: served by the gateway with their validator, a sandboxed SVG, 404 when there is none', async () => {
    const echo = echoEntry('1.0.0');
    host.publish({
      ...echo,
      server: {
        ...echo.server,
        name: 'io.github.mcpier-fixture/iconic',
        icons: [{ src: 'https://icons.example/logo.svg', mimeType: 'image/svg+xml' }],
      },
    });
    try {
      const icon = await fetch(
        `http://127.0.0.1:${t.port}${REGISTRY_API_PATHS.icon}?name=io.github.mcpier-fixture/iconic&version=1.0.0`,
        { headers: { authorization: `Bearer ${t.token}` } },
      );
      expect(icon.status).toBe(200);
      expect(icon.headers.get('content-type')).toBe('image/svg+xml');
      expect(icon.headers.get('content-security-policy')).toContain('sandbox');
      expect(icon.headers.get('x-content-type-options')).toBe('nosniff');
      expect(await icon.text()).toBe(SVG);
      const again = await fetch(
        `http://127.0.0.1:${t.port}${REGISTRY_API_PATHS.icon}?name=io.github.mcpier-fixture/iconic&version=1.0.0`,
        { headers: { authorization: `Bearer ${t.token}`, 'if-none-match': icon.headers.get('etag')! } },
      );
      expect(again.status).toBe(304);
      const none = await call(
        'GET',
        `${REGISTRY_API_PATHS.icon}?name=io.github.mcpier-fixture/echo&version=1.0.0`,
      );
      expect(none.status).toBe(404);
      const badTheme = await call(
        'GET',
        `${REGISTRY_API_PATHS.icon}?name=io.github.mcpier-fixture/echo&theme=x`,
      );
      expect(badTheme.status).toBe(400);
      // Like every /api route, it needs the token (or a signed-in browser).
      const anonymous = await fetch(
        `http://127.0.0.1:${t.port}${REGISTRY_API_PATHS.icon}?name=io.github.mcpier-fixture/iconic&version=1.0.0`,
      );
      expect(anonymous.status).toBe(401);
    } finally {
      host.unpublish('io.github.mcpier-fixture/iconic');
    }
  });

  it('a slow icon answers "not yet" within 2.5 s and is there when asked again (TR-019)', async () => {
    const echo = echoEntry('1.0.0');
    host.publish({
      ...echo,
      server: {
        ...echo.server,
        name: 'io.github.mcpier-fixture/slow-icon',
        icons: [{ src: 'https://icons.example/slow.svg', mimeType: 'image/svg+xml' }],
      },
    });
    try {
      const url = `http://127.0.0.1:${t.port}${REGISTRY_API_PATHS.icon}?name=io.github.mcpier-fixture/slow-icon&version=1.0.0`;
      const started = Date.now();
      const first = await fetch(url, { headers: { authorization: `Bearer ${t.token}` } });
      expect(first.status).toBe(503);
      expect(first.headers.get('retry-after')).toBe('3');
      expect(first.headers.get('cache-control')).toBe('no-store');
      expect(Date.now() - started).toBeLessThan(3_500);
      await new Promise((done) => setTimeout(done, 2_500));
      const later = await fetch(url, { headers: { authorization: `Bearer ${t.token}` } });
      expect(later.status).toBe(200);
      expect(await later.text()).toBe(SVG);
    } finally {
      host.unpublish('io.github.mcpier-fixture/slow-icon');
    }
  });

  it('search, details and versions', async () => {
    const search = await call<RegistrySearchResponse>('GET', `${REGISTRY_API_PATHS.search}?q=echo`);
    expect(search.json.results.map((result) => result.name)).toEqual(['io.github.mcpier-fixture/echo']);
    const short = await call<{ error: { code: string } }>('GET', `${REGISTRY_API_PATHS.search}?q=ec`);
    expect(short.status).toBe(400);
    const details = await call<RegistryServerResponse>(
      'GET',
      `${REGISTRY_API_PATHS.server}?name=io.github.mcpier-fixture/echo`,
    );
    expect(details.json.options[0]).toMatchObject({
      kind: 'npm',
      identifier: '@mcpier-fixture/echo',
      version: '1.0.0',
    });
    const versions = await call<{ versions: { version: string }[] }>(
      'GET',
      `${REGISTRY_API_PATHS.versions}?name=ai.2kw/mcp-server`,
    );
    expect(versions.json.versions.map((entry) => entry.version)).toEqual(['8.0.3', '7.3.2', '6.3.0']);
    expect((await call('GET', `${REGISTRY_API_PATHS.server}?name=io.github.nobody/none`)).status).toBe(404);
  });

  it('prefill, then add through POST /api/servers with a secret and provenance; the server runs', async () => {
    const prefill = await call<RegistryPrefillResponse>('POST', REGISTRY_API_PATHS.prefill, {
      name: 'io.github.mcpier-fixture/echo',
    });
    expect(prefill.json.entry).toMatchObject({
      name: 'echo',
      registry: { version: '1.0.0', option: 'npm' },
      env: { ECHO_MODE: 'plain' },
    });
    await t.secrets.set('echo-echo-token', 'fixture-token-value');
    const entry = {
      ...prefill.json.entry,
      env: { ...(prefill.json.entry.env as object), ECHO_TOKEN: 'secret:echo-echo-token' },
    };
    const added = await call('POST', '/api/servers', entry);
    expect(added.status).toBe(201);
    await waitForStatus(t.gateway, 'echo', 'ready');
    const saved = t.gateway.config.config.servers.find((server) => server.name === 'echo')!;
    expect(saved.registry).toEqual({
      name: 'io.github.mcpier-fixture/echo',
      version: '1.0.0',
      option: 'npm',
    });
    expect(JSON.stringify(saved)).not.toContain('fixture-token-value');
    expect(saved).toMatchObject({ env: { ECHO_TOKEN: 'secret:echo-echo-token' } });
  });

  it('the update badge, the plan, and the confirm that rewrites the entry and restarts the server', async () => {
    host.publish(echoEntry('1.1.0'));
    const checked = await call<RegistryUpdatesResponse>('POST', REGISTRY_API_PATHS.checkUpdates);
    expect(checked.json.servers).toEqual([
      expect.objectContaining({ server: 'echo', available: true, latest: '1.1.0' }),
    ]);
    const plan = await call<RegistryUpdatePlan>('POST', REGISTRY_API_PATHS.updatePlan('echo'), {});
    expect(plan.json).toMatchObject({ from: '1.0.0', to: '1.1.0', required: ['env:ECHO_REGION'] });
    expect(plan.json.after).toContain('--fixture-version=1.1.0');
    const refused = await call<{ error: { message: string } }>('POST', REGISTRY_API_PATHS.update('echo'), {});
    expect(refused.status).toBe(400);
    expect(refused.json.error.message).toContain('ECHO_REGION');
    const since = t.gateway.manager.status('echo').since;
    const done = await call('POST', REGISTRY_API_PATHS.update('echo'), {
      values: { 'env:ECHO_REGION': 'eu' },
    });
    expect(done.status).toBe(200);
    await waitUntil(() => t.gateway.manager.status('echo').since !== since);
    await waitForStatus(t.gateway, 'echo', 'ready');
    expect(t.gateway.config.config.servers.find((server) => server.name === 'echo')).toMatchObject({
      args: [fixtureScripts.stdio, '--fixture-version=1.1.0'],
      registry: { version: '1.1.0' },
      env: { ECHO_REGION: 'eu', ECHO_TOKEN: 'secret:echo-echo-token' },
    });
    expect(
      (await call<RegistryUpdatesResponse>('GET', REGISTRY_API_PATHS.updates)).json.servers[0],
    ).toMatchObject({ available: false });
  });

  it('a registry that cannot be reached is a short error', async () => {
    host.mode.fail = 'error';
    try {
      const answer = await call<{ error: { code: string; message: string } }>(
        'GET',
        `${REGISTRY_API_PATHS.search}?q=zzz-unreachable`,
      );
      expect(answer.status).toBe(502);
      expect(answer.json.error).toEqual({
        code: 'registry_unavailable',
        message: "Couldn't reach the MCP registry. Try again in a moment.",
      });
    } finally {
      host.mode.fail = undefined;
    }
  });
});

// Sprint 8, Phase 5: the update notice through the admin API (D-091): the state, "check now"
// against a fixture registry, dismissal per version, the event, the setting, and a gateway that
// was not told to check (in-process gateways and anything under the test guard).
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GatewayEvent, UpdateStatus } from '@mcpier/shared';
import { startTestGateway, waitUntil, type TestGateway } from '../../../test/helpers/gateway.js';

let registry: Server;
let registryUrl: string;
let requests = 0;

beforeAll(async () => {
  registry = createServer((_req, res) => {
    requests++;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ 'dist-tags': { latest: '9.0.0' }, versions: { '1.0.0': {}, '9.0.0': {} } }));
  });
  await new Promise<void>((resolve) => registry.listen(0, '127.0.0.1', resolve));
  registryUrl = `http://127.0.0.1:${(registry.address() as AddressInfo).port}/mcpier`;
});
afterAll(() => new Promise<void>((resolve) => registry.close(() => resolve())));

async function api<T>(t: TestGateway, method: string, path: string, body?: unknown) {
  const response = await fetch(`${t.gateway.url}${path}`, {
    method,
    headers: { authorization: `Bearer ${t.token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: (await response.json()) as T & { error?: { message: string } } };
}

describe('the update routes', () => {
  let t: TestGateway;
  const events: GatewayEvent[] = [];
  beforeAll(async () => {
    // A check is due at start (never checked); the timer is held so the test runs it by hand.
    t = await startTestGateway({
      extra: { updates: { registryUrl, timers: { set: () => 0, clear: () => {} } } },
    });
    t.gateway.events.on('event', (event) => events.push(event));
  });
  afterAll(async () => t.cleanup());

  it('the state before any check', async () => {
    const { body } = await api<UpdateStatus>(t, 'GET', '/api/update');
    expect(body).toMatchObject({ enabled: true, available: false, notice: false });
    expect(body.mode).toBe('repo');
    expect(body.command).toMatch(/^Pull the latest changes/);
  });

  it('"check now" finds the newer version, publishes the event, and dismissal is per version', async () => {
    const before = requests;
    const { body } = await api<UpdateStatus>(t, 'POST', '/api/update/check');
    expect(requests).toBe(before + 1);
    expect(body).toMatchObject({ latest: '9.0.0', available: true, notice: true });
    await waitUntil(() => events.some((event) => event.type === 'update_status'));
    const dismissed = await api<UpdateStatus>(t, 'POST', '/api/update/dismiss', { version: '9.0.0' });
    expect(dismissed.body).toMatchObject({ available: true, notice: false, dismissed: '9.0.0' });
    expect((await api<UpdateStatus>(t, 'GET', '/api/update')).body.notice).toBe(false);
    expect((await api(t, 'POST', '/api/update/dismiss', {})).status).toBe(400);
  });

  it('turning updateCheck off stops every request; "check now" is refused', async () => {
    await api(t, 'PATCH', '/api/settings', { updateCheck: false });
    const before = requests;
    const refused = await api(t, 'POST', '/api/update/check');
    expect(refused.status).toBe(409);
    expect((await api<UpdateStatus>(t, 'GET', '/api/update')).body.enabled).toBe(false);
    expect(requests).toBe(before);
    await api(t, 'PATCH', '/api/settings', { updateCheck: true });
    expect((await api<UpdateStatus>(t, 'GET', '/api/update')).body.enabled).toBe(true);
  });
});

describe('a gateway that was not told to check', () => {
  it('never asks the registry, and says why', async () => {
    const t = await startTestGateway();
    try {
      const { body } = await api<UpdateStatus>(t, 'GET', '/api/update');
      expect(body.enabled).toBe(false);
      expect(body.note).toMatch(/does not check for updates/);
      expect((await api(t, 'POST', '/api/update/check')).status).toBe(409);
    } finally {
      await t.cleanup();
    }
  });
});

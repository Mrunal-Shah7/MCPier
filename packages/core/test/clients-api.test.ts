// Sprint 10, Phase 3: the client routes (decision record D-114). Each operation; an expired plan;
// a plan confirmed after the file changed (refused, with a fresh preview); the second confirmation
// for Undo; the clients_changed event with names and ids only; no value from a client file in any
// answer. A gateway in this process, with temporary client folders.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CLIENT_API_PATHS,
  type ClientId,
  type ClientPlanPreview,
  type ClientsResponse,
  type ConfirmPlanResponse,
} from '@mcpier/shared';
import { JSON_CLIENT, createClientRoot, type ClientRoot } from '../../../test/helpers/clients.js';
import { startTestGateway, type TestGateway } from '../../../test/helpers/gateway.js';
import { openSse, type SseReader } from '../../../test/helpers/sse.js';

const SECRET = 'ghp_ApiClientFileSecret31337';
const CLI = 'C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\mcpier-gateway\\lib\\mcpier.js';
let t: TestGateway;
let root: ClientRoot;
let events: SseReader;
let clock = Date.parse('2026-10-28T10:00:00.000Z');
const answers: string[] = [];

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
  answers.push(text);
  return { status: response.status, json: (text ? JSON.parse(text) : {}) as T };
}

beforeAll(async () => {
  root = createClientRoot();
  t = await startTestGateway({
    config: { profiles: [{ name: 'work', servers: [] }] } as never,
    extra: { cliEntry: CLI, clients: { env: root.env }, now: () => clock },
  });
  events = await openSse(`http://127.0.0.1:${t.port}/api/events`, { authorization: `Bearer ${t.token}` });
});
afterAll(async () => {
  events.close();
  await t.cleanup();
  root.cleanup();
});

describe('client routes', () => {
  it('lists every client with its state; nothing from the files', async () => {
    root.write(
      JSON_CLIENT,
      JSON.stringify({ mcpServers: { github: { command: 'npx', env: { TOKEN: SECRET } } } }),
    );
    root.install('cursor');
    const { status, json } = await call<ClientsResponse>('GET', CLIENT_API_PATHS.list);
    expect(status).toBe(200);
    expect(json.profiles).toEqual(['work']);
    expect(json.clients.map((client) => client.client)).toEqual([
      'claude-desktop',
      'cursor',
      'vscode',
      'codex',
      'claude-code',
    ]);
    const byId = (id: ClientId) => json.clients.find((client) => client.client === id);
    expect(byId(JSON_CLIENT)).toMatchObject({
      found: true,
      state: 'ok',
      servers: ['github'],
      entries: [{ name: 'mcpier', state: 'missing' }],
    });
    expect(byId('cursor')).toMatchObject({ found: true, fileExists: false });
    expect(byId('vscode')).toMatchObject({ found: false, state: 'not_found' });
  });

  it('plans an Apply and confirms it; the event carries names and ids only', async () => {
    const plan = await call<ClientPlanPreview>('POST', CLIENT_API_PATHS.applyPlan(JSON_CLIENT), {
      profiles: ['default', 'work'],
    });
    expect(plan.status).toBe(200);
    expect(plan.json).toMatchObject({
      added: ['mcpier', 'mcpier-work'],
      ours: {
        mcpier:
          JSON_CLIENT === 'claude-desktop'
            ? { command: process.execPath, args: [CLI, 'stdio'] }
            : { type: 'http', url: `http://127.0.0.1:${t.port}/mcp` },
      },
    });
    const done = await call<ConfirmPlanResponse>('POST', CLIENT_API_PATHS.confirm(plan.json.planId), {});
    expect(done.status).toBe(200);
    expect(done.json.restart).toMatch(/Quit Claude Desktop|Close every Claude Code session/);
    const event = (await events.waitFor((entry) => entry.event === 'clients_changed')) as {
      clients: string[];
      changes: string[];
    };
    expect(event).toEqual({ clients: [JSON_CLIENT], changes: [done.json.change.id] });
    const list = await call<ClientsResponse>('GET', CLIENT_API_PATHS.list);
    const client = list.json.clients.find((entry) => entry.client === JSON_CLIENT)!;
    expect(client.entries.map((entry) => entry.state)).toEqual(['set_up', 'set_up']);
    expect(client.lastChange?.id).toBe(done.json.change.id);
    const history = await call<{ changes: { id: string }[] }>(
      'GET',
      `${CLIENT_API_PATHS.history}?client=${JSON_CLIENT}`,
    );
    expect(history.json.changes[0]!.id).toBe(done.json.change.id);
    const backups = await call<{ backups: { name: string }[] }>('GET', CLIENT_API_PATHS.backups(JSON_CLIENT));
    expect(backups.json.backups).toHaveLength(1);
  });

  it('refuses a plan confirmed after the file changed, with a fresh preview', async () => {
    root.write('cursor', '{}');
    const plan = await call<ClientPlanPreview>('POST', CLIENT_API_PATHS.applyPlan('cursor'));
    root.write('cursor', '{ "mcpServers": {} }');
    const refused = await call<{ error: { code: string }; preview: ClientPlanPreview }>(
      'POST',
      CLIENT_API_PATHS.confirm(plan.json.planId),
    );
    expect(refused.status).toBe(409);
    expect(refused.json.error.code).toBe('file_changed');
    expect(refused.json.preview.added).toEqual(['mcpier']);
    expect((await call('POST', CLIENT_API_PATHS.confirm(refused.json.preview.planId))).status).toBe(200);
  });

  it('an expired plan is refused', async () => {
    const plan = await call<ClientPlanPreview>('POST', CLIENT_API_PATHS.applyPlan('cursor'), {
      profiles: ['work'],
    });
    clock += 11 * 60_000;
    const refused = await call<{ error: { code: string } }>(
      'POST',
      CLIENT_API_PATHS.confirm(plan.json.planId),
    );
    expect(refused).toMatchObject({ status: 409, json: { error: { code: 'plan_expired' } } });
  });

  it('Undo needs the second confirmation when an entry changed since; Restore always does', async () => {
    const history = await call<{ changes: { id: string; client: string }[] }>(
      'GET',
      `${CLIENT_API_PATHS.history}?client=cursor`,
    );
    root.write('cursor', JSON.stringify({ mcpServers: { mcpier: { url: 'http://127.0.0.1:1/mcp' } } }));
    const undo = await call<ClientPlanPreview>(
      'POST',
      CLIENT_API_PATHS.undoPlan(history.json.changes[0]!.id),
    );
    expect(undo.json).toMatchObject({ replaced: ['mcpier'], needsAcknowledge: true });
    const first = await call<{ error: { code: string } }>(
      'POST',
      CLIENT_API_PATHS.confirm(undo.json.planId),
      {},
    );
    expect(first.json.error.code).toBe('confirmation_required');
    expect(
      (await call('POST', CLIENT_API_PATHS.confirm(undo.json.planId), { acknowledge: true })).status,
    ).toBe(200);

    const backup = (await call<{ backups: { name: string }[] }>('GET', CLIENT_API_PATHS.backups('cursor')))
      .json.backups[0]!;
    const restore = await call<ClientPlanPreview>(
      'POST',
      CLIENT_API_PATHS.restorePlan('cursor', backup.name),
    );
    expect(restore.json).toMatchObject({ kind: 'restore', needsAcknowledge: true });
    expect(
      (await call('POST', CLIENT_API_PATHS.confirm(restore.json.planId), { acknowledge: true })).status,
    ).toBe(200);
  });

  it('plans an Import; unknown clients and bad bodies are refused', async () => {
    const plan = await call<ClientPlanPreview>('POST', CLIENT_API_PATHS.importPlan(JSON_CLIENT), {
      remove: ['github'],
    });
    expect(plan.json.servers).toEqual([
      expect.objectContaining({ key: 'github', action: 'remove', selected: true }),
    ]);
    expect((await call('POST', CLIENT_API_PATHS.confirm(plan.json.planId))).status).toBe(200);
    expect((await call('GET', '/api/clients/nope/backups')).status).toBe(404);
    expect((await call('POST', CLIENT_API_PATHS.applyPlan('cursor'), { profiles: 'work' })).status).toBe(400);
    expect((await call('POST', CLIENT_API_PATHS.applyPlan('cursor'), { profiles: ['nope'] })).status).toBe(
      400,
    );
    expect((await call('POST', CLIENT_API_PATHS.confirm('no-such-plan'))).status).toBe(409);
  });

  it('no answer or event ever carried a value from a client file', () => {
    expect(answers.join('\n')).not.toContain(SECRET);
    expect(events.raw()).not.toContain(SECRET);
  });
});

// Approval before risky tools, end to end: a modern client answers in the chat (input_required),
// a legacy client is asked over its session, and a client that cannot ask waits for the dashboard
// (the admin API), which also lists and revokes always-approved tools.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { MODERN_PROTOCOL_VERSION } from '@mcpier/core';
import type { ApprovalListResponse } from '@mcpier/shared';
import { fixtureScripts } from '@mcpier/test-fixtures';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  type TestGateway,
} from '../../../test/helpers/gateway.js';

let t: TestGateway;
const open: Client[] = [];

beforeAll(async () => {
  t = await startTestGateway({
    timing: FAST_TIMING,
    config: {
      settings: { approvals: { mode: 'off', alwaysAsk: ['alpha__echo'], waitSeconds: 0 } },
      servers: [
        { name: 'alpha', transport: 'stdio', command: process.execPath, args: [fixtureScripts.stdio] },
      ],
    },
  });
  await waitForStatus(t.gateway, 'alpha', 'ready');
  t.gateway.meta.refresh();
});

afterAll(async () => {
  await Promise.all(open.map((client) => client.close().catch(() => {})));
  await t.cleanup();
});

async function connect(era: 'modern' | 'legacy', decision?: string): Promise<Client> {
  const client = new Client(
    { name: `approvals-${era}`, version: '1.0' },
    {
      capabilities: decision ? { elicitation: { form: {} } } : {},
      versionNegotiation: { mode: era === 'modern' ? { pin: MODERN_PROTOCOL_VERSION } : 'legacy' } as never,
    },
  );
  if (decision) {
    client.setRequestHandler(
      'elicitation/create',
      async () => ({ action: 'accept', content: { decision } }) as never,
    );
  }
  await client.connect(new StreamableHTTPClientTransport(new URL(`${t.gateway.url}/mcp`)));
  open.push(client);
  return client;
}

const textOf = (result: unknown) =>
  ((result as { content: { type: string; text?: string }[] }).content ?? [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n');

const call = (client: Client, message: string) =>
  client.callTool({ name: 'call_tool', arguments: { name: 'alpha__echo', arguments: { text: message } } });

const api = (path: string, init: RequestInit = {}) =>
  fetch(`${t.gateway.url}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${t.token}`, 'content-type': 'application/json' },
  });

describe.each(['modern', 'legacy'] as const)('%s client with elicitation', (era) => {
  it('Approve runs the call', async () => {
    const result = await call(await connect(era, 'approve'), `hi ${era}`);
    expect(textOf(result)).toContain(`hi ${era}`);
  });

  it('Deny does not', async () => {
    const result = await call(await connect(era, 'deny'), 'no');
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('The user denied running alpha__echo');
  });
});

describe('a client without elicitation', () => {
  it('waits for the dashboard, which approves, lists and revokes', async () => {
    const client = await connect('modern');
    const waiting = await call(client, 'dash');
    expect(textOf(waiting)).toContain('Ask the user to approve it in the MCPier dashboard');
    const list = (await (await api('/api/approvals')).json()) as ApprovalListResponse;
    expect(list.pending).toHaveLength(1);
    expect(list.pending[0]).toMatchObject({ tool: 'alpha__echo', client: { name: 'approvals-modern' } });
    expect(list.pending[0]!.arguments).toContain('"text": "dash"');

    const answered = await api(`/api/approvals/${list.pending[0]!.id}`, {
      method: 'POST',
      body: JSON.stringify({ decision: 'always' }),
    });
    expect(answered.status).toBe(200);
    expect(textOf(await call(client, 'dash'))).toContain('dash');
    expect(textOf(await call(client, 'other'))).toContain('other');

    const always = (await (await api('/api/approvals')).json()) as ApprovalListResponse;
    expect(always.always.map((entry) => entry.tool)).toEqual(['alpha__echo']);
    const revoked = await api('/api/approvals/always?tool=alpha__echo', { method: 'DELETE' });
    expect(((await revoked.json()) as ApprovalListResponse).always).toEqual([]);
    expect((await call(client, 'again')).isError).toBe(true);
  });

  it('refuses a bad answer and an unknown request; needs the admin token', async () => {
    expect(
      (await api('/api/approvals/nope', { method: 'POST', body: '{"decision":"approve"}' })).status,
    ).toBe(404);
    expect((await api('/api/approvals/nope', { method: 'POST', body: '{"decision":"maybe"}' })).status).toBe(
      400,
    );
    expect((await fetch(`${t.gateway.url}/api/approvals`)).status).toBe(401);
  });
});

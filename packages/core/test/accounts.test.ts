// Several accounts per server, on a gateway in this process with the stdio fixture: each account
// runs its own process with its own env values (secrets resolved and redacted per account), one
// other than "default" starts on its first call, call_tool takes `account` (and offers it only
// while accounts exist), list_servers names them, a profile chooses the default and limits them,
// the call log records the account, and the admin routes add, change, remove and start accounts.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import {
  ACCOUNT_API_PATHS,
  CALL_LOG_PATHS,
  type AccountListResponse,
  type CallListResponse,
  type ServerDetailResponse,
} from '@mcpier/shared';
import { fixtureScripts } from '@mcpier/test-fixtures';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  type TestGateway,
} from '../../../test/helpers/gateway.js';

const WORK_TOKEN = 'work-token-value-123';
let t: TestGateway;
const open: Client[] = [];

beforeAll(async () => {
  t = await startTestGateway({
    timing: FAST_TIMING,
    config: {
      servers: [
        {
          name: 'files',
          transport: 'stdio',
          command: process.execPath,
          args: [fixtureScripts.stdio],
          env: { WHO: 'personal', TOKEN: 'plain-personal' },
          accounts: [
            { name: 'work', label: 'Work', env: { WHO: 'work', TOKEN: 'secret:files-work' } },
            { name: 'club', env: { WHO: 'club' } },
          ],
        },
        { name: 'solo', transport: 'stdio', command: process.execPath, args: [fixtureScripts.stdio] },
        {
          name: 'switchy',
          transport: 'stdio',
          command: process.execPath,
          args: [fixtureScripts.stdio],
          enabled: false,
          accounts: [{ name: 'work', label: 'Work', env: { WHO: 'work' } }],
        },
      ],
      profiles: [
        {
          name: 'office',
          servers: ['files'],
          accounts: { files: { default: 'work', only: ['work', 'club'] } },
        },
      ],
    } as never,
  });
  await t.secrets.set('files-work', WORK_TOKEN);
  await waitForStatus(t.gateway, 'files', 'ready');
});

afterAll(async () => {
  await Promise.all(open.map((client) => client.close().catch(() => {})));
  await t.cleanup();
});

async function client(path = '/mcp'): Promise<Client> {
  const connected = new Client({ name: 'accounts-test', version: '1.0' });
  await connected.connect(new StreamableHTTPClientTransport(new URL(`${t.gateway.url}${path}`)));
  open.push(connected);
  return connected;
}

const textOf = (result: unknown) =>
  ((result as { content: { type: string; text?: string }[] }).content.find((block) => block.type === 'text')
    ?.text ?? '') as string;

async function api<T>(method: string, path: string, body?: unknown): Promise<{ status: number; json: T }> {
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

describe('accounts', () => {
  it('each account runs with its own values; one other than default starts on its first call', async () => {
    const mcp = await client();
    const manager = t.gateway.manager;
    expect(manager.accountStatus('files', 'work').state).toBe('stopped');
    const personal = await mcp.callTool({
      name: 'call_tool',
      arguments: { name: 'files__env_echo', arguments: { name: 'WHO' } },
    });
    expect(textOf(personal)).toBe('personal');
    expect(manager.accountStatus('files', 'work').state).toBe('stopped');

    const work = await mcp.callTool({
      name: 'call_tool',
      arguments: { name: 'files__env_echo', arguments: { name: 'WHO' }, account: 'work' },
    });
    expect(textOf(work)).toBe('work');
    expect(manager.accountStatus('files', 'work').state).toBe('ready');
    expect(manager.accountStatus('files', 'club').state).toBe('stopped');
    // The account's secret is resolved for it, and redacted like any secret value.
    const token = await mcp.callTool({
      name: 'call_tool',
      arguments: { name: 'files__env_echo', arguments: { name: 'TOKEN' }, account: 'work' },
    });
    expect(textOf(token)).not.toContain(WORK_TOKEN);

    const unknown = await mcp.callTool({
      name: 'call_tool',
      arguments: { name: 'files__env_echo', arguments: { name: 'WHO' }, account: 'nope' },
    });
    expect(unknown.isError).toBe(true);
    expect(textOf(unknown)).toBe(
      'The server "files" has no account named "nope". Its accounts: "default", "work", "club".',
    );
  });

  it('call_tool offers account while accounts exist; list_servers names them with the default', async () => {
    const mcp = await client();
    const tools = await mcp.listTools();
    const call = tools.tools.find((tool) => tool.name === 'call_tool')!;
    expect(Object.keys(call.inputSchema.properties ?? {})).toEqual(['name', 'arguments', 'account']);
    const list = await mcp.callTool({ name: 'list_servers', arguments: {} });
    const servers = (list.structuredContent as { servers: Record<string, unknown>[] }).servers;
    expect(servers.find((server) => server.name === 'files')).toMatchObject({
      accounts: ['default', 'work', 'club'],
      defaultAccount: 'default',
    });
    expect(servers.find((server) => server.name === 'solo')?.accounts).toBeUndefined();
    expect(textOf(list)).toContain('accounts: default, work, club (default: default;');
  });

  it("a profile's rule: its default account, and only the accounts it allows", async () => {
    const mcp = await client('/mcp/p/office');
    const chosen = await mcp.callTool({
      name: 'call_tool',
      arguments: { name: 'files__env_echo', arguments: { name: 'WHO' } },
    });
    expect(textOf(chosen)).toBe('work');
    const refused = await mcp.callTool({
      name: 'call_tool',
      arguments: { name: 'files__env_echo', arguments: { name: 'WHO' }, account: 'default' },
    });
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toContain('is not available through this profile. Use: "work", "club".');
    const list = await mcp.callTool({ name: 'list_servers', arguments: {} });
    expect((list.structuredContent as { servers: Record<string, unknown>[] }).servers[0]).toMatchObject({
      accounts: ['work', 'club'],
      defaultAccount: 'work',
    });
  });

  it('the call log records the account and filters by it', async () => {
    t.gateway.callLog?.flush();
    const work = await api<CallListResponse>('GET', `${CALL_LOG_PATHS.calls}?account=work`);
    expect(work.json.calls.length).toBeGreaterThanOrEqual(2);
    expect(work.json.calls.every((call) => call.account === 'work')).toBe(true);
    const own = await api<CallListResponse>('GET', `${CALL_LOG_PATHS.calls}?account=default&server=files`);
    expect(own.json.calls.length).toBeGreaterThanOrEqual(1);
    expect(own.json.calls.every((call) => call.account === undefined)).toBe(true);
  });

  it('admin routes: list, add, start, make default, remove (its connection ends)', async () => {
    const listed = await api<AccountListResponse>('GET', ACCOUNT_API_PATHS.list('files'));
    expect(listed.json.accounts.map((account) => [account.name, account.default, account.overrides])).toEqual(
      [
        ['default', true, []],
        ['work', false, ['WHO', 'TOKEN']],
        ['club', false, ['WHO']],
      ],
    );
    expect(listed.json.accounts[1]).toMatchObject({
      label: 'Work',
      oauth: false,
      status: { state: 'ready' },
    });

    const added = await api<AccountListResponse>('POST', ACCOUNT_API_PATHS.list('files'), {
      name: 'side',
      label: 'Side project',
      env: { WHO: 'side' },
    });
    expect(added.status).toBe(201);
    expect(added.json.accounts.map((account) => account.name)).toEqual(['default', 'work', 'club', 'side']);
    const again = await api<{ error: { code: string } }>('POST', ACCOUNT_API_PATHS.list('files'), {
      name: 'side',
    });
    expect(again.status).toBe(409);
    const reserved = await api<{ error: { code: string } }>('POST', ACCOUNT_API_PATHS.list('files'), {
      name: 'default',
    });
    expect(reserved.status).toBe(409);
    const wrongKind = await api<{ error: { problems: string[] } }>('POST', ACCOUNT_API_PATHS.list('files'), {
      name: 'web',
      headers: { Authorization: 'x' },
    });
    expect(wrongKind.status).toBe(400);
    expect(wrongKind.json.error.problems.join('\n')).toContain('a stdio account sets "env"');

    const started = await api<AccountListResponse>('POST', ACCOUNT_API_PATHS.start('files', 'side'));
    expect(started.json.accounts.find((account) => account.name === 'side')?.status.state).toBe('ready');

    const preferred = await api<AccountListResponse>('PUT', ACCOUNT_API_PATHS.defaultAccount('files'), {
      account: 'side',
    });
    expect(preferred.json.defaultAccount).toBe('side');
    const mcp = await client();
    const viaDefault = await mcp.callTool({
      name: 'call_tool',
      arguments: { name: 'files__env_echo', arguments: { name: 'WHO' } },
    });
    expect(textOf(viaDefault)).toBe('side');

    const detail = await api<ServerDetailResponse>('GET', '/api/servers/files');
    expect(detail.json.server.accounts?.find((account) => account.default)?.name).toBe('side');

    const removed = await api<AccountListResponse>('DELETE', ACCOUNT_API_PATHS.account('files', 'side'));
    expect(removed.json.accounts.map((account) => account.name)).toEqual(['default', 'work', 'club']);
    // The default goes back to the server's own account when the chosen one is removed.
    expect(removed.json.defaultAccount).toBe('default');
    expect(t.gateway.config.config.servers[0]!.defaultAccount).toBeUndefined();
    const gone = await mcp.callTool({
      name: 'call_tool',
      arguments: { name: 'files__env_echo', arguments: { name: 'WHO' }, account: 'side' },
    });
    expect(textOf(gone)).toContain('has no account named "side"');
  });

  it('a server moved to another transport keeps its accounts, without the old values', async () => {
    const moved = await api('PATCH', '/api/servers/switchy', {
      transport: 'http',
      url: 'https://example.com/mcp',
    });
    expect(moved.status).toBe(200);
    const entry = t.gateway.config.config.servers.find((server) => server.name === 'switchy')!;
    expect(entry.accounts).toEqual([{ name: 'work', label: 'Work' }]);
  });

  it('setting a secret an account uses restarts that account', async () => {
    const before = t.gateway.manager.accountStatus('files', 'work').since;
    const response = await api('PUT', '/api/secrets/files-work', { value: 'next-token-value' });
    expect(response.status).toBe(200);
    await waitFor(() => t.gateway.manager.accountStatus('files', 'work').since !== before);
    const mcp = await client();
    const token = await mcp.callTool({
      name: 'call_tool',
      arguments: { name: 'files__env_echo', arguments: { name: 'TOKEN' }, account: 'work' },
    });
    expect(token.isError).toBeFalsy();
  });
});

async function waitFor(check: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

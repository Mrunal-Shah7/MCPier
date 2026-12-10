// Several accounts per server in the dashboard: the Accounts panel on Server detail (the list with
// the default and "starts on first use", Add with values stored as secrets first, Make default,
// Remove), the Tester's account picker, the account on Call log rows and its filter, and a
// profile's account rules.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type {
  AccountSummary,
  CallStatsResponse,
  CallSummary,
  ServerDetailResponse,
  ToolInfo,
} from '@mcpier/shared';
import { fakeApi, renderApp, selectOption, server, status, type FakeCall } from './helpers';

const since = '2026-12-01T08:00:00.000Z';
const STATS: CallStatsResponse = {
  calls: {
    total: 1,
    errors: 0,
    errorRate: 0,
    p50Ms: 12,
    p95Ms: 12,
    byOutcome: { ok: 1 },
    byServer: [{ server: 'files', calls: 1, errors: 0, p50Ms: 12, p95Ms: 12, tokens: 0 }],
    tokens: 0,
    callsWithoutSize: 0,
  },
  searches: { total: 0, hits: 0, misses: 0, none: 0, pending: 0, hitRate: 0 },
  recentMisses: [],
};
const ACCOUNTS: AccountSummary[] = [
  { name: 'default', default: true, status: { state: 'ready', since }, oauth: false, overrides: [] },
  {
    name: 'work',
    label: 'Work',
    default: false,
    status: { state: 'stopped', since },
    oauth: false,
    overrides: ['GH'],
  },
];

function detail(accounts?: AccountSummary[]): ServerDetailResponse {
  return {
    server: server({ name: 'files', ...(accounts ? { accounts } : {}) }),
    config: {
      name: 'files',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', 'files'],
      env: { GH: 'secret:github-token', MODE: 'fast' },
      enabled: true,
      timeoutMs: 60000,
      startupTimeoutMs: 90000,
      disabledTools: [],
      protocol: 'auto',
    } as ServerDetailResponse['config'],
    tools: [],
  };
}

describe('Server detail: Accounts', () => {
  it('lists the accounts; Add stores secret values first; Make default; Remove', async () => {
    const posts: FakeCall[] = [];
    const record = (call: FakeCall) => {
      posts.push(call);
      return { body: { server: 'files', defaultAccount: 'default', accounts: ACCOUNTS } };
    };
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server({ accounts: ACCOUNTS })] },
      'GET /api/servers/files': detail(ACCOUNTS),
      'PUT /api/secrets/files-side-gh': (call: FakeCall) => {
        posts.push(call);
        return { body: { name: 'files-side-gh', restarted: [] } };
      },
      'POST /api/servers/files/accounts': record,
      'PUT /api/servers/files/accounts/default': record,
      'DELETE /api/servers/files/accounts/work': record,
    });
    const user = userEvent.setup();
    renderApp('/servers/files');
    const panel = await screen.findByRole('region', { name: 'Accounts' });
    const list = within(panel).getByRole('list', { name: 'Accounts of files' });
    const own = list.querySelector('[data-account="default"]') as HTMLElement;
    const work = list.querySelector('[data-account="work"]') as HTMLElement;
    expect(within(own).getByText('Default')).toBeInTheDocument();
    expect(within(work).getByText('Starts on first use')).toBeInTheDocument();
    expect(within(work).getByText('Its own GH.')).toBeInTheDocument();

    await user.click(within(work).getByRole('button', { name: 'Make work the default account' }));
    await waitFor(() => expect(posts.at(-1)?.body).toEqual({ account: 'work' }));

    await user.click(within(panel).getByRole('button', { name: 'Add account' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add an account to files' });
    await user.type(within(dialog).getByLabelText('Name'), 'work');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('An account with this name exists.');
    await user.clear(within(dialog).getByLabelText('Name'));
    await user.type(within(dialog).getByLabelText('Name'), 'side');
    // GH is a secret on the server, so the account's value is stored as one; MODE stays empty.
    await user.type(within(dialog).getByLabelText('GH for this account'), 'side-token-value');
    await user.click(within(dialog).getByRole('button', { name: 'Add account' }));
    await waitFor(() =>
      expect(posts.find((call) => call.path === '/api/servers/files/accounts')?.body).toEqual({
        name: 'side',
        env: { GH: 'secret:files-side-gh' },
      }),
    );
    const order = posts.map((call) => call.path);
    expect(order.indexOf('/api/secrets/files-side-gh')).toBeLessThan(
      order.indexOf('/api/servers/files/accounts'),
    );
    expect(posts.find((call) => call.path === '/api/secrets/files-side-gh')?.body).toEqual({
      value: 'side-token-value',
    });

    await user.click(within(work).getByRole('button', { name: 'Remove the account work' }));
    await user.click(await screen.findByRole('button', { name: 'Remove account' }));
    await waitFor(() => expect(posts.at(-1)?.method).toBe('DELETE'));
  });

  it('a server with only its own account says so, and offers Add', async () => {
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server()] },
      'GET /api/servers/files': detail(),
    });
    renderApp('/servers/files');
    const panel = await screen.findByRole('region', { name: 'Accounts' });
    expect(within(panel).getByText(/Only the server's own account/)).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Add account' })).toBeInTheDocument();
  });
});

describe('Tester: account', () => {
  it('a server with accounts gets a picker, and the run names the account', async () => {
    const tool: ToolInfo = {
      fullName: 'files__echo',
      server: 'files',
      name: 'echo',
      inputSchema: { type: 'object' },
      enabled: true,
      available: true,
    };
    const { calls } = fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server({ accounts: ACCOUNTS })] },
      'GET /api/tools': { tools: [tool] },
      'POST /api/tools/files__echo/validate': { result: 'valid' },
      'POST /api/tools/files__echo/test': {
        mode: 'model',
        outcome: 'ok',
        durationMs: 3,
        result: { content: [{ type: 'text', text: 'ok' }] },
      },
    });
    const user = userEvent.setup();
    renderApp('/tester?tool=files__echo');
    const picker = await screen.findByRole('combobox', { name: 'Account' });
    await selectOption(user, picker, 'work');
    await user.click(screen.getByRole('button', { name: /^Run/ }));
    await waitFor(() =>
      expect(calls.find((call) => call.path === '/api/tools/files__echo/test')?.body).toMatchObject({
        account: 'work',
      }),
    );
  });
});

describe('Call log: account', () => {
  it('a call made with another account shows it, and the filter asks for it', async () => {
    const call: CallSummary = {
      id: 7,
      at: new Date().toISOString(),
      client: { name: 'claude' },
      era: 'modern',
      tool: 'files__echo',
      server: 'files',
      durationMs: 12,
      outcome: 'ok',
      bodiesStored: false,
      account: 'work',
    };
    const { calls } = fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server({ accounts: ACCOUNTS })] },
      'GET /api/calls': { calls: [call] },
      'GET /api/calls/stats': STATS,
      'GET /api/profiles': { profiles: [] },
    });
    renderApp('/calls?account=work');
    expect(await screen.findByText('account', { exact: false, selector: '.sr-only' })).toBeInTheDocument();
    await waitFor(() =>
      expect(
        calls.some((entry) => entry.path.startsWith('/api/calls?') && entry.path.includes('account=work')),
      ).toBe(true),
    );
    expect(screen.getByLabelText('Account')).toHaveValue('work');
  });
});

describe('Profiles: account rules', () => {
  it('a listed server with accounts gets its rule: the default and which accounts it may use', async () => {
    const { calls } = fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server({ accounts: ACCOUNTS })] },
      'GET /api/profiles': {
        profiles: [
          {
            name: 'office',
            builtIn: false,
            servers: ['files'],
            enabledTools: 1,
            endpoint: 'http://127.0.0.1:47800/mcp/p/office',
          },
        ],
      },
      'PUT /api/profiles/office': (call: FakeCall) => ({
        body: {
          profile: { name: 'office', builtIn: false, servers: ['files'], enabledTools: 1, endpoint: '' },
        },
        call,
      }),
    });
    const user = userEvent.setup();
    renderApp('/profiles/office/edit');
    const rules = await screen.findByRole('group', { name: 'Accounts in this profile' });
    await selectOption(
      user,
      within(rules).getByRole('combobox', { name: 'Default account of files in this profile' }),
      'work',
    );
    await user.click(within(rules).getByRole('checkbox', { name: 'files may use default' }));
    await user.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'PUT')?.body).toEqual({
        servers: ['files'],
        accounts: { files: { default: 'work', only: ['work'] } },
      }),
    );
  });
});

// Several accounts per server in the dashboard: the Accounts panel on Server detail (the list with
// the default and "starts on first use", Add with values stored as secrets first, Make default,
// Remove; change 022: each account's sign-in type, Add with OAuth, Change sign-in, the note for a
// server with no credentials), the Tester's account picker, the account on Call log rows and its
// filter, and a profile's account rules.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { clientSecretName } from '@/components/accounts';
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
  {
    name: 'default',
    default: true,
    status: { state: 'ready', since },
    auth: 'none',
    oauth: false,
    overrides: [],
  },
  {
    name: 'work',
    label: 'Work',
    default: false,
    status: { state: 'stopped', since },
    auth: 'none',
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

const API_ACCOUNTS: AccountSummary[] = [
  {
    name: 'default',
    default: true,
    status: { state: 'ready', since },
    auth: 'none',
    oauth: false,
    overrides: [],
  },
  {
    name: 'work',
    default: false,
    status: { state: 'needs_auth', since },
    auth: 'oauth',
    oauth: true,
    overrides: [],
  },
];

function httpDetail(
  accounts: AccountSummary[] | undefined,
  config: Record<string, unknown> = { headers: { 'X-Api-Key': 'secret:api-key', 'X-Region': 'eu' } },
): ServerDetailResponse {
  return {
    server: server({ name: 'api', ...(accounts ? { accounts } : {}) }),
    config: {
      name: 'api',
      transport: 'http',
      url: 'https://api.example.test/mcp',
      headers: {},
      auth: 'none',
      enabled: true,
      timeoutMs: 60000,
      startupTimeoutMs: 90000,
      disabledTools: [],
      protocol: 'auto',
      ...(accounts
        ? {
            accounts: accounts
              .filter((a) => a.name !== 'default')
              .map((a) => ({ name: a.name, auth: a.auth })),
          }
        : {}),
      ...config,
    } as ServerDetailResponse['config'],
    tools: [],
  };
}

describe('Server detail: each account signs in its own way (change 022)', () => {
  const base = (extra: Record<string, unknown> = {}) => ({
    'GET /api/status': status(),
    'GET /api/servers': { servers: [server({ name: 'api', accounts: API_ACCOUNTS })] },
    'GET /api/secrets': { secrets: [{ name: 'api-side-client-secret', usedBy: [] }], missing: [] },
    'GET /api/auth/api': { status: { server: 'api', signedIn: false } },
    ...extra,
  });

  it('rows show Headers or OAuth; Add with OAuth stores the client secret first, then offers Sign in now', async () => {
    const calls: FakeCall[] = [];
    const record = (call: FakeCall) => {
      calls.push(call);
      return {
        body: {
          server: 'api',
          defaultAccount: 'default',
          accounts: API_ACCOUNTS,
          canAdd: true,
          transport: 'http',
        },
      };
    };
    fakeApi(
      base({
        'GET /api/servers/api': httpDetail(API_ACCOUNTS),
        'PUT /api/secrets/api-side-client-secret-2': (call: FakeCall) => {
          calls.push(call);
          return { body: { name: 'api-side-client-secret-2', restarted: [] } };
        },
        'POST /api/servers/api/accounts': record,
      }),
    );
    const user = userEvent.setup();
    renderApp('/servers/api');
    const panel = await screen.findByRole('region', { name: 'Accounts' });
    const list = within(panel).getByRole('list', { name: 'Accounts of api' });
    expect(
      within(list.querySelector('[data-account="default"]') as HTMLElement).getByText('Headers'),
    ).toBeInTheDocument();
    expect(
      within(list.querySelector('[data-account="work"]') as HTMLElement).getByText('OAuth'),
    ).toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: 'Add account' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add an account to api' });
    // Preselected to the server's own way: headers, with its header rows.
    expect(within(dialog).getByRole('radio', { name: /Headers/ })).toBeChecked();
    expect(within(dialog).getByLabelText('X-Api-Key for this account')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Name'), 'side');
    await user.click(within(dialog).getByRole('radio', { name: /OAuth/ }));
    // An OAuth account sends none of the server's secret headers, so there is no row for X-Api-Key.
    expect(within(dialog).queryByLabelText('X-Api-Key for this account')).toBeNull();
    await user.type(within(dialog).getByLabelText('Client ID'), 'mcpiertest-client');
    await user.type(within(dialog).getByLabelText('Client secret'), 'client-secret-value');
    await user.type(within(dialog).getByLabelText(/Scopes/), 'read write');
    await user.click(within(dialog).getByRole('button', { name: 'Add account' }));
    await waitFor(() =>
      expect(calls.find((call) => call.path === '/api/servers/api/accounts')?.body).toEqual({
        name: 'side',
        auth: 'oauth',
        oauth: {
          clientId: 'mcpiertest-client',
          clientSecret: 'secret:api-side-client-secret-2',
          scopes: ['read', 'write'],
        },
      }),
    );
    expect(calls[0]?.path).toBe('/api/secrets/api-side-client-secret-2');
    expect(await within(dialog).findByRole('button', { name: 'Sign in now' })).toBeInTheDocument();
  });

  it('Change sign-in on the default row changes the server, after the sign-out warning when it leaves OAuth', async () => {
    const calls: FakeCall[] = [];
    const accounts: AccountSummary[] = [
      { ...API_ACCOUNTS[0]!, auth: 'oauth', oauth: true },
      { ...API_ACCOUNTS[1]!, name: 'follows' },
    ];
    const detail = httpDetail(accounts, { auth: 'oauth', headers: {} });
    (detail.config as { accounts?: unknown[] }).accounts = [{ name: 'follows' }];
    fakeApi(
      base({
        'GET /api/servers/api': detail,
        'GET /api/auth/api': { status: { server: 'api', signedIn: true } },
        'PATCH /api/servers/api': (call: FakeCall) => {
          calls.push(call);
          return { body: { server: server({ name: 'api' }) } };
        },
      }),
    );
    const user = userEvent.setup();
    renderApp('/servers/api');
    const panel = await screen.findByRole('region', { name: 'Accounts' });
    await user.click(within(panel).getByRole('button', { name: 'Change how default signs in' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change how default signs in to api' });
    await user.click(within(dialog).getByRole('radio', { name: /Headers/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText(
        'Switching api to headers signs out 2 account(s) that sign in with OAuth through it and forgets their sign-ins.',
      ),
    ).toBeInTheDocument();
    expect(calls).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Sign out and switch' }));
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ method: 'PATCH', body: { auth: 'none' } }));
  });

  it('Change sign-in on another account warns before it leaves OAuth', async () => {
    const calls: FakeCall[] = [];
    fakeApi(
      base({
        'GET /api/servers/api': httpDetail(API_ACCOUNTS),
        'GET /api/auth/api?account=work': { status: { server: 'api', account: 'work', signedIn: true } },
        'PATCH /api/servers/api/accounts/work': (call: FakeCall) => {
          calls.push(call);
          return {
            body: {
              server: 'api',
              defaultAccount: 'default',
              accounts: API_ACCOUNTS,
              canAdd: true,
              transport: 'http',
            },
          };
        },
      }),
    );
    const user = userEvent.setup();
    renderApp('/servers/api');
    const panel = await screen.findByRole('region', { name: 'Accounts' });
    await user.click(within(panel).getByRole('button', { name: 'Change how work signs in' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change how work signs in to api' });
    await user.click(within(dialog).getByRole('radio', { name: /Headers/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText(
        'Signing work in with headers signs it out of api and forgets its OAuth sign-in.',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign out and switch' }));
    await waitFor(() => expect(calls.at(-1)?.body).toEqual({ auth: 'none' }));
  });

  it('a server with no credentials shows the note instead of Add account', async () => {
    fakeApi(base({ 'GET /api/servers/api': httpDetail(undefined, { headers: {} }) }));
    renderApp('/servers/api');
    const panel = await screen.findByRole('region', { name: 'Accounts' });
    expect(within(panel).queryByRole('button', { name: 'Add account' })).toBeNull();
    expect(within(panel).getByTestId('no-credentials')).toHaveTextContent(
      'This server uses no credentials, so it has nothing a second account could change. Add a header or switch it to OAuth to add accounts.',
    );
  });

  it('a stdio server with no environment variables shows its note', async () => {
    const plain = detail();
    (plain.config as { env?: object }).env = {};
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server()] },
      'GET /api/servers/files': plain,
    });
    renderApp('/servers/files');
    const panel = await screen.findByRole('region', { name: 'Accounts' });
    expect(within(panel).queryByRole('button', { name: 'Add account' })).toBeNull();
    expect(within(panel).getByTestId('no-credentials')).toHaveTextContent(
      'Add an environment variable to add accounts.',
    );
  });

  it("the client secret's name stays within 48 characters and avoids a taken name", () => {
    const long = 'a-very-long-server-name-for-testing';
    const name = clientSecretName(long, 'an-account-with-a-long-name', new Set());
    expect(name.length).toBeLessThanOrEqual(48);
    const taken = new Set([name]);
    const next = clientSecretName(long, 'an-account-with-a-long-name', taken);
    expect(next.length).toBeLessThanOrEqual(48);
    expect(next.endsWith('-2')).toBe(true);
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

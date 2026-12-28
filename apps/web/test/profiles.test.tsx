// Sprint 8, Phase 3: profiles in the dashboard. The Profiles list (default first, named ones,
// the empty state), create and edit (validation, API problems placed on their field, the name
// that cannot change), the delete dialog, the server chips and their edit dialog, the Add
// server picker, the Connect picker, the filters that appear only with named profiles, the
// Tester's profile picker, and live updates.
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type {
  ClientSnippet,
  ConnectResponse,
  ProfileInfo,
  ServerDetailResponse,
  ToolInfo,
  UsageResponse,
} from '@mcpier/shared';
import { currentLocation, fakeApi, renderApp, server, status, type FakeCall, selectOption } from './helpers';

const DEFAULT: ProfileInfo = {
  name: 'default',
  builtIn: true,
  servers: ['files', 'notes'],
  enabledTools: 20,
  endpoint: 'http://127.0.0.1:47800/mcp',
};
const WORK: ProfileInfo = {
  name: 'work',
  description: 'Day job',
  builtIn: false,
  servers: ['files'],
  enabledTools: 14,
  endpoint: 'http://127.0.0.1:47800/mcp/p/work',
  lastCallAt: new Date(Date.now() - 3 * 60_000).toISOString(),
};

const SERVERS = [server({ name: 'files', profiles: ['work'] }), server({ name: 'notes', profiles: [] })];

function usage(): UsageResponse {
  return {
    from: '2026-10-17T00:00:00.000Z',
    to: '2026-10-24T00:00:00.000Z',
    bucket: 'day',
    timeZone: 'UTC',
    clipped: false,
    retentionDays: 30,
    totals: {
      calls: 3,
      errors: 0,
      errorRate: 0,
      tokens: 30,
      avgTokensPerCall: 10,
      p95TokensPerCall: 10,
      p50Ms: 5,
      p95Ms: 5,
      callsWithoutSize: 0,
      searchTokens: 0,
      searches: 0,
    },
    previous: {
      calls: 0,
      errors: 0,
      errorRate: null,
      tokens: 0,
      avgTokensPerCall: null,
      p95TokensPerCall: null,
      p50Ms: null,
      p95Ms: null,
      callsWithoutSize: 0,
      searchTokens: 0,
      searches: 0,
      from: '2026-10-10T00:00:00.000Z',
      to: '2026-10-17T00:00:00.000Z',
    },
    series: [
      {
        start: '2026-10-23T00:00:00.000Z',
        calls: 3,
        errors: 0,
        tokens: 30,
        p50Ms: 5,
        byServer: { files: 3 },
        byClient: { app: 3 },
      },
    ],
    byServer: [{ server: 'files', calls: 3, errors: 0, tokens: 30, p50Ms: 5, series: [3] }],
    heaviestTools: [],
    byClient: [{ client: 'app', calls: 3, share: 1 }],
    byProfile: [
      { profile: 'work', calls: 2, share: 2 / 3 },
      { profile: 'default', calls: 1, share: 1 / 3 },
    ],
  };
}

function routes(profiles: ProfileInfo[] = [DEFAULT, WORK], extra: Record<string, unknown> = {}) {
  return {
    'GET /api/status': status({ servers: { configured: 2, enabled: 2, byStatus: { ready: 2 } } }),
    'GET /api/servers': { servers: SERVERS },
    'GET /api/profiles': { profiles },
    'GET /api/usage': usage(),
    'GET /api/calls': { calls: [] },
    'GET /api/calls/stats': {
      calls: {
        total: 0,
        errors: 0,
        errorRate: null,
        p50Ms: null,
        p95Ms: null,
        byOutcome: {},
        byServer: [],
        tokens: 0,
        callsWithoutSize: 0,
      },
      searches: { total: 0, hits: 0, misses: 0, none: 0, pending: 0, hitRate: null },
      recentMisses: [],
    },
    ...extra,
  } as Record<string, object>;
}

describe('the Profiles page', () => {
  it('lists the built-in default first, then named profiles with their details', async () => {
    fakeApi(routes());
    renderApp('/profiles');
    const cards = await screen.findAllByRole('region', { name: /^Profile / });
    expect(cards.map((card) => card.getAttribute('data-profile'))).toEqual(['default', 'work']);
    const builtIn = within(cards[0]!);
    expect(builtIn.getByText('Built in')).toBeInTheDocument();
    expect(builtIn.queryByRole('button', { name: /Delete/ })).toBeNull();
    expect(builtIn.getByText('http://127.0.0.1:47800/mcp')).toBeInTheDocument();
    const work = within(cards[1]!);
    expect(work.getByText('Day job')).toHaveClass('line-clamp-1');
    expect(work.getByText('files')).toBeInTheDocument();
    expect(work.getByText('14 tools')).toBeInTheDocument();
    expect(work.getByText(/Last call 3m/)).toBeInTheDocument();
    expect(work.getByRole('button', { name: 'Copy the work endpoint' })).toBeInTheDocument();
    expect(work.getByText(/calls this week/)).toBeInTheDocument();
    expect(screen.queryByText('No profiles yet.')).toBeNull();
  });

  it('without named profiles: one line and one action', async () => {
    fakeApi(routes([DEFAULT]));
    renderApp('/profiles');
    expect(await screen.findByText('No profiles yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create a profile' })).toHaveAttribute('href', '/profiles/new');
  });

  it('the sidebar lists Profiles under Manage, after Servers', async () => {
    fakeApi(routes());
    renderApp('/profiles');
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    const links = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent?.replace(/\d+$/, ''));
    expect(links.slice(0, 3)).toEqual(['Servers', 'Profiles', 'Tools']);
  });
});

describe('creating and editing a profile', () => {
  it('validates the name, then creates the profile with the checked servers', async () => {
    const { calls } = fakeApi(
      routes(undefined, {
        'POST /api/profiles': (call: FakeCall) => ({
          status: 201,
          body: { profile: { ...WORK, ...(call.body as object) } },
        }),
      }),
    );
    const user = userEvent.setup();
    renderApp('/profiles/new');
    await user.click(await screen.findByRole('button', { name: 'Create profile' }));
    expect(screen.getByText('Name is required.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Name'), 'Bad Name');
    expect(screen.getByText(/Name must be a lowercase slug/)).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Name'));
    await user.type(screen.getByLabelText('Name'), 'home');
    await user.type(screen.getByLabelText('Description'), 'Evenings');
    await user.type(screen.getByLabelText('Find a server'), 'not');
    expect(screen.queryByLabelText('files')).toBeNull();
    await user.click(screen.getByLabelText('notes'));
    await user.click(screen.getByRole('button', { name: 'Create profile' }));
    await waitFor(() =>
      expect(calls.some((call) => call.method === 'POST' && call.path === '/api/profiles')).toBe(true),
    );
    expect(calls.find((call) => call.method === 'POST')!.body).toEqual({
      name: 'home',
      description: 'Evenings',
      servers: ['notes'],
    });
    await waitFor(() => expect(currentLocation()).toBe('/profiles'));
  });

  it('shows what clients will see as the form changes, and Select ready checks the ready servers', async () => {
    fakeApi(routes());
    const user = userEvent.setup();
    renderApp('/profiles/new');
    const preview = await screen.findByRole('region', { name: 'What clients will see' });
    expect(await within(preview).findByTestId('profile-endpoint')).toHaveTextContent(
      'http://127.0.0.1:47800/mcp/p/<name>',
    );
    await user.type(screen.getByLabelText('Name'), 'home');
    expect(within(preview).getByTestId('profile-endpoint')).toHaveTextContent(
      'http://127.0.0.1:47800/mcp/p/home',
    );
    expect(preview).toHaveTextContent('0 tools from 0 servers');
    await user.click(screen.getByRole('button', { name: 'Select ready' }));
    expect(screen.getByLabelText('files')).toBeChecked();
    expect(screen.getByLabelText('notes')).toBeChecked();
    expect(preview).toHaveTextContent('28 tools from 2 servers');
  });

  it('places API problems on their field', async () => {
    fakeApi(
      routes(undefined, {
        'POST /api/profiles': () => ({
          status: 400,
          body: {
            error: {
              code: 'invalid_request',
              message: 'The profile is invalid.',
              problems: ['servers[0]: there is no server named "notes"'],
            },
          },
        }),
      }),
    );
    const user = userEvent.setup();
    renderApp('/profiles/new');
    await user.type(await screen.findByLabelText('Name'), 'home');
    await user.click(screen.getByLabelText('notes'));
    await user.click(screen.getByRole('button', { name: 'Create profile' }));
    expect(await screen.findByText('there is no server named "notes"')).toBeInTheDocument();
  });

  it('editing: the name cannot change (said on the field), and a rename refusal lands there too', async () => {
    const { calls } = fakeApi(
      routes(undefined, {
        'PUT /api/profiles/work': () => ({
          status: 400,
          body: {
            error: {
              code: 'invalid_request',
              message: 'The profile is invalid.',
              problems: [
                'name: must stay "work"; a profile cannot be renamed (create a new profile and delete this one)',
              ],
            },
          },
        }),
      }),
    );
    const user = userEvent.setup();
    renderApp('/profiles/work/edit');
    const name = await screen.findByLabelText('Name');
    expect(name).toBeDisabled();
    expect(name).toHaveValue('work');
    expect(
      screen.getByText(/The name is part of the URL clients use, so it cannot change/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('files')).toBeChecked();
    expect(screen.getByLabelText('Description')).toHaveValue('Day job');
    await user.click(screen.getByLabelText('notes'));
    await user.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(
      await screen.findByText(/^Name must stay "work"; a profile cannot be renamed/),
    ).toBeInTheDocument();
    expect(calls.find((call) => call.method === 'PUT')!.body).toEqual({
      description: 'Day job',
      servers: ['files', 'notes'],
    });
  });

  it('the default profile cannot be edited', async () => {
    fakeApi(routes());
    renderApp('/profiles/default/edit');
    expect(await screen.findByText('The default profile is built in')).toBeInTheDocument();
  });
});

describe('deleting a profile', () => {
  it('the destructive dialog says clients stop working and when it was last used', async () => {
    const { calls } = fakeApi(routes(undefined, { 'DELETE /api/profiles/work': { removed: 'work' } }));
    const user = userEvent.setup();
    renderApp('/profiles');
    await user.click(await screen.findByRole('button', { name: 'Delete work' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/Clients configured with its URL stop working/)).toBeInTheDocument();
    expect(within(dialog).getByText('http://127.0.0.1:47800/mcp/p/work')).toBeInTheDocument();
    expect(within(dialog).getByText(/Last used 3m/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Delete profile' }));
    await waitFor(() =>
      expect(calls.some((call) => call.method === 'DELETE' && call.path === '/api/profiles/work')).toBe(true),
    );
  });
});

function detail(name: string): ServerDetailResponse {
  return {
    server: SERVERS.find((entry) => entry.name === name)!,
    config: {
      name,
      transport: 'stdio',
      command: 'npx',
      args: [],
      env: {},
      enabled: true,
      timeoutMs: 1,
      startupTimeoutMs: 1,
      disabledTools: [],
      protocol: 'auto',
    } as ServerDetailResponse['config'],
    tools: [],
  };
}

describe("a server's profiles", () => {
  it('shows the chips and edits them in a dialog', async () => {
    const { calls } = fakeApi(
      routes(
        [
          DEFAULT,
          WORK,
          { ...WORK, name: 'home', servers: [], description: undefined, endpoint: 'x' } as ProfileInfo,
        ],
        {
          'GET /api/servers/files': detail('files'),
          'PUT /api/profiles/work': { profile: WORK },
          'PUT /api/profiles/home': { profile: WORK },
        },
      ),
    );
    const user = userEvent.setup();
    renderApp('/servers/files');
    const connection = await screen.findByRole('region', { name: 'Connection' });
    expect(await within(connection).findByText('work')).toBeInTheDocument();
    await user.click(within(connection).getByRole('button', { name: 'Edit the profiles of files' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('work')).toBeChecked();
    expect(within(dialog).getByLabelText('home')).not.toBeChecked();
    await user.click(within(dialog).getByLabelText('work'));
    await user.click(within(dialog).getByLabelText('home'));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(2));
    const puts = calls.filter((call) => call.method === 'PUT');
    expect(puts.find((call) => call.path === '/api/profiles/work')!.body).toEqual({
      description: 'Day job',
      servers: [],
    });
    expect(puts.find((call) => call.path === '/api/profiles/home')!.body).toEqual({ servers: ['files'] });
  });

  it('without named profiles: "default only" and a link to create one', async () => {
    fakeApi(routes([DEFAULT], { 'GET /api/servers/notes': detail('notes') }));
    renderApp('/servers/notes');
    const connection = await screen.findByRole('region', { name: 'Connection' });
    expect(await within(connection).findByText(/default only/)).toBeInTheDocument();
    expect(within(connection).getByRole('link', { name: 'Create a profile' })).toBeInTheDocument();
  });
});

describe('the Add server profiles picker', () => {
  it('sends the checked profiles with the entry', async () => {
    const { calls } = fakeApi(
      routes(undefined, {
        'GET /api/secrets': { secrets: [], missing: [] },
        'POST /api/servers': (call: FakeCall) => ({
          status: 201,
          body: { server: server({ name: (call.body as { name: string }).name }) },
        }),
      }),
    );
    const user = userEvent.setup();
    renderApp('/servers/new');
    await user.type(await screen.findByLabelText('Name'), 'tasks');
    await user.type(screen.getByLabelText('Command'), 'npx');
    const group = await screen.findByRole('group', { name: 'Profiles' });
    await user.click(within(group).getByLabelText('work'));
    await user.click(screen.getByRole('button', { name: 'Save server' }));
    await waitFor(() =>
      expect(calls.some((call) => call.method === 'POST' && call.path === '/api/servers')).toBe(true),
    );
    expect(calls.find((call) => call.path === '/api/servers' && call.method === 'POST')!.body).toMatchObject({
      name: 'tasks',
      profiles: ['work'],
    });
  });

  it('is not shown without named profiles', async () => {
    fakeApi(routes([DEFAULT], { 'GET /api/secrets': { secrets: [], missing: [] } }));
    renderApp('/servers/new');
    await screen.findByLabelText('Name');
    expect(screen.queryByRole('group', { name: 'Profiles' })).toBeNull();
  });
});

const snippet = (url: string): ClientSnippet => ({
  client: 'cursor',
  title: 'Grok Build (formerly Cursor)',
  transport: 'http',
  configLocations: [],
  format: 'json',
  snippet: JSON.stringify({ mcpServers: { mcpier: { url } } }),
  steps: [],
});

describe('the Connect page profile picker', () => {
  it('changes every snippet on the page', async () => {
    const connect = (profile?: string): ConnectResponse => ({
      url: profile ? `http://127.0.0.1:47800/mcp/p/${profile}` : 'http://127.0.0.1:47800/mcp',
      port: 47800,
      placeholder: false,
      ...(profile ? { profile } : {}),
      clients: [snippet(profile ? `http://127.0.0.1:47800/mcp/p/${profile}` : 'http://127.0.0.1:47800/mcp')],
    });
    fakeApi(
      routes(undefined, { 'GET /api/connect': connect(), 'GET /api/connect?profile=work': connect('work') }),
    );
    const user = userEvent.setup();
    renderApp('/connect');
    expect(await screen.findByText(/"url":"http:\/\/127\.0\.0\.1:47800\/mcp"/)).toBeInTheDocument();
    await selectOption(user, screen.getByLabelText('Profile'), 'work');
    expect(await screen.findByText(/\/mcp\/p\/work"/)).toBeInTheDocument();
    // Sprint 10: /connect redirects to the Clients page, which keeps the query string.
    expect(currentLocation()).toBe('/clients?tab=manual&profile=work');
  });
});

describe('profile filters appear only with named profiles', () => {
  it.each([
    ['/calls', 'Calls'],
    ['/usage', 'Usage'],
  ])('%s', async (path) => {
    // On Calls the profile filter sits under More filters.
    const openMore = async () => {
      if (path === '/calls')
        await userEvent.click(await screen.findByRole('button', { name: 'More filters' }));
    };
    fakeApi(routes([DEFAULT]));
    const first = renderApp(path);
    await screen.findByRole('heading', { level: 1 });
    await openMore();
    await waitFor(() => expect(screen.queryByText('Loading usage')).toBeNull());
    expect(screen.queryByLabelText('Profile')).toBeNull();
    first.unmount();

    fakeApi(routes());
    renderApp(path);
    await openMore();
    expect(await screen.findByLabelText('Profile')).toBeInTheDocument();
  });

  it('the Call log filter goes into the URL and the requests', async () => {
    const { calls } = fakeApi(routes());
    const user = userEvent.setup();
    renderApp('/calls');
    await user.click(await screen.findByRole('button', { name: 'More filters' }));
    await selectOption(user, await screen.findByLabelText('Profile'), 'work');
    await waitFor(() => expect(currentLocation()).toBe('/calls?profile=work'));
    await waitFor(() =>
      expect(
        calls.some((call) => call.path.startsWith('/api/calls?') && call.path.includes('profile=work')),
      ).toBe(true),
    );
    expect(
      calls.some((call) => call.path.startsWith('/api/calls/stats') && call.path.includes('profile=work')),
    ).toBe(true);
  });

  it('Usage: the By profile card, and the filter in the URL', async () => {
    const { calls } = fakeApi(routes());
    const user = userEvent.setup();
    renderApp('/usage');
    const card = await screen.findByRole('region', { name: 'By profile' });
    expect(within(card).getByText('67%')).toBeInTheDocument();
    await selectOption(user, screen.getByLabelText('Profile'), 'work');
    await waitFor(() =>
      expect(
        calls.some((call) => call.path.includes('/api/usage?') && call.path.includes('profile=work')),
      ).toBe(true),
    );
    expect(currentLocation()).toBe('/usage?profile=work');
  });

  it('Usage has no By profile card without named profiles', async () => {
    fakeApi(routes([DEFAULT]));
    renderApp('/usage');
    await screen.findByRole('region', { name: 'By client' });
    expect(screen.queryByRole('region', { name: 'By profile' })).toBeNull();
  });

  it("the Activity tab's filter", async () => {
    const { calls } = fakeApi(routes(undefined, { 'GET /api/servers/files': detail('files') }));
    const user = userEvent.setup();
    renderApp('/servers/files?tab=activity');
    const panel = await screen.findByRole('region', { name: 'Calls of this server' });
    await selectOption(user, await within(panel).findByLabelText('Profile'), 'default');
    await waitFor(() =>
      expect(
        calls.some((call) => call.path.includes('server=files') && call.path.includes('profile=default')),
      ).toBe(true),
    );
  });
});

describe("the Tester's profile picker", () => {
  const tool: ToolInfo = {
    fullName: 'files__read',
    server: 'files',
    name: 'read',
    inputSchema: { type: 'object' },
    enabled: true,
    available: true,
  };

  it('runs as the chosen profile in model mode only', async () => {
    const { calls } = fakeApi(
      routes(undefined, {
        'GET /api/tools': { tools: [tool] },
        'POST /api/tools/files__read/validate': { result: 'valid' },
        'POST /api/tools/files__read/test': {
          mode: 'model',
          outcome: 'ok',
          durationMs: 1,
          result: { content: [{ type: 'text', text: 'ok' }] },
        },
      }),
    );
    const user = userEvent.setup();
    renderApp('/tester?tool=files__read');
    const picker = await screen.findByLabelText('As profile');
    expect(picker).toHaveTextContent('default (every server)');
    await selectOption(user, picker, 'work');
    await user.click(await screen.findByRole('button', { name: 'Run' }));
    await waitFor(() => expect(calls.filter((call) => call.path.endsWith('/test'))).toHaveLength(1));
    expect(calls.find((call) => call.path.endsWith('/test'))!.body).toEqual({
      mode: 'model',
      arguments: {},
      profile: 'work',
    });
    // Raw mode has no picker and sends no profile.
    await user.click(screen.getByLabelText('Raw'));
    expect(screen.queryByLabelText('As profile')).toBeNull();
  });
});

describe('live updates', () => {
  it('profiles_changed refetches the profiles; config_warnings shows the banner', async () => {
    let list: ProfileInfo[] = [DEFAULT];
    const { calls } = fakeApi(
      routes(undefined, { 'GET /api/profiles': () => ({ body: { profiles: list } }) }),
    );
    const { events } = renderApp('/profiles');
    expect(await screen.findByText('No profiles yet.')).toBeInTheDocument();
    list = [DEFAULT, WORK];
    act(() => events.emit({ type: 'profiles_changed', data: { names: ['work'], removed: [] } }));
    expect(await screen.findByRole('region', { name: 'Profile work' })).toBeInTheDocument();
    expect(calls.filter((call) => call.path === '/api/profiles').length).toBeGreaterThanOrEqual(2);

    act(() =>
      events.emit({
        type: 'config_warnings',
        data: {
          warnings: {
            file: 'config.json',
            problems: ['profiles[1].servers[0]: there is no server named "gone"; this name is ignored'],
            since: 'x',
          },
        },
      }),
    );
    const banner = await screen.findByRole('status', { name: 'Config warnings' });
    expect(within(banner).getByText(/there is no server named "gone"/)).toBeInTheDocument();
    act(() => events.emit({ type: 'config_warnings', data: { warnings: null } }));
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Config warnings' })).toBeNull());
  });
});

describe('the Connect page under npx', () => {
  it('shows the one-line hint to install globally', async () => {
    fakeApi(
      routes([DEFAULT], {
        'GET /api/connect': {
          url: 'http://127.0.0.1:47800/mcp',
          port: 47800,
          placeholder: false,
          installMode: 'npx',
          hint: 'MCPier is running through npx. Install it globally for a stable command: npm install -g mcpier-gateway',
          clients: [snippet('http://127.0.0.1:47800/mcp')],
        } satisfies ConnectResponse,
      }),
    );
    renderApp('/connect');
    expect(await screen.findByRole('note')).toHaveTextContent('npm install -g mcpier-gateway');
  });
});

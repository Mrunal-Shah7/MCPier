// Phase 4: Servers, Tools, Connect and Settings pages: loading, empty and error states,
// main actions, and validation messages.
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { connectSnippets, defaultConfig, type ToolInfo } from '@mcpier/shared';
import { currentLocation, fakeApi, renderApp, selectOption, server, status } from './helpers';
import { shortPath } from '@/pages/clients';
import { formatRelative } from '@/components/common';
import { setTheme } from '@/lib/theme';

const failing = (message: string) => () => ({
  status: 500,
  body: { error: { code: 'internal_error', message } },
});
const never = () => new Promise<never>(() => {});
// Sprint 7: a server's name also shows in the Needs attention rail; this is its table row.
const rowOf = async (name: string) =>
  (await screen.findAllByText(name)).map((element) => element.closest('tr')).find((row) => row !== null)!;

function tool(name: string, overrides: Partial<ToolInfo> = {}): ToolInfo {
  return {
    fullName: `files__${name}`,
    server: 'files',
    name,
    description: `Does ${name}`,
    inputSchema: { type: 'object' },
    enabled: true,
    available: true,
    ...overrides,
  };
}

describe('Servers page', () => {
  it('loading', async () => {
    const { fetchMock } = fakeApi({ 'GET /api/status': status() });
    const real = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input, init) =>
      String(input).endsWith('/api/servers') ? never() : real(input, init),
    );
    renderApp('/servers');
    expect(await screen.findByRole('status', { name: 'Loading servers' })).toBeInTheDocument();
  });

  it('empty: points to Add server (once, TR-037) and the CLI', async () => {
    fakeApi({ 'GET /api/status': status(), 'GET /api/servers': { servers: [] } });
    renderApp('/servers');
    expect(await screen.findByText('No servers yet')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Add server/ })).toHaveLength(1);
    expect(screen.getByText(/mcpier server add/)).toBeInTheDocument();
  });

  it('error', async () => {
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': failing('Internal error. See the gateway log for details.'),
    });
    renderApp('/servers');
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot load the servers');
  });

  it('shows status detail and runs an action, showing starting at once', async () => {
    let posted: string | undefined;
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': {
        servers: [server({ status: { state: 'stopped', since: 'x' }, description: 'Local files' })],
      },
      'POST /api/servers/files/start': (call) => {
        posted = call.path;
        return { body: { server: server({ status: { state: 'starting', since: 'y' } }) } };
      },
    });
    const user = userEvent.setup();
    renderApp('/servers');
    const row = await rowOf('files');
    expect(within(row).getByText('Stopped')).toBeInTheDocument();
    expect(within(row).getByText('Local files')).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: 'Actions for files' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Start' }));
    expect(await within(row).findByText('Starting')).toBeInTheDocument();
    expect(posted).toBe('/api/servers/files/start');
    expect(await screen.findByText('Starting files.')).toBeInTheDocument();
  });

  it('delete asks for confirmation naming the server', async () => {
    let deleted = false;
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server()] },
      'DELETE /api/servers/files': () => {
        deleted = true;
        return { body: { removed: 'files' } };
      },
    });
    const user = userEvent.setup();
    renderApp('/servers');
    await user.click(await screen.findByRole('button', { name: 'Actions for files' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete…' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Delete files?');
    expect(deleted).toBe(false);
    expect(dialog).toHaveTextContent('Its secrets stay in Credential Manager.');
    await user.click(within(dialog).getByRole('button', { name: 'Delete files' }));
    await waitFor(() => expect(deleted).toBe(true));
    await waitFor(() => expect(screen.queryByRole('row', { name: /files/ })).toBeNull());
  });

  it('a failed action says why', async () => {
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server({ enabled: false, status: { state: 'stopped', since: 'x' } })] },
      'POST /api/servers/files/enable': () => ({
        status: 409,
        body: { error: { code: 'config_invalid', message: 'config.json has problems; fix the file first.' } },
      }),
    });
    const user = userEvent.setup();
    renderApp('/servers');
    await user.click(await screen.findByRole('button', { name: 'Actions for files' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Enable' }));
    expect(await screen.findByText('Could not enable files')).toBeInTheDocument();
    // The toast's screen-reader announcement may briefly repeat the text (Sprint 7: seen under load).
    expect(screen.getAllByText(/fix the file first/).length).toBeGreaterThan(0);
  });
});

describe('Servers page: attention', () => {
  it('a server whose command was not found offers Edit, not Restart (TR-023)', async () => {
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': {
        servers: [
          server({
            name: 'broken',
            status: {
              state: 'error',
              since: 'x',
              detail: 'The command "nope" was not found. Check the spelling.',
            },
          }),
        ],
      },
    });
    renderApp('/servers');
    const panel = await screen.findByRole('region', { name: '1 server needs your attention' });
    expect(panel).toHaveTextContent('broken could not start: its command was not found');
    expect(within(panel).getByRole('link', { name: 'Edit broken' })).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Restart broken' })).toBeNull();
  });

  it('a signed-out server whose default account works does not say its tools are missing (TR-067)', async () => {
    const signedOut = { transport: 'http' as const, status: { state: 'needs_auth' as const, since: 'x' } };
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': {
        servers: [
          server({ name: 'notion', ...signedOut, toolsFrom: 'key' }),
          server({ name: 'linear', ...signedOut }),
        ],
      },
    });
    renderApp('/servers');
    const panel = await screen.findByRole('region', { name: '2 servers need your attention' });
    expect(panel).toHaveTextContent('notion needs you to sign in to use its own account');
    expect(panel).toHaveTextContent('linear needs you to sign in before its tools appear');
  });

  it('lists problems above the table, each with its fix, and counts them in the filter', async () => {
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': {
        servers: [
          server(),
          server({ name: 'notion', transport: 'http', status: { state: 'needs_auth', since: 'x' } }),
          server({ name: 'broken', status: { state: 'crashed', since: 'x', detail: 'spawn nope ENOENT' } }),
        ],
      },
    });
    renderApp('/servers');
    const panel = await screen.findByRole('region', { name: '2 servers need your attention' });
    expect(within(panel).getByRole('button', { name: 'Sign in to notion' })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Restart broken' })).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Edit broken' })).toHaveAttribute(
      'href',
      '/servers/broken/edit',
    );
    const filter = screen.getByRole('group', { name: 'Filter servers' });
    expect(within(filter).getByRole('button', { name: 'Attention 2' })).toBeInTheDocument();
    // The page summary sits behind the header's info button.
    await userEvent.hover(screen.getByRole('button', { name: 'About Servers' }));
    expect((await screen.findAllByText(/1 of 3 are ready; 2 need you/)).length).toBeGreaterThan(0);
  });

  it('shows no attention panel when everything is fine', async () => {
    fakeApi({ 'GET /api/status': status(), 'GET /api/servers': { servers: [server()] } });
    renderApp('/servers');
    await rowOf('files');
    expect(screen.queryByRole('region', { name: /need your attention|needs your attention/ })).toBeNull();
  });
});

describe('Tools page', () => {
  it('search shows what search_tools returns, with the limit and server sent', async () => {
    const { calls } = fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server()] },
      'GET /api/tools/search': {
        query: 'read file',
        results: [
          {
            name: 'files__read_text_file',
            server: 'files',
            description: 'Read a file',
            inputSchema: {},
            available: true,
          },
          {
            name: 'gh__read_file',
            server: 'gh',
            description: 'Read from GitHub',
            inputSchema: {},
            available: false,
            serverStatus: 'needs_auth',
          },
        ],
      },
    });
    const user = userEvent.setup();
    renderApp('/tools');
    await user.type(await screen.findByLabelText('What do you want to do?'), 'read file');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    const results = await screen.findByRole('list', { name: 'Search results' });
    const items = within(results).getAllByRole('listitem');
    // Sprint 7: each result also shows the server tile and the description.
    expect(items[0]).toHaveTextContent(/^1.*files__read_text_file.*available$/);
    expect(items[1]).toHaveTextContent('gh__read_file');
    expect(within(items[1]!).getByText('Needs sign-in')).toBeInTheDocument();
    const search = calls.find((call) => call.path.startsWith('/api/tools/search'))!;
    expect(search.path).toBe('/api/tools/search?q=read+file&limit=5');
    expect(search.headers['x-mcpier-client']).toBe('dashboard');
  });

  it('a search error is shown', async () => {
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [] },
      'GET /api/tools/search': () => ({
        status: 400,
        body: {
          error: {
            code: 'invalid_request',
            message: 'Give a query (what you want to do), or call list_servers.',
          },
        },
      }),
    });
    const user = userEvent.setup();
    renderApp('/tools');
    await user.type(await screen.findByLabelText('What do you want to do?'), 'x');
    await user.click(await screen.findByRole('button', { name: 'Search' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Give a query');
  });

  it('catalog: filters, toggles, and links to the tool on its server page', async () => {
    let toggled: string | undefined;
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server()] },
      'GET /api/tools': {
        tools: [tool('read_file'), tool('write_file', { enabled: false }), tool('old', { available: false })],
      },
      'POST /api/tools/files__write_file/enable': (call) => {
        toggled = call.path;
        return { body: { tool: tool('write_file') } };
      },
    });
    const user = userEvent.setup();
    renderApp('/tools');
    await user.click(await screen.findByRole('tab', { name: 'Catalog' }));
    const table = await screen.findByRole('table');
    // The header, one row naming the server, then its three tools.
    expect(within(table).getAllByRole('row')).toHaveLength(5);
    expect(table.querySelector('[data-group="files"]')).toHaveTextContent('3 tools');
    expect(within(table).getByRole('link', { name: 'files__read_file' })).toHaveAttribute(
      'href',
      '/servers/files?tab=tools&tool=read_file',
    );
    await user.click(within(table).getByRole('switch', { name: 'Enable files__write_file' }));
    await waitFor(() => expect(toggled).toBe('/api/tools/files__write_file/enable'));
    // Filter: unavailable only (Sprint 7: a segmented control instead of a select).
    await user.click(
      within(screen.getByRole('group', { name: 'Available' })).getByRole('button', { name: 'Unavailable' }),
    );
    await waitFor(() => expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3));
  });

  it('catalog empty state', async () => {
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [] },
      'GET /api/tools': { tools: [] },
    });
    const user = userEvent.setup();
    renderApp('/tools');
    await user.click(await screen.findByRole('tab', { name: 'Catalog' }));
    expect(await screen.findByText('No tools yet')).toBeInTheDocument();
  });
});

describe('Connect page', () => {
  const clients = connectSnippets({ nodePath: 'C:\\node.exe', cliEntry: 'C:\\repo\\mcpier.js', port: 47800 });

  it('one card per client, with copy and steps', async () => {
    fakeApi({
      'GET /api/status': status(),
      'GET /api/connect': { url: 'http://127.0.0.1:47800/mcp', port: 47800, placeholder: false, clients },
    });
    const user = userEvent.setup();
    renderApp('/connect');
    expect(await screen.findByText('Claude Desktop')).toBeInTheDocument();
    for (const client of clients) {
      await user.click(screen.getByRole('tab', { name: client.title }));
      expect(
        await screen.findByRole('button', { name: `Copy the ${client.title} snippet` }),
      ).toBeInTheDocument();
    }
    expect(screen.queryByText('Placeholder paths')).toBeNull();
    expect(screen.getByText(/C:\\\\repo\\\\mcpier.js/)).toBeInTheDocument();
  });

  it('says so when the paths are placeholders', async () => {
    fakeApi({
      'GET /api/status': status(),
      'GET /api/connect': {
        url: 'x',
        port: 1,
        placeholder: true,
        note: 'These paths are placeholders.',
        clients,
      },
    });
    renderApp('/connect');
    expect(await screen.findByText('Placeholder paths')).toBeInTheDocument();
    expect(screen.getByText('These paths are placeholders.')).toBeInTheDocument();
  });

  it('error', async () => {
    fakeApi({ 'GET /api/status': status(), 'GET /api/connect': failing('boom') });
    renderApp('/connect');
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot load the snippets');
  });
});

describe('Settings page', () => {
  const settings = defaultConfig().settings;

  it('shows validation messages and saves a valid change with the restart note', async () => {
    let patch: Record<string, unknown> | undefined;
    fakeApi({
      'GET /api/status': status(),
      'GET /api/settings': { settings },
      'GET /api/meta-texts': { texts: [], anyEdited: false },
      'PATCH /api/settings': (call) => {
        patch = call.body as Record<string, unknown>;
        return {
          body: {
            settings: { ...settings, resultSizeLimitKb: 64, port: 48000 },
            restartRequired: true,
            notes: ['The port change is saved. MCPier keeps listening on 47800 until it restarts.'],
          },
        };
      },
    });
    const user = userEvent.setup();
    renderApp('/settings');
    const limit = await screen.findByLabelText('Result size limit (KB)');
    await user.clear(limit);
    await user.type(limit, '0');
    expect(await screen.findByText(/Result size limit \(KB\) must be at least 1/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeDisabled();
    await user.clear(limit);
    await user.type(limit, '64');
    const port = screen.getByLabelText('Port');
    await user.clear(port);
    await user.type(port, '80');
    expect(await screen.findByText(/Port must be between 1024 and 65535/)).toBeInTheDocument();
    await user.clear(port);
    await user.type(port, '48000');
    // The CIMD URL is on the Security tab; the changes on General are kept while switching.
    await user.click(screen.getByRole('tab', { name: 'Security' }));
    await user.type(screen.getByLabelText(/Client ID Metadata Document URL/), 'http://insecure.example');
    expect(await screen.findByText(/must be an https:\/\/ URL/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeDisabled();
    // From another tab, Save is open and takes you to the tab with the problem.
    await user.click(screen.getByRole('tab', { name: 'General' }));
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(screen.getByRole('tab', { name: /^Security/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Security, 1 problem' })).toBeInTheDocument();
    await user.clear(screen.getByLabelText(/Client ID Metadata Document URL/));
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(patch).toMatchObject({ resultSizeLimitKb: 64, port: 48000, cimdUrl: null }));
    expect(await screen.findByText(/keeps listening on 47800/)).toBeInTheDocument();
    // Read-only facts, on the System tab.
    await user.click(screen.getByRole('tab', { name: 'System' }));
    expect(screen.getByText('C:\\Users\\me\\AppData\\Local\\MCPier')).toBeInTheDocument();
    expect(screen.getByText('4242')).toBeInTheDocument();
  });

  it('the save bar appears only after a change, names it, and Discard puts it back', async () => {
    fakeApi({ 'GET /api/status': status(), 'GET /api/settings': { settings } });
    const user = userEvent.setup();
    renderApp('/settings');
    const limit = await screen.findByLabelText('Result size limit (KB)');
    expect(screen.queryByRole('region', { name: 'Unsaved changes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save settings' })).toBeNull();
    await user.type(limit, '0');
    const bar = screen.getByRole('region', { name: 'Unsaved changes' });
    expect(bar).toHaveTextContent('1 unsaved change: Result size limit');
    await user.click(within(bar).getByRole('button', { name: 'Discard' }));
    expect(screen.queryByRole('region', { name: 'Unsaved changes' })).toBeNull();
    expect(screen.getByLabelText('Result size limit (KB)')).toHaveValue(String(settings.resultSizeLimitKb));
  });

  it('the theme is saved in the settings, applied at once, and the saved one is used on load', async () => {
    let patch: Record<string, unknown> | undefined;
    fakeApi({
      'GET /api/status': status(),
      'GET /api/settings': { settings: { ...settings, theme: 'dark' } },
      'GET /api/meta-texts': { texts: [], anyEdited: false },
      'PATCH /api/settings': (call) => {
        patch = call.body as Record<string, unknown>;
        return { body: { settings: { ...settings, theme: 'light' }, restartRequired: false, notes: [] } };
      },
    });
    const user = userEvent.setup();
    renderApp('/settings');
    const theme = await screen.findByRole('group', { name: 'Theme' });
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
    expect(within(theme).getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(theme).getByRole('button', { name: 'Light' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    await waitFor(() => expect(patch).toEqual({ theme: 'light' }));
    expect(screen.queryByRole('region', { name: 'Unsaved changes' })).toBeNull();
    act(() => setTheme('system'));
  });

  it('a gateway-side refusal is shown with its problems', async () => {
    fakeApi({
      'GET /api/status': status(),
      'GET /api/settings': { settings },
      'GET /api/meta-texts': { texts: [], anyEdited: false },
      'PATCH /api/settings': () => ({
        status: 409,
        body: {
          error: {
            code: 'config_invalid',
            message: 'config.json has problems; fix the file first.',
            problems: ['servers[0].name: bad'],
          },
        },
      }),
    });
    const user = userEvent.setup();
    renderApp('/settings');
    const limit = await screen.findByLabelText('Result size limit (KB)');
    await user.type(limit, '0');
    await user.click(await screen.findByRole('button', { name: 'Save settings' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not save the settings');
    expect(alert).toHaveTextContent('servers[0].name: bad');
  });

  it('error', async () => {
    fakeApi({ 'GET /api/status': status(), 'GET /api/settings': failing('nope') });
    renderApp('/settings');
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot load the settings');
  });
});

describe('loading states', () => {
  // For each page with data: its data request never answers, so the loading state stays.
  it.each([
    ['/servers', '/api/servers', 'Loading servers', undefined],
    ['/tools', '/api/tools', 'Loading tools', 'Catalog'],
    ['/secrets', '/api/secrets', 'Loading secrets', undefined],
    ['/connect', '/api/connect', 'Loading snippets', undefined],
    ['/settings', '/api/settings', 'Loading settings', undefined],
    ['/servers/files', '/api/servers/files', 'Loading files', undefined],
    ['/servers/files/edit', '/api/servers/files', 'Loading the server', undefined],
  ])('%s shows its loading state while %s is pending', async (path, dataPath, label, tab) => {
    const { fetchMock } = fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server()] },
      'GET /api/secrets': { secrets: [], missing: [] },
    });
    const real = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input, init) =>
      new URL(String(input), 'http://127.0.0.1').pathname === dataPath ? never() : real(input, init),
    );
    const user = userEvent.setup();
    renderApp(path);
    if (tab) await user.click(await screen.findByRole('tab', { name: tab }));
    expect(await screen.findByRole('status', { name: label })).toBeInTheDocument();
  });
});

describe('the 2026-12-11 review', () => {
  const tools: ToolInfo[] = [
    {
      fullName: 'files__read_file',
      server: 'files',
      name: 'read_file',
      description: 'Reads a file.',
      inputSchema: {},
      readOnlyHint: true,
      destructiveHint: false,
      enabled: true,
      available: true,
    },
    {
      fullName: 'notes__create_page',
      server: 'notes',
      name: 'create_page',
      description: 'Creates a page.',
      inputSchema: {},
      readOnlyHint: false,
      destructiveHint: false,
      enabled: true,
      available: true,
    },
  ];

  it('Tools → Search lists every tool before a search, by server, and again once the box is cleared (TR-034)', async () => {
    const { calls } = fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server(), server({ name: 'notes' })] },
      'GET /api/tools': { tools },
      'GET /api/tools/search': { query: 'page', results: [] },
    });
    const user = userEvent.setup();
    renderApp('/tools');
    const all = await screen.findByRole('list', { name: 'All tools' });
    expect(within(all).getAllByRole('listitem')).toHaveLength(2);
    expect(calls.some((call) => call.path.startsWith('/api/tools/search'))).toBe(false);
    await selectOption(user, screen.getByLabelText('Server'), 'notes');
    expect(within(screen.getByRole('list', { name: 'All tools' })).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText(/1 tool on notes/)).toBeInTheDocument();
    const box = screen.getByLabelText('What do you want to do?');
    await user.type(box, 'page');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('No tools match "page".')).toBeInTheDocument();
    expect(calls.find((call) => call.path.startsWith('/api/tools/search'))!.path).toBe(
      '/api/tools/search?q=page&limit=5&server=notes',
    );
    await user.clear(box);
    expect(await screen.findByRole('list', { name: 'All tools' })).toBeInTheDocument();
  });

  it('the command palette finds actions and tools, not only pages and servers (TR-033)', async () => {
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': {
        servers: [server(), server({ name: 'notes', status: { state: 'needs_auth', since: 'x' } })],
      },
      'GET /api/tools': { tools },
    });
    const user = userEvent.setup();
    renderApp('/servers');
    await screen.findAllByText('files');
    await user.keyboard('{Control>}k{/Control}');
    const box = await screen.findByRole('combobox', { name: 'Page, server, tool or action' });
    const results = () => screen.getByRole('listbox', { name: 'Results' });
    expect(within(results()).getByText('Add a server')).toBeInTheDocument();
    expect(within(results()).getByText('Sign in to notes')).toBeInTheDocument();
    // Tools only once something is typed, found by name or description.
    expect(within(results()).queryByText('files__read_file')).toBeNull();
    await user.type(box, 'creates');
    expect(within(results()).getByText('notes__create_page')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(currentLocation()).toBe('/tools?tab=try&tool=notes__create_page'));
  });

  it('Clients show a config path on one line, Windows-style, the full path in its tooltip (TR-030)', () => {
    expect(shortPath('C:\\Users\\someone\\AppData\\Roaming\\Claude\\claude_desktop_config.json')).toBe(
      '%APPDATA%\\Claude\\claude_desktop_config.json',
    );
    expect(shortPath('C:\\Users\\someone\\.cursor\\mcp.json')).toBe('%USERPROFILE%\\.cursor\\mcp.json');
    expect(shortPath('D:\\work\\mcp.json')).toBe('D:\\work\\mcp.json');
    expect(shortPath('C:\\Users\\someone\\AppData\\Local\\Temp\\a\\b\\Claude\\config.json')).toBe(
      '%LOCALAPPDATA%\\…\\Claude\\config.json',
    );
  });
});

describe('relative times (TR-010)', () => {
  it('a moment either way reads "just now", never "in 0s"', () => {
    const now = Date.parse('2026-12-11T10:00:00.000Z');
    expect(formatRelative('2026-12-11T10:00:00.400Z', now)).toBe('just now');
    expect(formatRelative('2026-12-11T09:59:58.000Z', now)).toBe('just now');
    expect(formatRelative('2026-12-11T09:59:00.000Z', now)).toBe('1m 0s ago');
    expect(formatRelative('2026-12-11T10:01:00.000Z', now)).toBe('in 1m 0s');
  });
});

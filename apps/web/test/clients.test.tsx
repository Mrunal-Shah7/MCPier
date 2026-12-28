// Sprint 10, Phase 3: the Clients page (decision 19). Cards in each state (set up, outdated with its
// reason, missing, not found, unreadable), the Apply dialog with profiles and the preview, the
// toast with Undo, the restart note, the history with Undo and its second confirmation, Restore
// with its destructive confirmation, Manual setup, the Connect redirect, and the Import page with
// keep/remove per server, Keep all and Remove all, and the duplicate note.
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  connectSnippets,
  DUPLICATE_NOTE,
  type ClientPlanPreview,
  type ClientStatus,
  type ClientsResponse,
} from '@mcpier/shared';
import { currentLocation, fakeApi, renderApp, status, type FakeCall } from './helpers';

const base = (
  client: ClientStatus['client'],
  label: string,
  overrides: Partial<ClientStatus> = {},
): ClientStatus => ({
  client,
  label,
  found: true,
  file: `C:\\Users\\me\\${client}.json`,
  otherFiles: [],
  fileExists: true,
  format: 'json',
  state: 'ok',
  entries: [{ name: 'mcpier', profile: 'default', state: 'missing', reasons: [], otherName: false }],
  servers: [],
  restart: `Restart ${label}.`,
  ...overrides,
});

const CLIENTS: ClientsResponse = {
  profiles: ['work'],
  clients: [
    base('claude-desktop', 'Claude Desktop', {
      entries: [{ name: 'mcpier', profile: 'default', state: 'set_up', reasons: [], otherName: false }],
      servers: ['github'],
      lastChange: { id: 'c1', at: new Date().toISOString(), kind: 'apply' },
    }),
    base('cursor', 'Grok Build (formerly Cursor)', {
      entries: [
        {
          name: 'mcpier',
          profile: 'default',
          state: 'outdated',
          reasons: ['uses port 1234; MCPier uses 47800'],
          otherName: false,
        },
        {
          name: 'mcpier-gone',
          profile: 'gone',
          state: 'outdated',
          reasons: ['the profile "gone" no longer exists'],
          otherName: false,
        },
      ],
    }),
    base('vscode', 'VS Code', { format: 'jsonc' }),
    base('codex', 'Codex', { found: false, fileExists: false, state: 'not_found', entries: [] }),
    base('claude-code', 'Claude Code', {
      state: 'unreadable',
      parseError: { line: 3, column: 7 },
      entries: [],
    }),
  ],
};

const preview = (overrides: Partial<ClientPlanPreview> = {}): ClientPlanPreview => ({
  planId: 'p1',
  kind: 'apply',
  client: 'vscode',
  label: 'VS Code',
  file: 'C:\\Users\\me\\vscode.json',
  createsFile: false,
  added: ['mcpier'],
  changed: [],
  removed: [],
  ours: { mcpier: { type: 'http', url: 'http://127.0.0.1:47800/mcp' } },
  replaced: [],
  needsAcknowledge: false,
  nothingToDo: false,
  restart: 'VS Code picks this up by itself.',
  notes: [],
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
  ...overrides,
});

const change = {
  id: 'c2',
  at: new Date().toISOString(),
  client: 'vscode',
  file: 'x',
  kind: 'apply',
  added: ['mcpier'],
  changed: [],
  removed: [],
  backup: 'b.json',
};

function routes(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/status': status(),
    'GET /api/clients': CLIENTS,
    'GET /api/clients/history': { changes: [{ ...change, id: 'c1', client: 'claude-desktop' }] },
    'GET /api/clients/claude-desktop/backups': {
      client: 'claude-desktop',
      backups: [{ name: '2026-10-28T10-00-00-000Z.json', at: new Date().toISOString(), size: 120 }],
    },
    'GET /api/profiles': {
      profiles: [
        { name: 'default', builtIn: true, servers: [], enabledTools: 0, endpoint: 'x' },
        { name: 'work', servers: [], enabledTools: 0, endpoint: 'y' },
      ],
    },
    'GET /api/connect': {
      url: 'http://127.0.0.1:47800/mcp',
      port: 47800,
      placeholder: false,
      clients: connectSnippets({ nodePath: 'C:\\node.exe', cliEntry: 'C:\\m.js', port: 47800 }),
    },
    ...extra,
  } as Record<string, object>;
}
const backupsFor = (client: string) => ({ [`GET /api/clients/${client}/backups`]: { client, backups: [] } });
const allBackups = {
  ...backupsFor('cursor'),
  ...backupsFor('vscode'),
  ...backupsFor('codex'),
  ...backupsFor('claude-code'),
};

describe('the Clients page', () => {
  it('shows each card in its state, with the reasons and the parse position only', async () => {
    fakeApi(routes(allBackups));
    renderApp('/clients');
    const cursor = await screen.findByRole('region', { name: 'Grok Build (formerly Cursor)' });
    expect(within(cursor).getAllByText('Outdated')).toHaveLength(2);
    expect(within(cursor).getByText('uses port 1234; MCPier uses 47800')).toBeInTheDocument();
    expect(within(cursor).getByText('the profile "gone" no longer exists')).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Claude Desktop' })).getByText('Set up'),
    ).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'VS Code' })).getByText('Missing')).toBeInTheDocument();
    const codex = screen.getByRole('region', { name: 'Codex' });
    expect(within(codex).getByText('Not found')).toBeInTheDocument();
    // An app that isn't there gets Manual setup, not an Apply that can't work.
    expect(within(codex).queryByRole('button', { name: 'Apply…' })).toBeNull();
    expect(within(codex).getByRole('button', { name: 'Manual setup' })).toBeInTheDocument();
    const code = screen.getByRole('region', { name: 'Claude Code' });
    expect(within(code).getByText(/line 3, column 7/)).toBeInTheDocument();
    expect(within(code).getByRole('button', { name: 'Apply…' })).toBeDisabled();
    // The restart note from the latest change, until dismissed.
    const desktop = screen.getByRole('region', { name: 'Claude Desktop' });
    expect(within(desktop).getByRole('note')).toHaveTextContent('Restart Claude Desktop.');
    await userEvent.setup().click(within(desktop).getByRole('button', { name: 'Dismiss' }));
    expect(within(desktop).queryByRole('note')).toBeNull();
  });

  it("Apply: profiles, the preview with MCPier's entry in full, then the toast with Undo", async () => {
    const calls: FakeCall[] = [];
    fakeApi(
      routes({
        ...allBackups,
        'POST /api/clients/vscode/apply/plan': (call: FakeCall) => {
          calls.push(call);
          const profiles = (call.body as { profiles: string[] }).profiles;
          return {
            body: preview({ added: profiles.map((p) => (p === 'default' ? 'mcpier' : `mcpier-${p}`)) }),
          };
        },
        'POST /api/clients/plans/p1/confirm': { change, restart: 'VS Code picks this up by itself.' },
        'POST /api/clients/changes/c2/undo/plan': preview({
          planId: 'p2',
          kind: 'undo',
          added: [],
          removed: ['mcpier'],
          ours: {},
        }),
      }),
    );
    const user = userEvent.setup();
    renderApp('/clients');
    await user.click(
      within(await screen.findByRole('region', { name: 'VS Code' })).getByRole('button', { name: 'Apply…' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Apply to VS Code' });
    expect(await within(dialog).findByText(/"url": "http:\/\/127\.0\.0\.1:47800\/mcp"/)).toBeInTheDocument();
    await user.click(within(dialog).getByLabelText('work'));
    await waitFor(() => expect(calls.at(-1)?.body).toEqual({ profiles: ['default', 'work'], entries: [] }));
    expect(await within(dialog).findByText('mcpier-work')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('Apply: VS Code changed')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    const undo = await screen.findByRole('dialog', { name: 'Undo in VS Code' });
    expect(within(undo).getByText('Removed')).toBeInTheDocument();
  });

  it('Undo from the history needs the second confirmation when an entry changed since', async () => {
    const { calls } = fakeApi(
      routes({
        ...allBackups,
        'POST /api/clients/changes/c1/undo/plan': preview({
          planId: 'p3',
          kind: 'undo',
          client: 'claude-desktop',
          label: 'Claude Desktop',
          added: [],
          removed: ['mcpier'],
          replaced: ['mcpier'],
          needsAcknowledge: true,
        }),
        'POST /api/clients/plans/p3/confirm': {
          change: { ...change, id: 'c3', kind: 'undo' },
          restart: 'Restart.',
        },
      }),
    );
    const user = userEvent.setup();
    renderApp('/clients?tab=history');
    await user.click(await screen.findByRole('button', { name: 'Undo change c1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Undo in Claude Desktop' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Changed since; will be replaced: mcpier');
    const confirm = within(dialog).getByRole('button', { name: 'Undo' });
    expect(confirm).toBeDisabled();
    await user.click(within(dialog).getByRole('checkbox', { name: 'Replace the entries changed since' }));
    await user.click(confirm);
    await waitFor(() =>
      expect(calls.some((call) => call.path === '/api/clients/plans/p3/confirm')).toBe(true),
    );
    expect(calls.find((call) => call.path === '/api/clients/plans/p3/confirm')?.body).toEqual({
      acknowledge: true,
    });
  });

  it('Restore has a destructive confirmation', async () => {
    fakeApi(
      routes({
        ...allBackups,
        'POST /api/clients/claude-desktop/backups/2026-10-28T10-00-00-000Z.json/restore/plan': preview({
          planId: 'p4',
          kind: 'restore',
          client: 'claude-desktop',
          label: 'Claude Desktop',
          added: [],
          changed: ['github'],
          needsAcknowledge: true,
          ours: {},
        }),
      }),
    );
    const user = userEvent.setup();
    renderApp('/clients?tab=history');
    await user.click(await screen.findByRole('button', { name: 'Restore…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Restore Claude Desktop' });
    const restore = within(dialog).getByRole('button', { name: 'Restore' });
    expect(restore).toBeDisabled();
    expect(restore.className).toMatch(/destructive/);
    await user.click(within(dialog).getByRole('checkbox', { name: 'Replace the whole file' }));
    expect(restore).toBeEnabled();
  });

  it('Manual setup shows the snippets, and /connect redirects here', async () => {
    fakeApi(routes(allBackups));
    const user = userEvent.setup();
    renderApp('/connect?profile=work');
    await waitFor(() => expect(currentLocation()).toBe('/clients?profile=work&tab=manual'));
    expect(await screen.findByRole('tab', { name: 'Manual setup' })).toHaveAttribute('aria-selected', 'true');
    // A card's Manual setup button opens the Manual setup tab with that app chosen.
    await user.click(screen.getByRole('tab', { name: 'Applications' }));
    const codex = await screen.findByRole('region', { name: 'Codex' });
    await user.click(within(codex).getByRole('button', { name: 'Manual setup' }));
    expect(currentLocation()).toBe('/clients?profile=work&tab=manual');
    expect(screen.getByRole('heading', { name: 'Manual setup' })).toBeInTheDocument();
    expect(await screen.findByRole('tab', { name: 'Codex' })).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('tab', { name: 'Grok Build (formerly Cursor)' }));
    expect(
      within(screen.getByRole('group', { name: 'Grok Build (formerly Cursor) snippet' })).getByText(
        /"url": "http:\/\/127\.0\.0\.1:47800\/mcp"/,
      ),
    ).toBeInTheDocument();
  });
});

describe('the Import page', () => {
  const servers = (remove: string[], selected: string[]) => [
    {
      key: 'github',
      name: 'github-2',
      transport: 'stdio',
      selected: selected.includes('github'),
      action: remove.includes('github') ? 'remove' : 'keep',
      secrets: true,
      oauth: false,
      ignored: [],
      notes: [],
      profiles: [],
      workingFolder: false,
    },
    {
      key: 'linear',
      name: 'linear',
      transport: 'http',
      selected: selected.includes('linear'),
      action: remove.includes('linear') ? 'remove' : 'keep',
      secrets: false,
      oauth: true,
      ignored: ['oauth.redirectUri'],
      notes: [],
      profiles: [],
      workingFolder: false,
    },
  ];
  it('keep by default with the duplicate note; Remove all and Keep all set every row', async () => {
    const withServers: ClientsResponse = {
      ...CLIENTS,
      clients: CLIENTS.clients.map((client) =>
        client.client === 'cursor' ? { ...client, servers: ['github', 'linear'] } : client,
      ),
    };
    const bodies: unknown[] = [];
    fakeApi(
      routes({
        'GET /api/clients': withServers,
        'POST /api/clients/cursor/import/plan': (call: FakeCall) => {
          bodies.push(call.body);
          const { remove = [], servers: selected = [] } = call.body as {
            remove?: string[];
            servers?: string[];
          };
          const kept = selected.some((key) => !remove.includes(key));
          return {
            body: preview({
              kind: 'import',
              client: 'cursor',
              label: 'Grok Build (formerly Cursor)',
              removed: remove,
              servers: servers(remove, selected) as never,
              notes: kept ? [DUPLICATE_NOTE] : [],
            }),
          };
        },
      }),
    );
    const user = userEvent.setup();
    renderApp('/clients/cursor/import');
    expect(await screen.findByText(DUPLICATE_NOTE)).toBeInTheDocument();
    expect(screen.getByText('github')).toBeInTheDocument();
    expect(screen.getByText('→ github-2')).toBeInTheDocument();
    expect(screen.getByText('Secrets go to Credential Manager')).toBeInTheDocument();
    expect(screen.getByText('OAuth')).toBeInTheDocument();
    expect(screen.getByText('Ignored: oauth.redirectUri')).toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'In Grok Build (formerly Cursor): github' })).getByRole(
        'button',
        { name: 'Keep' },
      ),
    ).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Remove all' }));
    await waitFor(() => expect(bodies.at(-1)).toMatchObject({ remove: ['github', 'linear'] }));
    await waitFor(() => expect(screen.queryByText(DUPLICATE_NOTE)).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Keep all' }));
    await waitFor(() => expect(bodies.at(-1)).toMatchObject({ remove: [] }));
    await user.click(
      within(screen.getByRole('group', { name: 'In Grok Build (formerly Cursor): linear' })).getByRole(
        'button',
        {
          name: 'Remove',
        },
      ),
    );
    await waitFor(() =>
      expect(bodies.at(-1)).toMatchObject({ remove: ['linear'], servers: ['github', 'linear'] }),
    );
    await act(async () => {});
  });

  it('50: the list stays while the next preview is prepared', async () => {
    const withServers: ClientsResponse = {
      ...CLIENTS,
      clients: CLIENTS.clients.map((client) =>
        client.client === 'cursor' ? { ...client, servers: ['github', 'linear'] } : client,
      ),
    };
    let release: (() => void) | undefined;
    let plans = 0;
    const { fetchMock } = fakeApi(
      routes({
        'GET /api/clients': withServers,
        'POST /api/clients/cursor/import/plan': (call: FakeCall) => {
          const { remove = [], servers: selected = [] } = call.body as {
            remove?: string[];
            servers?: string[];
          };
          return {
            body: preview({
              kind: 'import',
              client: 'cursor',
              label: 'Grok Build (formerly Cursor)',
              servers: servers(remove, selected) as never,
            }),
          };
        },
      }),
    );
    const real = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).endsWith('/import/plan') && ++plans > 1)
        await new Promise<void>((resolve) => (release = resolve));
      return real(input, init);
    });
    const user = userEvent.setup();
    renderApp('/clients/cursor/import');
    const box = await screen.findByRole('checkbox', { name: 'Import github' });
    await user.click(box);
    await waitFor(() => expect(release).toBeDefined());
    // The same row, still there and still focused, while the gateway prepares the preview.
    expect(screen.getByRole('checkbox', { name: 'Import github' })).toBe(box);
    expect(box).toHaveFocus();
    expect(box).not.toBeChecked();
    await act(async () => release!());
    expect(screen.getByRole('checkbox', { name: 'Import github' })).toBe(box);
  });
});

describe('Clients on Linux', () => {
  it('Claude Desktop is not available and has no buttons; paths start at the home folder', async () => {
    fakeApi({
      'GET /api/status': status({ system: 'linux' }),
      'GET /api/clients': {
        profiles: [],
        clients: [
          base('claude-desktop', 'Claude Desktop', {
            found: false,
            file: '',
            state: 'not_found',
            entries: [],
            restart: '',
            unavailable: 'Claude Desktop is not available on Linux.',
          }),
          base('cursor', 'Grok Build (formerly Cursor)', { file: '/home/ann/.cursor/mcp.json' }),
        ],
      },
      'GET /api/clients/history': { changes: [] },
    });
    renderApp('/clients');
    const card = await screen.findByRole('region', { name: 'Claude Desktop' });
    expect(within(card).getByText('Claude Desktop is not available on Linux.')).toBeInTheDocument();
    expect(within(card).queryByRole('button')).not.toBeInTheDocument();
    expect(await screen.findByText('~/.cursor/mcp.json')).toBeInTheDocument();
  });
});

describe('OpenCode on the Clients page (change 030)', () => {
  const open = async (overrides: Partial<ClientStatus>) => {
    fakeApi(
      routes({
        'GET /api/clients': {
          ...CLIENTS,
          clients: [base('opencode', 'OpenCode', { format: 'jsonc', ...overrides })],
        },
      }),
    );
    renderApp('/clients');
    return screen.findByRole('region', { name: 'OpenCode' });
  };

  it('names the file that is left alone when both exist', async () => {
    const card = await open({ otherFiles: ['C:\\Users\\me\\.config\\opencode\\opencode.json'] });
    expect(card).toHaveTextContent(
      'OpenCode also has %USERPROFILE%\\.config\\opencode\\opencode.json; MCPier leaves it alone.',
    );
    expect(within(card).getByRole('button', { name: 'Apply…' })).toBeEnabled();
  });

  it("says that version 2's layout is not supported, and offers no Apply", async () => {
    const card = await open({ entries: [], blocked: "OpenCode 2's layout is not supported yet." });
    expect(card).toHaveTextContent("OpenCode 2's layout is not supported yet.");
    expect(within(card).getByRole('button', { name: 'Apply…' })).toBeDisabled();
  });
});

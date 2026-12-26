// Change 013: the header's bell and notifications drawer, and Refresh.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { defaultConfig, type ApprovalListResponse, type PendingApproval } from '@mcpier/shared';
import { fakeApi, renderApp, server, status, type FakeCall } from './helpers';

const pending: PendingApproval = {
  id: 'a1',
  tool: 'github__delete_repo',
  server: 'github',
  client: { name: 'Claude Code' },
  arguments: '{}',
  destructive: false,
  requestedAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
};

const since = '2026-10-16T08:00:00.000Z';

function routes(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/status': status({
      servers: { configured: 3, enabled: 3, byStatus: { ready: 1, needs_auth: 1, crashed: 1 } },
    }),
    'GET /api/servers': {
      servers: [
        server(),
        server({ name: 'notion', transport: 'http', status: { state: 'needs_auth', since } }),
        server({
          name: 'notes',
          status: { state: 'crashed', since, detailMessage: 'exited with code 1: cannot find module' },
        }),
      ],
    },
    'GET /api/profiles': { profiles: [] },
    'GET /api/settings': { settings: defaultConfig().settings },
    'GET /api/approvals': { pending: [], always: [] },
    ...extra,
  } as Record<string, object>;
}

describe('tool changes in the drawer (change 029)', () => {
  const counts = { changed: 3, added: 1, removed: 0, warned: 1 };
  it('one line for each server, with a link to its Changes tab; a silenced server has none (AC-8, AC-12)', async () => {
    let servers = [
      server({ name: 'github', changes: counts }),
      server({ name: 'quiet', changes: { ...counts, silenced: true } }),
      server({ name: 'same' }),
    ];
    fakeApi(
      routes({
        'GET /api/status': status(),
        'GET /api/servers': () => ({ body: { servers } }),
      }),
    );
    const user = userEvent.setup();
    const { events } = renderApp('/servers');
    await user.click(await screen.findByRole('button', { name: 'Notifications, 1 waiting' }));
    const section = within(screen.getByRole('dialog', { name: 'Notifications' })).getByRole('region', {
      name: 'Tool changes',
    });
    expect(section).toHaveTextContent('github changed 3 tools and added 1, 1 with a warning');
    expect(section).not.toHaveTextContent('quiet');
    expect(within(section).getAllByRole('link')).toHaveLength(1);
    expect(within(section).getByRole('link', { name: 'See changes of github' })).toHaveAttribute(
      'href',
      '/servers/github?tab=changes',
    );

    // The firewall was turned off elsewhere: the warning goes without a reload.
    servers = [server({ name: 'github', changes: { ...counts, warned: 0 } })];
    events.emit({ type: 'settings_changed', data: {} });
    await waitFor(() => expect(section).toHaveTextContent('github changed 3 tools and added 1'));
    await waitFor(() => expect(section).not.toHaveTextContent('with a warning'));

    // Marked as seen: the notice is gone.
    servers = [server({ name: 'github' })];
    events.emit({ type: 'server_edited', data: { name: 'github' } });
    expect(await screen.findByText('Nothing needs your attention.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Tool changes' })).toBeNull();
  });
});

describe('the notifications drawer', () => {
  it('counts what waits and lists each in its section; an approval answered there goes everywhere', async () => {
    let list: ApprovalListResponse = { pending: [pending], always: [] };
    const { calls } = fakeApi(
      routes({
        'GET /api/approvals': () => ({ body: list }),
        'POST /api/approvals/a1': (call: FakeCall) => {
          list = { pending: [], always: [] };
          return { body: { id: 'a1', ...(call.body as object) } };
        },
      }),
    );
    const user = userEvent.setup();
    renderApp('/servers');
    const bell = await screen.findByRole('button', { name: 'Notifications, 3 waiting' });
    await user.click(bell);
    const drawer = screen.getByRole('dialog', { name: 'Notifications' });
    const signIn = within(drawer).getByRole('region', { name: 'Need sign-in' });
    expect(signIn).toHaveTextContent('notion');
    expect(within(signIn).getByRole('link', { name: 'Open server' })).toHaveAttribute(
      'href',
      '/servers/notion',
    );
    expect(within(drawer).getByRole('region', { name: 'Not running' })).toHaveTextContent(
      'exited with code 1: cannot find module',
    );
    expect(within(drawer).getByRole('region', { name: 'Gateway' })).toHaveTextContent('1 of 3 servers ready');
    const approvals = within(drawer).getByRole('region', { name: 'Approvals' });
    await user.click(within(approvals).getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ decision: 'approve' }),
    );
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Approvals' })).toBeNull());
    expect(screen.queryByRole('region', { name: 'Approve github / delete_repo' })).toBeNull();
    await user.keyboard('{Escape}');
    expect(await screen.findByRole('button', { name: 'Notifications, 2 waiting' })).toBeInTheDocument();
  });

  it('says nothing needs attention, with no dot, and Escape returns focus to the bell', async () => {
    fakeApi(
      routes({
        'GET /api/status': status(),
        'GET /api/servers': { servers: [server()] },
      }),
    );
    const user = userEvent.setup();
    renderApp('/servers');
    const bell = await screen.findByRole('button', { name: 'Notifications' });
    expect(screen.queryByTestId('notifications-dot')).toBeNull();
    await user.click(bell);
    const drawer = screen.getByRole('dialog', { name: 'Notifications' });
    expect(drawer).toHaveTextContent('Nothing needs your attention.');
    expect(within(drawer).getByRole('region', { name: 'Gateway' })).toHaveTextContent('1 of 1 servers ready');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Notifications' })).toBeNull());
    expect(bell).toHaveFocus();
  });

  it('carries config problems, and the header has no pills', async () => {
    fakeApi(
      routes({
        'GET /api/status': status({
          configWarnings: { file: 'config.json', problems: ['profiles[0]: unknown server "x"'], since },
        }),
        'GET /api/servers': { servers: [server()] },
      }),
    );
    const user = userEvent.setup();
    renderApp('/servers');
    await user.click(await screen.findByRole('button', { name: 'Notifications, 1 waiting' }));
    const config = within(screen.getByRole('dialog')).getByRole('region', { name: 'Configuration' });
    expect(config).toHaveTextContent('profiles[0]: unknown server "x"');
    expect(within(config).getByRole('link', { name: 'Open settings' })).toHaveAttribute('href', '/settings');
    const header = document.querySelector('header')!;
    expect(header).not.toHaveTextContent(/ready/);
    expect(header).not.toHaveTextContent(/attention/);
    expect(within(header).queryByRole('group', { name: 'Gateway health' })).toBeNull();
  });
});

describe('Refresh', () => {
  it('refetches the data on the page and says so', async () => {
    const { calls } = fakeApi(
      routes({
        'GET /api/tools': { tools: [] },
        'GET /api/update': {
          enabled: false,
          current: '1.0.0',
          mode: 'global',
          available: false,
          notice: false,
        },
      }),
    );
    const user = userEvent.setup();
    renderApp('/profiles');
    await screen.findByRole('heading', { name: 'Profiles' });
    const before = calls.filter((call) => call.path === '/api/servers').length;
    await user.click(screen.getByRole('button', { name: 'Refresh data' }));
    expect(await screen.findByText(/refreshed/)).toHaveTextContent('Data refreshed');
    expect(calls.filter((call) => call.path === '/api/servers').length).toBeGreaterThan(before);
  });

  it('says when some data could not be refreshed', async () => {
    // The Servers page also asks for usage, which this fake API does not answer.
    fakeApi(routes());
    const user = userEvent.setup();
    renderApp('/servers');
    await screen.findAllByRole('link', { name: 'notion' });
    await user.click(screen.getByRole('button', { name: 'Refresh data' }));
    expect(await screen.findByText('Some data could not be refreshed')).toBeInTheDocument();
  });
});

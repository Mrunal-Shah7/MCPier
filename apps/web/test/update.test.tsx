// Sprint 8, Phase 5: the update notice in the dashboard: the notifications drawer's Update section
// and its dismissal per version, Settings → About (install mode, last check, Check now, the setting), live updates.
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { defaultConfig, type UpdateStatus } from '@mcpier/shared';
import { fakeApi, renderApp, server, status, type FakeCall } from './helpers';

const update = (overrides: Partial<UpdateStatus> = {}): UpdateStatus => ({
  enabled: true,
  current: '1.2.0',
  mode: 'global',
  latest: '1.3.0',
  checkedAt: '2026-10-24T10:00:00.000Z',
  available: true,
  notice: true,
  command: 'npm install -g mcpier-gateway@latest',
  ...overrides,
});

function routes(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/status': status({
      install: { mode: 'global', root: 'C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\mcpier-gateway' },
    }),
    'GET /api/servers': { servers: [server()] },
    'GET /api/profiles': { profiles: [] },
    'GET /api/settings': { settings: defaultConfig().settings },
    'GET /api/autostart': {
      status: { enabled: false, taskName: 'MCPier' },
      commands: { enable: 'x', disable: 'y' },
    },
    'GET /api/update': update(),
    ...extra,
  } as Record<string, object>;
}

describe('the update in the notifications drawer', () => {
  it('shows a newer version with its command, and dismissal is sent per version', async () => {
    const { calls } = fakeApi(
      routes({
        'POST /api/update/dismiss': (call: FakeCall) => ({
          body: update({ notice: false, dismissed: (call.body as { version: string }).version }),
        }),
      }),
    );
    const user = userEvent.setup();
    renderApp('/servers');
    await user.click(await screen.findByRole('button', { name: 'Notifications, 1 waiting' }));
    const section = within(screen.getByRole('dialog')).getByRole('region', { name: 'Update' });
    expect(section).toHaveTextContent('MCPier 1.3.0 is available');
    expect(section).toHaveTextContent('npm install -g mcpier-gateway@latest');
    await user.click(within(section).getByRole('button', { name: 'Dismiss the notice for 1.3.0' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Update' })).toBeNull());
    expect(calls.find((call) => call.path === '/api/update/dismiss')!.body).toEqual({ version: '1.3.0' });
    expect(screen.getByRole('dialog')).toHaveTextContent('Nothing needs your attention.');
  });

  it('is not listed when there is nothing new, or when dismissed', async () => {
    fakeApi(routes({ 'GET /api/update': update({ available: false, notice: false }) }));
    const user = userEvent.setup();
    renderApp('/servers');
    await screen.findByRole('link', { name: 'files' });
    await user.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(within(screen.getByRole('dialog')).queryByRole('region', { name: 'Update' })).toBeNull();
  });

  it('follows the update_status event', async () => {
    fakeApi(routes({ 'GET /api/update': update({ available: false, notice: false, latest: '1.2.0' }) }));
    const { events } = renderApp('/servers');
    await screen.findByRole('link', { name: 'files' });
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    act(() => events.emit({ type: 'update_status', data: update({ latest: '1.4.0' }) }));
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications, 1 waiting' }));
    expect(within(screen.getByRole('dialog')).getByRole('region', { name: 'Update' })).toHaveTextContent(
      'MCPier 1.4.0 is available',
    );
  });
});

describe('Settings → About', () => {
  it('shows the install mode, the update and the last check; Check now asks the gateway', async () => {
    const { calls } = fakeApi(routes({ 'POST /api/update/check': update() }));
    const user = userEvent.setup();
    renderApp('/settings?tab=system');
    const about = await screen.findByRole('region', { name: 'About this gateway' });
    expect(within(about).getByText('installed globally with npm')).toBeInTheDocument();
    const updates = await within(about).findByRole('group', { name: 'Updates' });
    expect(within(updates).getByText('npm install -g mcpier-gateway@latest')).toBeInTheDocument();
    expect(within(updates).getByText('1.3.0')).toBeInTheDocument();
    expect(
      within(updates).getByText(new Date('2026-10-24T10:00:00.000Z').toLocaleString()),
    ).toBeInTheDocument();
    await user.click(within(updates).getByRole('button', { name: 'Check now' }));
    await waitFor(() => expect(calls.some((call) => call.path === '/api/update/check')).toBe(true));
  });

  it('the setting turns checks off', async () => {
    const { calls } = fakeApi(
      routes({
        'PATCH /api/settings': (call: FakeCall) => ({
          body: {
            settings: { ...defaultConfig().settings, ...(call.body as object) },
            restartRequired: false,
            notes: [],
          },
        }),
      }),
    );
    const user = userEvent.setup();
    renderApp('/settings?tab=system');
    const toggle = await screen.findByRole('switch', {
      name: 'Check for updates daily (MCPier and registry servers)',
    });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({ updateCheck: false }),
    );
  });

  it('off: Check now is disabled and the update says so', async () => {
    fakeApi(routes({ 'GET /api/update': update({ enabled: false, available: false, notice: false }) }));
    renderApp('/settings?tab=system');
    const group = await screen.findByRole('group', { name: 'Updates' });
    expect(await within(group).findByText('Off: MCPier makes no request.')).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: 'Check now' })).toBeDisabled();
  });
});

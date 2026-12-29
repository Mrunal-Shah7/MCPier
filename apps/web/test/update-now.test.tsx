// "Update now" (change 049): only where MCPier can do it; asks first; shows a failure; and the page of the
// new version says that it worked.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultConfig, type UpdateStatus } from '@mcpier/shared';
import { fakeApi, renderApp, status, type FakeCall } from './helpers';

const update = (extra: Partial<UpdateStatus> = {}): UpdateStatus => ({
  enabled: true,
  current: '2.6.0',
  latest: '2.7.0',
  mode: 'global',
  available: true,
  notice: true,
  checkedAt: '2026-12-29T08:00:00.000Z',
  command: 'npm install -g mcpier-gateway@latest',
  install: { possible: true },
  ...extra,
});
const routes = (state: () => UpdateStatus, extra: Record<string, object> = {}) => ({
  'GET /api/status': status(),
  'GET /api/servers': { servers: [] },
  'GET /api/settings': { settings: defaultConfig().settings },
  'GET /api/autostart': {
    status: { enabled: false, taskName: 'MCPier' },
    commands: { enable: '', disable: '' },
  },
  'GET /api/update': () => ({ body: state() }),
  ...extra,
});
afterEach(() => vi.unstubAllGlobals());

describe('Update now', () => {
  it('asks, installs the version named, and shows why it failed', async () => {
    let state = update();
    const posts: FakeCall[] = [];
    fakeApi(
      routes(() => state, {
        'GET /healthz': { service: 'mcpier', version: '2.6.0', status: 'ok' },
        'POST /api/update/install': (call: FakeCall) => {
          posts.push(call);
          state = update({ install: { possible: true, state: 'installing', version: '2.7.0' } });
          return { status: 202, body: state };
        },
      }),
    );
    const user = userEvent.setup();
    renderApp('/servers');
    await user.click(await screen.findByRole('button', { name: /^Notifications/ }));
    const section = await screen.findByRole('region', { name: 'Update' });
    // The button takes the command's place.
    expect(within(section).queryByText(/npm install/)).toBeNull();
    await user.click(within(section).getByRole('button', { name: 'Update now' }));
    const dialog = await screen.findByRole('dialog', { name: 'Update MCPier to 2.7.0?' });
    expect(within(dialog).getByText(/calls that are running are cut off/)).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Update now' }));
    expect(await within(dialog).findByText(/Installing 2\.7\.0…/)).toBeInTheDocument();
    expect(posts.map((call) => call.body)).toEqual([{ version: '2.7.0' }]);
    // Nothing to press while it works.
    expect(within(dialog).queryByRole('button')).toBeNull();
    state = update({
      last: { from: '2.6.0', to: '2.7.0', ok: false, error: 'no network', at: '2026-12-29T09:00:00.000Z' },
    });
    const failed = await screen.findByRole('dialog', { name: 'MCPier was not updated' }, { timeout: 5000 });
    expect(within(failed).getByRole('alert')).toHaveTextContent('no network');
    expect(within(failed).getByText(/Version 2\.6\.0 is running/)).toBeInTheDocument();
    await user.click(within(failed).getAllByRole('button', { name: 'Close' })[0]!);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'MCPier was not updated' })).toBeNull());
  });

  it('the dialog stays when the new version answers before the page is loaded again', async () => {
    let state = update({ install: { possible: true, state: 'restarting', version: '2.7.0' } });
    const { calls } = fakeApi(
      routes(() => state, { 'GET /healthz': { service: 'mcpier', version: '2.6.0', status: 'ok' } }),
    );
    const user = userEvent.setup();
    renderApp('/settings?tab=system');
    await user.click(await screen.findByRole('button', { name: 'Updating…' }));
    expect(await screen.findByText(/Restarting…/)).toBeInTheDocument();
    state = update({ current: '2.7.0', available: false, notice: false });
    const asked = calls.filter((call) => call.path.includes('/api/update')).length;
    await waitFor(
      () => expect(calls.filter((call) => call.path.includes('/api/update')).length).toBeGreaterThan(asked),
      { timeout: 5000 },
    );
    expect(screen.getByRole('dialog', { name: 'Updating MCPier to 2.7.0' })).toBeInTheDocument();
  });

  it('where MCPier cannot do it: the reason and the command, no button', async () => {
    fakeApi(
      routes(() =>
        update({
          mode: 'npx',
          install: { possible: false, reason: 'MCPier runs through npx.' },
          command: 'npx -y x',
        }),
      ),
    );
    renderApp('/settings?tab=system');
    const section = await screen.findByRole('group', { name: 'Updates' });
    expect(await within(section).findByText(/MCPier runs through npx\./)).toBeInTheDocument();
    expect(within(section).getByText('npx -y x')).toBeInTheDocument();
    expect(within(section).queryByRole('button', { name: 'Update now' })).toBeNull();
  });

  it('the first page after it says so once', async () => {
    const last = { from: '2.6.0', to: '2.7.0', ok: true, at: new Date().toISOString() };
    fakeApi(routes(() => update({ current: '2.7.0', available: false, notice: false, last })));
    renderApp('/servers');
    expect(await screen.findByText('MCPier updated to 2.7.0')).toBeInTheDocument();
  });
});

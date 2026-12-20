// Settings → Firewall: the mode, the trusted servers, and what is saved.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { defaultConfig } from '@mcpier/shared';
import { fakeApi, renderApp, server, status } from './helpers';

describe('Settings: Firewall', () => {
  it('defaults to Warn, offers trusted servers, and saves both', async () => {
    const { calls } = fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server({ name: 'files' }), server({ name: 'github' })] },
      'GET /api/settings': { settings: defaultConfig().settings },
      'GET /api/autostart': {
        status: { enabled: false, taskName: 'MCPier' },
        commands: { enable: 'e', disable: 'd' },
      },
      'GET /api/sessions': { sessions: [] },
      'PATCH /api/settings': (call: { body: unknown }) => ({
        body: {
          settings: { ...defaultConfig().settings, ...(call.body as object) },
          restartRequired: false,
          notes: [],
        },
      }),
    });
    renderApp('/settings?tab=security');
    const panel = await screen.findByRole('region', { name: 'Firewall' });
    expect(within(panel).getByRole('radio', { name: 'Warn' })).toBeChecked();
    await userEvent.click(await within(panel).findByRole('checkbox', { name: 'github' }));
    await userEvent.click(within(panel).getByRole('radio', { name: 'Block' }));
    expect(within(panel).getByText(/A flagged result is held back/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'PATCH')?.body).toMatchObject({
        firewall: { mode: 'block', trustedServers: ['github'] },
      }),
    );
  });

  it('hides the trusted servers when the firewall is off', async () => {
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server({ name: 'files' })] },
      'GET /api/settings': { settings: { ...defaultConfig().settings, firewall: { mode: 'off' } } },
      'GET /api/autostart': {
        status: { enabled: false, taskName: 'MCPier' },
        commands: { enable: 'e', disable: 'd' },
      },
      'GET /api/sessions': { sessions: [] },
    });
    renderApp('/settings?tab=security');
    const panel = await screen.findByRole('region', { name: 'Firewall' });
    expect(within(panel).getByRole('radio', { name: 'Off' })).toBeChecked();
    expect(within(panel).queryByRole('checkbox')).not.toBeInTheDocument();
  });
});

// Approvals in the dashboard: the prompts on every page, and Settings → Approvals.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { defaultConfig, type ApprovalListResponse, type PendingApproval } from '@mcpier/shared';
import { fakeApi, renderApp, server, status } from './helpers';

const pending: PendingApproval = {
  id: 'a1',
  tool: 'github__delete_repo',
  server: 'github',
  client: { name: 'Claude Code' },
  arguments: '{\n  "repo": "octo/demo"\n}',
  description: 'Delete a repository',
  destructive: true,
  requestedAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
};

const base = {
  'GET /api/status': status(),
  'GET /api/servers': { servers: [server()] },
};

describe('Approval prompts', () => {
  it('shows a waiting call on any page and sends the answer', async () => {
    let list: ApprovalListResponse = { pending: [pending], always: [] };
    const { calls } = fakeApi({
      ...base,
      'GET /api/approvals': () => ({ body: list }),
      'POST /api/approvals/a1': (call: { body: unknown }) => {
        list = { pending: [], always: [] };
        return { body: { id: 'a1', ...(call.body as object) } };
      },
    });
    renderApp('/servers');
    const card = await screen.findByRole('region', { name: 'Approve github / delete_repo' });
    expect(within(card).getByText(/Claude Code wants to run/)).toBeInTheDocument();
    expect(within(card).getByText('Destructive')).toBeInTheDocument();
    expect(within(card).getByLabelText('Arguments')).toHaveTextContent('"repo": "octo/demo"');
    await userEvent.click(within(card).getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ decision: 'approve' }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Approve github / delete_repo' })).not.toBeInTheDocument(),
    );
  });
});

describe('Approvals of a server with several accounts (TR-067)', () => {
  it('the card names the account, uncut', async () => {
    fakeApi({ ...base, 'GET /api/approvals': { pending: [{ ...pending, account: 'work' }], always: [] } });
    renderApp('/servers');
    const card = await screen.findByRole('region', { name: 'Approve github / delete_repo (account work)' });
    const line = within(card).getByText('github / delete_repo (account work)');
    expect(line).not.toHaveClass('truncate');
  });

  it('Settings lists the account, and revokes for it only', async () => {
    const since = new Date().toISOString();
    const always = [
      { tool: 'github__create_issue', account: 'work', profile: 'office', since },
      { tool: 'github__create_issue', account: 'default', since },
    ];
    const { calls } = fakeApi({
      ...base,
      'GET /api/settings': { settings: defaultConfig().settings },
      'GET /api/autostart': {
        status: { enabled: false, taskName: 'MCPier' },
        commands: { enable: 'e', disable: 'd' },
      },
      'GET /api/sessions': { sessions: [] },
      'GET /api/approvals': { pending: [], always },
      'DELETE /api/approvals/always': { pending: [], always: [always[1]] },
    });
    renderApp('/settings?tab=security');
    const panel = await screen.findByRole('region', { name: 'Approvals' });
    const rows = await within(panel).findAllByText(/create_issue/);
    expect(rows.map((row) => row.textContent)).toEqual([
      'github / create_issue (account work) · office',
      'github / create_issue (account default)',
    ]);
    await userEvent.click(
      within(panel).getByRole('button', {
        name: 'Stop always approving github__create_issue (account work)',
      }),
    );
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'DELETE')?.path).toBe(
        '/api/approvals/always?tool=github__create_issue&profile=office&account=work',
      ),
    );
  });
});

describe('Settings: Approvals', () => {
  it('saves the mode, keeps the tool lists, and revokes an always-approved tool', async () => {
    const settings = { ...defaultConfig().settings, approvals: { neverAsk: ['files__read_file'] } };
    const { calls } = fakeApi({
      ...base,
      'GET /api/settings': { settings },
      'GET /api/autostart': {
        status: { enabled: false, taskName: 'MCPier' },
        commands: { enable: 'e', disable: 'd' },
      },
      'GET /api/sessions': { sessions: [] },
      'GET /api/approvals': {
        pending: [],
        always: [{ tool: 'github__create_issue', since: new Date().toISOString() }],
      },
      'DELETE /api/approvals/always': { pending: [], always: [] },
      'PATCH /api/settings': (call: { body: unknown }) => ({
        body: { settings: { ...settings, ...(call.body as object) }, restartRequired: false, notes: [] },
      }),
    });
    renderApp('/settings?tab=security');
    const panel = await screen.findByRole('region', { name: 'Approvals' });
    expect(within(panel).getByRole('radio', { name: 'Off' })).toBeChecked();
    await userEvent.click(within(panel).getByRole('radio', { name: 'Destructive' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'PATCH')?.body).toMatchObject({
        approvals: { mode: 'destructive', neverAsk: ['files__read_file'] },
      }),
    );
    await userEvent.click(
      await within(panel).findByRole('button', { name: 'Stop always approving github__create_issue' }),
    );
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'DELETE')?.path).toBe(
        '/api/approvals/always?tool=github__create_issue',
      ),
    );
    expect(await within(panel).findByText(/None\./)).toBeInTheDocument();
  });
});

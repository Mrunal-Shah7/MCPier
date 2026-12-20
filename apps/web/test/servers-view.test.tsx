// Change 013: the Servers page as a table or a grid (stored by the gateway) and its search.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { defaultConfig, type ServersView } from '@mcpier/shared';
import { fakeApi, renderApp, server, status, type FakeCall } from './helpers';

const servers = [
  server({ name: 'files', description: 'Read and write local files' }),
  server({ name: 'docs-search', transport: 'http', description: 'Search the documentation' }),
  server({ name: 'notes', status: { state: 'stopped', since: '2026-10-16T08:00:00.000Z' } }),
];

function routes(view?: ServersView) {
  const settings = { ...defaultConfig().settings, ...(view ? { serversView: view } : {}) };
  return {
    'GET /api/status': status({ servers: { configured: 3, enabled: 3, byStatus: { ready: 2, stopped: 1 } } }),
    'GET /api/servers': { servers },
    'GET /api/profiles': { profiles: [] },
    'GET /api/settings': { settings },
    'PATCH /api/settings': (call: FakeCall) => ({
      body: { settings: { ...settings, ...(call.body as object) }, restartRequired: false },
    }),
  } as Record<string, object>;
}

describe('Servers: table or grid', () => {
  it('shows the table by default and a card per server in grid, saving the choice', async () => {
    const { calls } = fakeApi(routes());
    const user = userEvent.setup();
    renderApp('/servers');
    expect(await screen.findByRole('table')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Grid' }));
    expect(screen.queryByRole('table')).toBeNull();
    const card = screen.getByRole('article', { name: 'docs-search' });
    expect(card).toHaveTextContent('Search the documentation');
    expect(card).toHaveTextContent('http');
    expect(card).toHaveTextContent('14 of 14 tools enabled');
    expect(within(card).getByRole('link', { name: 'docs-search' })).toHaveAttribute(
      'href',
      '/servers/docs-search',
    );
    expect(screen.getByRole('article', { name: 'notes' })).toHaveTextContent('No description');
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({ serversView: 'grid' }),
    );
    await user.click(screen.getByRole('button', { name: 'List' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });

  it('opens in grid when the gateway has it saved', async () => {
    fakeApi(routes('grid'));
    renderApp('/servers');
    expect(await screen.findByRole('article', { name: 'files' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Grid' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('Servers: search', () => {
  it('narrows by name, description or transport and keeps the filter counts', async () => {
    fakeApi(routes());
    const user = userEvent.setup();
    renderApp('/servers');
    const filter = await screen.findByRole('group', { name: 'Filter servers' });
    const allButton = within(filter).getByRole('button', { name: /^All/ });
    expect(allButton).toHaveTextContent('3');
    const table = screen.getByRole('table');
    await user.type(screen.getByRole('searchbox', { name: 'Search servers' }), 'doc');
    expect(within(table).queryByText('files')).toBeNull();
    expect(within(table).getByRole('link', { name: 'docs-search' })).toBeInTheDocument();
    expect(allButton).toHaveTextContent('3');
    await user.clear(screen.getByRole('searchbox', { name: 'Search servers' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search servers' }), 'HTTP');
    expect(within(table).getAllByRole('row')).toHaveLength(2);
  });

  it('says when nothing matches, and Clear search shows them all', async () => {
    fakeApi(routes());
    const user = userEvent.setup();
    renderApp('/servers');
    await screen.findByRole('table');
    await user.type(screen.getByRole('searchbox', { name: 'Search servers' }), 'zzz');
    expect(screen.getByText('No servers match "zzz".')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(within(await screen.findByRole('table')).getByRole('link', { name: 'notes' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search servers' })).toHaveValue('');
  });
});

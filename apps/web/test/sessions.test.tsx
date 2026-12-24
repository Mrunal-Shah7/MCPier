// Sprint 9, Phase 2: Settings → Signed-in browsers (each browser, "This browser", Sign out per row
// and for all others, live updates), the header's Sign out, and the signed-out page after a revoke.
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultConfig, type BrowserSessionInfo } from '@mcpier/shared';
import { fakeApi, renderApp, status } from './helpers';

const session = (overrides: Partial<BrowserSessionInfo>): BrowserSessionInfo => ({
  id: 'aaaaaaaaaaaa',
  label: 'Edge on Windows',
  host: '127.0.0.1:47800',
  createdAt: '2026-10-20T08:00:00.000Z',
  lastUsedAt: '2026-10-28T08:00:00.000Z',
  expiresAt: '2026-11-27T08:00:00.000Z',
  current: false,
  ...overrides,
});

const mine = session({ id: '111111111111', current: true });
const other = session({ id: '222222222222', label: 'Firefox on Windows' });

function routes(list: () => BrowserSessionInfo[]) {
  return {
    'GET /api/status': status(),
    'GET /api/settings': { settings: defaultConfig().settings },
    'GET /api/autostart': {
      status: { enabled: false, taskName: 'MCPier' },
      commands: { enable: 'e', disable: 'd' },
    },
    'GET /api/sessions': () => ({ body: { sessions: list() } }),
    'DELETE /api/sessions/222222222222': { revoked: ['222222222222'] },
    'DELETE /api/sessions/111111111111': { revoked: ['111111111111'] },
    'POST /api/sessions/revoke-others': { revoked: ['222222222222'] },
    'POST /api/sessions/signout': { revoked: ['111111111111'] },
  } as Record<string, object>;
}

afterEach(() => vi.unstubAllGlobals());

describe('Settings: Signed-in browsers', () => {
  it('lists each browser with "This browser", and signs one out', async () => {
    const { calls } = fakeApi(routes(() => [mine, other]));
    renderApp('/settings?tab=security');
    const region = await screen.findByRole('region', { name: 'Signed-in browsers' });
    const rows = await within(region).findAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText('This browser')).toBeInTheDocument();
    expect(within(rows[1]!).queryByText('This browser')).toBeNull();
    expect(within(rows[1]!).getByText('Firefox on Windows')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('127.0.0.1:47800')).toBeInTheDocument();
    const signOut = within(rows[1]!).getByRole('button', { name: 'Sign out Firefox on Windows' });
    // The destructive style.
    expect(signOut.className.split(' ')).toContain('bg-tone-bad');
    await userEvent.click(signOut);
    await waitFor(() =>
      expect(
        calls.some((call) => call.method === 'DELETE' && call.path === '/api/sessions/222222222222'),
      ).toBe(true),
    );
  });

  it('"Sign out all other browsers" signs the others out', async () => {
    const { calls } = fakeApi(routes(() => [mine, other]));
    renderApp('/settings?tab=security');
    const region = await screen.findByRole('region', { name: 'Signed-in browsers' });
    await userEvent.click(await within(region).findByRole('button', { name: 'Sign out all other browsers' }));
    await waitFor(() => expect(calls.some((call) => call.path === '/api/sessions/revoke-others')).toBe(true));
    expect(await screen.findByText('Signed out 1 browser.')).toBeInTheDocument();
  });

  it('signing this browser out goes to the signed-out page', async () => {
    fakeApi(routes(() => [mine]));
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    renderApp('/settings?tab=security');
    const region = await screen.findByRole('region', { name: 'Signed-in browsers' });
    expect(within(region).queryByRole('button', { name: 'Sign out all other browsers' })).toBeNull();
    await userEvent.click(
      await within(region).findByRole('button', { name: 'Sign out Edge on Windows (this browser)' }),
    );
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
  });

  it('sessions_changed refetches the list', async () => {
    let list = [mine, other];
    fakeApi(routes(() => list));
    const { events } = renderApp('/settings?tab=security');
    const region = await screen.findByRole('region', { name: 'Signed-in browsers' });
    expect(await within(region).findAllByRole('listitem')).toHaveLength(2);
    list = [mine];
    events.emit({ type: 'sessions_changed', data: { ids: [mine.id], removed: [other.id] } });
    await waitFor(() => expect(within(region).getAllByRole('listitem')).toHaveLength(1));
  });
});

describe('signed out', () => {
  it('a revoked session (the stream answers 401) shows the signed-out page with the command', async () => {
    fakeApi(routes(() => [mine]));
    const { events } = renderApp('/servers');
    await screen.findByRole('link', { name: /Servers/ });
    events.unauthorized();
    expect(
      await screen.findByRole('heading', { name: 'Sign this browser in to MCPier' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Not signed in')).toBeInTheDocument();
    expect(screen.getByText('mcpier open')).toBeInTheDocument();
  });

  it("the header's Sign out uses the session sign-out route", async () => {
    const { calls } = fakeApi(routes(() => [mine]));
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    renderApp('/servers');
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
    expect(calls.some((call) => call.method === 'POST' && call.path === '/api/sessions/signout')).toBe(true);
  });
});

describe('Settings: Sign in another browser', () => {
  /** The routes, with POST /api/session/code answering c0de1, c0de2… */
  function linkRoutes() {
    let n = 0;
    return {
      ...routes(() => [mine]),
      'POST /api/session/code': () => {
        n += 1;
        return { body: { code: `c0de${n}`, path: `/auth/handoff?code=c0de${n}`, expiresInSeconds: 60 } };
      },
    };
  }

  function setUp() {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal('location', { ...window.location, origin: 'http://127.0.0.1:47800' });
    return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  }

  afterEach(() => vi.useRealTimers());

  const codeCalls = (calls: { method: string; path: string }[]) =>
    calls.filter((call) => call.method === 'POST' && call.path === '/api/session/code');

  it('Sign in another browser shows a one-time link with Copy and a countdown', async () => {
    const user = setUp();
    const { calls } = fakeApi(linkRoutes());
    renderApp('/settings?tab=security');
    const region = await screen.findByRole('region', { name: 'Signed-in browsers' });
    // Shown with only this browser signed in.
    await user.click(await within(region).findByRole('button', { name: 'Sign in another browser' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign in another browser' });
    const field = within(dialog).getByLabelText('Sign-in link');
    await waitFor(() => expect(field).toHaveValue('http://127.0.0.1:47800/auth/handoff?code=c0de1'));
    expect(within(dialog).getByText('Expires in 1:00')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'New link' })).toBeEnabled();
    await user.click(within(dialog).getByRole('button', { name: 'Copy the sign-in link' }));
    // user-event's own clipboard stub.
    expect(await navigator.clipboard.readText()).toBe('http://127.0.0.1:47800/auth/handoff?code=c0de1');
    expect(await within(dialog).findByText('Link copied')).toBeInTheDocument();
    expect(codeCalls(calls)).toHaveLength(1);
  });

  it('the link expires after 60 seconds and New link makes another', async () => {
    const user = setUp();
    const { calls } = fakeApi(linkRoutes());
    renderApp('/settings?tab=security');
    const region = await screen.findByRole('region', { name: 'Signed-in browsers' });
    await user.click(await within(region).findByRole('button', { name: 'Sign in another browser' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign in another browser' });
    const field = within(dialog).getByLabelText('Sign-in link');
    await waitFor(() => expect(field).toHaveValue('http://127.0.0.1:47800/auth/handoff?code=c0de1'));
    act(() => vi.advanceTimersByTime(60_000));
    expect(await within(dialog).findByText('This link has expired')).toBeInTheDocument();
    expect(field).toBeDisabled();
    expect(field).toHaveValue('');
    expect(within(dialog).queryByRole('button', { name: 'Copy the sign-in link' })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'New link' }));
    await waitFor(() => expect(field).toHaveValue('http://127.0.0.1:47800/auth/handoff?code=c0de2'));
    expect(within(dialog).queryByText('This link has expired')).toBeNull();
    expect(codeCalls(calls)).toHaveLength(2);
  });

  it('closing the dialog stops its countdown', async () => {
    const user = setUp();
    const { calls } = fakeApi(linkRoutes());
    renderApp('/settings?tab=security');
    const region = await screen.findByRole('region', { name: 'Signed-in browsers' });
    await user.click(await within(region).findByRole('button', { name: 'Sign in another browser' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign in another browser' });
    await waitFor(() =>
      expect(within(dialog).getByLabelText('Sign-in link')).toHaveValue(
        'http://127.0.0.1:47800/auth/handoff?code=c0de1',
      ),
    );
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Sign in another browser' })).toBeNull());
    act(() => vi.advanceTimersByTime(60_000));
    expect(codeCalls(calls)).toHaveLength(1);
    expect(screen.queryByText(/Expires in/)).toBeNull();
  });
});

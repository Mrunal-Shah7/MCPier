// Sprint 6, Phase 3: the Call log page: filters in the URL, pages, live calls, the detail
// panel, stats, the Search tab and Clear log.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  CallDetail,
  CallListItem,
  CallStatsResponse,
  SearchListResponse,
  SearchSummary,
} from '@mcpier/shared';
import { currentLocation, fakeApi, renderApp, server, status, type FakeCall, selectOption } from './helpers';

const NOW = Date.now();

function call(id: number, overrides: Partial<CallListItem> = {}): CallListItem {
  return {
    id,
    at: new Date(NOW - (100 - id) * 1000).toISOString(),
    client: { name: 'agent', version: '1.0' },
    era: 'modern',
    tool: 'files__read_file',
    server: 'files',
    durationMs: 12,
    outcome: 'ok',
    bodiesStored: true,
    ...overrides,
  };
}

function stats(overrides: Partial<CallStatsResponse> = {}): CallStatsResponse {
  return {
    calls: {
      total: 12,
      errors: 3,
      errorRate: 0.25,
      p50Ms: 40,
      p95Ms: 900,
      byOutcome: { ok: 9, failed: 3 },
      byServer: [{ server: 'files', calls: 12, errors: 3, p50Ms: 40, p95Ms: 900, tokens: 300 }],
      tokens: 300,
      callsWithoutSize: 0,
    },
    searches: { total: 4, hits: 2, misses: 1, none: 1, pending: 0, hitRate: 2 / 3 },
    recentMisses: [
      {
        searchId: 7,
        at: new Date(NOW).toISOString(),
        query: 'open an issue',
        results: ['files__read_file'],
        calledTool: 'github__create_issue',
      },
    ],
    ...overrides,
  };
}

function search(id: number, overrides: Partial<SearchSummary> = {}): SearchSummary {
  return {
    id,
    at: new Date(NOW - id * 1000).toISOString(),
    client: { name: 'agent', version: '1.0' },
    era: 'modern',
    query: `query ${id}`,
    resultCount: 2,
    results: ['files__read_file', 'files__write_file'],
    durationMs: 2,
    followup: 'none',
    ...overrides,
  };
}

const callsPaths = (calls: FakeCall[]) =>
  calls.filter((c) => c.method === 'GET' && c.path.startsWith('/api/calls?'));

function routes(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/status': status(),
    'GET /api/servers': { servers: [server(), server({ name: 'github' })] },
    'GET /api/calls': { calls: [call(3), call(2), call(1)] },
    'GET /api/calls/stats': stats(),
    'GET /api/searches': { searches: [] } satisfies SearchListResponse,
    ...extra,
  } as Record<string, object>;
}

afterEach(() => {
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true, writable: true });
});

describe('Call log: filters', () => {
  it('reads the filters from the URL and sends them to the API', async () => {
    const { calls } = fakeApi(routes());
    renderApp('/calls?range=7d&server=files&outcome=failed&tool=read&client=agent');
    await screen.findByRole('table', { name: 'Calls' });
    expect(screen.getByLabelText('Time')).toHaveValue('7d');
    expect(screen.getByLabelText('Server')).toHaveValue('files');
    expect(screen.getByLabelText('Outcome')).toHaveValue('failed');
    expect(screen.getByLabelText('Tool name contains')).toHaveValue('read');
    const sent = new URL(callsPaths(calls).at(-1)!.path, 'http://x').searchParams;
    expect(sent.get('server')).toBe('files');
    expect(sent.get('outcome')).toBe('failed');
    expect(sent.get('tool')).toBe('read');
    expect(sent.get('client')).toBe('agent');
    // 7 days back from about now.
    expect(Math.abs(Date.parse(sent.get('from')!) - (Date.now() - 7 * 86_400_000))).toBeLessThan(60_000);
  });

  it('puts changed filters in the URL, so a view can be bookmarked', async () => {
    const { calls } = fakeApi(routes());
    const user = userEvent.setup();
    renderApp('/calls');
    await screen.findByRole('table', { name: 'Calls' });
    await user.click(screen.getByRole('button', { name: 'More filters' }));
    await selectOption(user, screen.getByLabelText('Outcome'), 'failed');
    await waitFor(() => expect(currentLocation()).toContain('outcome=failed'));
    await selectOption(user, screen.getByLabelText('Server'), 'github');
    await user.type(screen.getByLabelText('Tool name contains'), 'issue');
    await waitFor(() => expect(currentLocation()).toContain('tool=issue'));
    expect(currentLocation()).toContain('server=github');
    await selectOption(user, screen.getByLabelText('Time'), 'custom');
    await waitFor(() => expect(currentLocation()).toContain('range=custom'));
    expect(screen.getByLabelText('From')).toBeInTheDocument();
    await waitFor(() => {
      const sent = new URL(callsPaths(calls).at(-1)!.path, 'http://x').searchParams;
      expect(sent.get('tool')).toBe('issue');
      expect(sent.get('server')).toBe('github');
    });
  });
});

describe('Call log: charts (56)', () => {
  const usagePaths = (calls: FakeCall[]) =>
    calls.filter((c) => c.path.startsWith('/api/usage')).map((c) => c.path);
  const usage = { series: [{ start: 'x', calls: 2, errors: 0 }] };

  it('follow the profile the list is filtered by', async () => {
    const { calls } = fakeApi(routes({ 'GET /api/usage': usage }));
    renderApp('/calls?range=7d&profile=work');
    await screen.findByRole('table', { name: 'Calls' });
    await waitFor(() => expect(usagePaths(calls)).toEqual(['/api/usage?range=7d&profile=work']));
  });

  it('are left out for a range they cannot show', async () => {
    const { calls } = fakeApi(routes({ 'GET /api/usage': usage }));
    renderApp('/calls?range=1h');
    const strip = await screen.findByRole('region', { name: 'Stats' });
    await screen.findByRole('table', { name: 'Calls' });
    expect(usagePaths(calls)).toEqual([]);
    expect(within(strip).queryByLabelText('Calls per bucket')).toBeNull();
  });
});

describe('Call log: list', () => {
  it('loads more with the cursor', async () => {
    const { calls } = fakeApi(
      routes({
        'GET /api/calls': (request: FakeCall) =>
          request.path.includes('cursor=next1')
            ? { body: { calls: [call(1, { tool: 'files__older' })] } }
            : { body: { calls: [call(3), call(2)], nextCursor: 'next1' } },
      }),
    );
    const user = userEvent.setup();
    renderApp('/calls');
    const table = await screen.findByRole('table', { name: 'Calls' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await within(table).findByText('files__older')).toBeInTheDocument();
    expect(callsPaths(calls).some((c) => c.path.includes('cursor=next1'))).toBe(true);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('a call that arrives while the list is fetched again is not lost', async () => {
    let answers = 0;
    let release: (() => void) | undefined;
    const { fetchMock } = fakeApi(
      routes({
        'GET /api/calls': () => ({
          body: { calls: ++answers > 2 ? [call(9, { tool: 'files__just_now' }), call(3)] : [call(3)] },
        }),
      }),
    );
    const real = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input, init) => {
      // The second answer was made before the call was recorded, and arrives after it.
      const answer = await real(input, init);
      if (String(input).startsWith('/api/calls?') && answers === 2)
        await new Promise<void>((resolve) => (release = resolve));
      return answer;
    });
    const { events } = renderApp('/calls');
    const table = await screen.findByRole('table', { name: 'Calls' });
    act(() => events.reconnect());
    await waitFor(() => expect(release).toBeDefined());
    act(() => events.emit({ type: 'call_recorded', data: call(9, { tool: 'files__just_now' }) }));
    await waitFor(() => expect(table.querySelector('[data-call="9"]')).not.toBeNull());
    await act(async () => release!());
    await waitFor(() => expect(answers).toBe(3));
    await act(async () => {});
    expect(table.querySelector('[data-call="9"]')).not.toBeNull();
  });

  it('shows a new call at once at the top, when it matches the filters', async () => {
    fakeApi(routes());
    const { events } = renderApp('/calls?server=files');
    const table = await screen.findByRole('table', { name: 'Calls' });
    act(() => events.emit({ type: 'call_recorded', data: call(10, { tool: 'files__brand_new' }) }));
    act(() =>
      events.emit({ type: 'call_recorded', data: call(11, { tool: 'github__elsewhere', server: 'github' }) }),
    );
    await within(table).findByText('files__brand_new');
    expect(within(table).queryByText('github__elsewhere')).not.toBeInTheDocument();
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('files__brand_new');
  });

  it('scrolled down: counts new calls, and shows them on request', async () => {
    fakeApi(routes());
    const { events } = renderApp('/calls');
    const table = await screen.findByRole('table', { name: 'Calls' });
    Object.defineProperty(window, 'scrollY', { value: 600, configurable: true, writable: true });
    fireEvent.scroll(window);
    act(() => {
      events.emit({ type: 'call_recorded', data: call(20, { tool: 'files__first_new' }) });
      events.emit({ type: 'call_recorded', data: call(21, { tool: 'files__second_new' }) });
    });
    const show = await screen.findByRole('button', { name: 'Show 2 new calls' });
    expect(within(table).queryByText('files__first_new')).not.toBeInTheDocument();
    await userEvent.setup().click(show);
    expect(await within(table).findByText('files__second_new')).toBeInTheDocument();
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('files__second_new');
    expect(within(table).getAllByRole('row')[2]).toHaveTextContent('files__first_new');
    expect(screen.queryByRole('button', { name: /new call/ })).not.toBeInTheDocument();
  });

  it('empty', async () => {
    fakeApi(routes({ 'GET /api/calls': { calls: [] } }));
    renderApp('/calls');
    expect(await screen.findByText('No calls match these filters')).toBeInTheDocument();
  });
});

describe('Call log: detail', () => {
  const detail = (overrides: Partial<CallDetail> = {}): CallDetail => ({
    ...call(2, { traceId: '4bf92f3577b34da6a3ce929d0e0e4736' }),
    arguments: { text: '{"path":"notes.txt"}', truncated: false },
    result: { text: '{"content":[{"type":"text","text":"hello"}]}', truncated: false },
    ...overrides,
  });

  it('with bodies: summary, trace id, pretty bodies, links, and Open in Tester', async () => {
    fakeApi(routes({ 'GET /api/calls/2': detail() }));
    const user = userEvent.setup();
    renderApp('/calls');
    await user.click(await screen.findByRole('button', { name: 'Details of call 2 (files__read_file)' }));
    await waitFor(() => expect(currentLocation()).toContain('call=2'));
    const panel = await screen.findByRole('region', { name: 'Call detail' });
    expect(await within(panel).findByText('4bf92f3577b34da6a3ce929d0e0e4736')).toBeInTheDocument();
    expect(within(panel).getByLabelText('Arguments')).toHaveTextContent('"path": "notes.txt"');
    expect(within(panel).getByLabelText('Result')).toHaveTextContent('"text": "hello"');
    expect(within(panel).getByRole('link', { name: 'files' })).toHaveAttribute('href', '/servers/files');
    expect(within(panel).getByRole('link', { name: 'files__read_file' })).toHaveAttribute(
      'href',
      '/servers/files?tab=tools&tool=read_file',
    );
    await user.click(within(panel).getByRole('button', { name: 'Run again in Try a tool' }));
    await waitFor(() => expect(currentLocation()).toBe('/tools?tab=try&tool=files__read_file'));
  });

  it('without bodies: says so and points to the setting', async () => {
    fakeApi(
      routes({
        'GET /api/calls/2': { ...call(2, { bodiesStored: false, outcome: 'failed', errorText: 'boom' }) },
      }),
    );
    renderApp('/calls?call=2');
    const panel = await screen.findByRole('region', { name: 'Call detail' });
    const note = await within(panel).findByRole('note');
    expect(note).toHaveTextContent('were not stored');
    expect(within(note).getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
    expect(within(panel).getByText('boom')).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Run again in Try a tool' })).not.toBeInTheDocument();
  });

  it('a body cut at 64 KB is marked, and cannot be opened in the Tester', async () => {
    fakeApi(
      routes({
        'GET /api/calls/2': detail({
          arguments: { text: '{"path":"no…[cut by MCPier: 10 of 70000 bytes not stored]', truncated: true },
        }),
      }),
    );
    renderApp('/calls?call=2');
    const panel = await screen.findByRole('region', { name: 'Call detail' });
    expect(await within(panel).findAllByText('Cut at 64 KB when it was stored.')).toHaveLength(1);
    expect(within(panel).queryByRole('button', { name: 'Run again in Try a tool' })).not.toBeInTheDocument();
  });
  it('draws stored images from the gateway and says why others were not stored (AC-8)', async () => {
    fakeApi(
      routes({
        'GET /api/calls/2': detail({
          images: [
            { callId: 2, index: 0, mimeType: 'image/png', bytes: 319_898, stored: true },
            {
              callId: 2,
              index: 1,
              mimeType: 'image/png',
              bytes: 2_726_297,
              stored: false,
              notStored: 'over_limit',
            },
            { callId: 2, index: 2, mimeType: 'image/svg+xml', bytes: 2150, stored: false, notStored: 'type' },
          ],
        }),
      }),
    );
    renderApp('/calls?call=2');
    const panel = await screen.findByRole('region', { name: 'Call detail' });
    const images = await within(panel).findByTestId('call-images');
    const drawn = within(images).getByRole('img', { name: 'Image 1 of the result (image/png)' });
    expect(drawn).toHaveAttribute('src', '/api/calls/2/images/0');
    expect(within(images).getByText('image/png · 312.4 KB')).toBeInTheDocument();
    expect(within(images).getByText('image/png · 2.6 MB')).toBeInTheDocument();
    expect(within(images).getByText('Not stored: over the 2 MB per call limit.')).toBeInTheDocument();
    expect(within(images).getByText('Not stored: image/svg+xml is not shown.')).toBeInTheDocument();
    expect(within(images).getAllByRole('img')).toHaveLength(1);
    fireEvent.error(drawn);
    expect(await within(images).findByText('This image could not be drawn.')).toBeInTheDocument();
  });

  it("a script's Images name each tool and open its call (AC-11)", async () => {
    fakeApi(
      routes({
        'GET /api/calls/2': detail({
          tool: 'execute',
          server: undefined,
          script: true,
          arguments: { text: '{"code":"return 1"}', truncated: false },
          calls: [
            call(5, { tool: 'shots__image', parentId: 2 }),
            call(6, { tool: 'shots__chart', parentId: 2 }),
          ],
          images: [
            { callId: 5, index: 0, mimeType: 'image/png', bytes: 20_480, stored: true },
            { callId: 6, index: 0, mimeType: 'image/png', bytes: 30_720, stored: true },
          ],
        }),
        'GET /api/calls/6': detail({ ...call(6, { tool: 'shots__chart', parentId: 2 }) }),
      }),
    );
    const user = userEvent.setup();
    renderApp('/calls?call=2');
    const panel = await screen.findByRole('region', { name: 'Call detail' });
    const images = await within(panel).findByTestId('call-images');
    expect(
      within(images)
        .getAllByRole('img')
        .map((img) => img.getAttribute('src')),
    ).toEqual(['/api/calls/5/images/0', '/api/calls/6/images/0']);
    await user.click(within(images).getByRole('button', { name: 'shots__chart' }));
    await waitFor(() => expect(currentLocation()).toContain('call=6'));
  });
});

describe('Call log: stats', () => {
  it('shows totals, error rate, median, 95th percentile and per-server counts', async () => {
    fakeApi(routes());
    renderApp('/calls');
    const strip = await screen.findByRole('region', { name: 'Stats' });
    await within(strip).findByText('12');
    expect(strip).toHaveTextContent('Error rate25%');
    expect(strip).toHaveTextContent('Median40 ms');
    expect(strip).toHaveTextContent('95th percentile900 ms');
    expect(within(strip).getByRole('list', { name: 'Calls per server' })).toHaveTextContent(
      'files 12 (3 errors)',
    );
  });
});

describe('Call log: Search tab', () => {
  it('hit rate, searches with hits, misses and ranks, and recent misses', async () => {
    const { calls } = fakeApi(
      routes({
        'GET /api/searches': {
          searches: [
            search(3, { followup: 'hit', rank: 2, calledTool: 'files__write_file', followupCallId: 9 }),
            search(2, { followup: 'miss', calledTool: 'github__create_issue', followupCallId: 8 }),
            search(1, { followup: 'pending' }),
          ],
        },
      }),
    );
    const user = userEvent.setup();
    renderApp('/calls');
    await user.click(await screen.findByRole('tab', { name: 'Search' }));
    await waitFor(() => expect(currentLocation()).toContain('tab=searches'));
    const rate = await screen.findByRole('region', { name: 'Search hit rate' });
    expect(await within(rate).findByText('66.7%')).toBeInTheDocument();
    const list = await screen.findByRole('table', { name: 'Search list' });
    const rows = within(list).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('Hit');
    expect(rows[1]).toHaveTextContent('rank 2');
    expect(rows[2]).toHaveTextContent('Miss');
    expect(rows[2]).toHaveTextContent('github__create_issue');
    expect(rows[3]).toHaveTextContent('Waiting');
    const misses = screen.getByRole('table', { name: 'Recent misses' });
    expect(misses).toHaveTextContent('open an issue');
    expect(misses).toHaveTextContent('github__create_issue');

    await user.click(screen.getByRole('button', { name: 'More filters' }));
    await selectOption(user, screen.getByLabelText('Follow-up'), 'miss');
    await waitFor(() => expect(currentLocation()).toContain('followup=miss'));
    await waitFor(() =>
      expect(calls.some((c) => c.path.startsWith('/api/searches?') && c.path.includes('outcome=miss'))).toBe(
        true,
      ),
    );
  });
});

describe('Call log: Export (TR-094)', () => {
  const target = (link: HTMLElement) => new URL(link.getAttribute('href')!, 'http://x');

  it('links to a file of what the filters show, without bodies unless asked for', async () => {
    fakeApi(routes());
    const user = userEvent.setup();
    renderApp('/calls?server=files&outcome=tool_error&range=7d');
    await screen.findByRole('table', { name: 'Calls' });
    await user.click(screen.getByRole('button', { name: 'Export…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Export calls' });
    expect(within(dialog).getByText(/time: Last 7 days/)).toBeInTheDocument();
    const link = within(dialog).getByRole('link', { name: 'Export' });
    expect(target(link).pathname).toBe('/api/calls/export');
    const sent = Object.fromEntries(target(link).searchParams);
    expect(sent).toMatchObject({ server: 'files', outcome: 'tool_error', format: 'json' });
    expect(Object.keys(sent).sort()).toEqual(['format', 'from', 'outcome', 'server']);
    await user.click(within(dialog).getByRole('checkbox', { name: /Include arguments and results/ }));
    await user.click(within(dialog).getByRole('button', { name: 'CSV' }));
    expect(target(link).searchParams.get('bodies')).toBe('true');
    expect(target(link).searchParams.get('format')).toBe('csv');
  });

  it('on the Search tab: the searches, with no word of bodies', async () => {
    fakeApi(routes());
    const user = userEvent.setup();
    renderApp('/calls?tab=searches&followup=miss');
    await user.click(await screen.findByRole('button', { name: 'Export…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Export searches' });
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    const link = within(dialog).getByRole('link', { name: 'Export' });
    expect(target(link).pathname).toBe('/api/searches/export');
    expect(target(link).searchParams.get('outcome')).toBe('miss');
  });
});

describe('Call log: Clear log', () => {
  it('asks first, naming what is deleted; then clears with confirm=true', async () => {
    let deleted: string | undefined;
    fakeApi(
      routes({
        'DELETE /api/calls': (request: FakeCall) => {
          deleted = request.path;
          return { body: { deletedCalls: 12, deletedSearches: 4 } };
        },
      }),
    );
    const user = userEvent.setup();
    renderApp('/calls');
    await screen.findByRole('table', { name: 'Calls' });
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Clear log…' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(await within(dialog).findByText(/12 calls and 4 searches/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(deleted).toBeUndefined();

    await user.click(screen.getByRole('button', { name: 'More actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Clear log…' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Clear log' }),
    );
    await waitFor(() => expect(deleted).toBe('/api/calls?confirm=true'));
    expect(await screen.findByText('Call log cleared')).toBeInTheDocument();
  });
});

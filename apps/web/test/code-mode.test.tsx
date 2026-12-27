// Sprint 9, Phase 4: code mode in the dashboard. The Call log's nested script rows and the
// Direct/Scripts filter, the script detail (code view, result, logs) and the link from a call to
// its script, Activity markers, the Tester's Script mode, the signature with Copy, Settings → Code
// mode, and the Usage changes.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  defaultConfig,
  type CallDetail,
  type CallListItem,
  type RunScriptResponse,
  type ServerDetailResponse,
  type UsageResponse,
  type UsageTotals,
} from '@mcpier/shared';
import { currentLocation, fakeApi, renderApp, server, status, selectOption } from './helpers';

const NOW = Date.now();
const at = (secondsAgo: number) => new Date(NOW - secondsAgo * 1000).toISOString();

const script: CallListItem = {
  id: 40,
  at: at(5),
  client: { name: 'agent' },
  era: 'modern',
  tool: 'execute',
  durationMs: 120,
  outcome: 'ok',
  bodiesStored: true,
  script: true,
  innerCalls: 2,
  keptOutTokens: 1234,
};
const inner = (id: number, tool: string): CallListItem => ({
  id,
  at: at(6),
  client: { name: 'agent' },
  era: 'modern',
  tool,
  server: 'files',
  durationMs: 10,
  outcome: 'ok',
  bodiesStored: true,
  parentId: 40,
  estimatedTokens: 700,
});
const direct: CallListItem = {
  id: 39,
  at: at(10),
  client: { name: 'agent' },
  era: 'modern',
  tool: 'files__read_file',
  server: 'files',
  durationMs: 9,
  outcome: 'ok',
  bodiesStored: true,
};

const scriptDetail: CallDetail = {
  ...script,
  arguments: {
    text: JSON.stringify({ code: 'const a = await tools.files__list({});\nreturn a.length;' }),
    truncated: false,
  },
  result: {
    text: JSON.stringify({
      content: [{ type: 'text', text: 'Result:\n2' }],
      structuredContent: { result: 2, logs: ['[log] listing'], toolCalls: [], truncated: false },
    }),
    truncated: false,
  },
  calls: [inner(41, 'files__list'), inner(42, 'files__read_file')],
  searches: 0,
};

function routes(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/status': status(),
    'GET /api/servers': { servers: [server()] },
    'GET /api/calls': (call: { path: string }) => ({
      body: {
        calls: call.path.includes('kind=script')
          ? [script]
          : call.path.includes('kind=direct')
            ? [direct]
            : [script, direct],
      },
    }),
    'GET /api/calls/stats': {
      calls: {
        total: 1,
        errors: 0,
        errorRate: 0,
        p50Ms: 1,
        p95Ms: 1,
        byOutcome: {},
        byServer: [],
        tokens: 0,
        callsWithoutSize: 0,
      },
      searches: { total: 0, hits: 0, misses: 0, none: 0, pending: 0, hitRate: null },
      recentMisses: [],
    },
    'GET /api/searches': { searches: [] },
    'GET /api/calls/40': scriptDetail,
    'GET /api/calls/41': { ...inner(41, 'files__list'), arguments: { text: '{}', truncated: false } },
    ...extra,
  } as Record<string, object>;
}

describe('Call log', () => {
  it('a script row shows its tool calls and the tokens kept out, and expands to its calls', async () => {
    fakeApi(routes());
    renderApp('/calls');
    const table = await screen.findByRole('table', { name: 'Calls' });
    const row = within(table)
      .getAllByRole('row')
      .find((element) => element.getAttribute('data-call') === '40')!;
    expect(within(row).getByText('Script')).toBeInTheDocument();
    expect(within(row).getByTestId('script-summary')).toHaveTextContent('2 tool calls · ~1,234 kept out');
    await userEvent.click(within(row).getByRole('button', { name: 'Show the 2 tool calls of script 40' }));
    await waitFor(() => expect(table.querySelectorAll('[data-parent="40"]')).toHaveLength(2));
    expect(within(row).getByRole('button', { name: /Hide the 2 tool calls/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('the Direct calls / Scripts filter is in the URL and the request', async () => {
    const { calls } = fakeApi(routes());
    renderApp('/calls');
    await screen.findByRole('table', { name: 'Calls' });
    await userEvent.click(screen.getByRole('button', { name: 'More filters' }));
    await selectOption(userEvent, screen.getByLabelText('Kind'), 'script');
    await waitFor(() => expect(currentLocation()).toContain('kind=script'));
    expect(calls.some((call) => call.path.includes('kind=script'))).toBe(true);
    await selectOption(userEvent, screen.getByLabelText('Kind'), 'direct');
    await waitFor(() => expect(calls.some((call) => call.path.includes('kind=direct'))).toBe(true));
  });

  it("a script's detail: the code with line numbers, the result, the logs and its calls; a call links to its script", async () => {
    fakeApi(routes());
    renderApp('/calls?call=40');
    const panel = await screen.findByRole('region', { name: 'Call detail' });
    expect(await within(panel).findByText('Script 40')).toBeInTheDocument();
    const view = await within(panel).findByLabelText('Script');
    // Numbered lines that wrap (TR-032).
    expect(view.querySelector('[data-line="1"]')).toHaveTextContent(
      '1const a = await tools.files__list({});',
    );
    expect(view.querySelector('[data-line="2"]')).toHaveTextContent('2return a.length;');
    expect(within(panel).getByLabelText('Returned value')).toHaveTextContent('2');
    expect(within(panel).getByLabelText('Logs')).toHaveTextContent('[log] listing');
    expect(within(panel).getByText('~1,234 tokens')).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole('button', { name: 'files__list' }));
    await waitFor(() => expect(currentLocation()).toContain('call=41'));
    const innerPanel = await screen.findByRole('region', { name: 'Call detail' });
    await userEvent.click(await within(innerPanel).findByRole('button', { name: 'script 40' }));
    await waitFor(() => expect(currentLocation()).toContain('call=40'));
  });
});

describe('Activity', () => {
  it('a call made inside a script has a marker linking to its script', async () => {
    fakeApi({
      ...routes(),
      'GET /api/servers/files': {
        server: server(),
        config: { name: 'files', transport: 'stdio', command: 'x' } as never,
        tools: [],
      } satisfies Partial<ServerDetailResponse>,
      'GET /api/calls': { calls: [inner(41, 'files__list'), direct] },
      'GET /api/usage': usage(),
      'GET /api/servers/files/logs': { server: 'files', lines: [] },
    });
    renderApp('/servers/files?tab=activity');
    const marker = await screen.findByTestId('script-marker');
    expect(marker).toHaveTextContent('in script 40');
    expect(screen.getAllByTestId('script-marker')).toHaveLength(1);
    await userEvent.click(marker);
    expect(await screen.findByText('Script 40')).toBeInTheDocument();
  });
});

describe('Tester: Script mode', () => {
  const answer = (overrides: Partial<RunScriptResponse> = {}): RunScriptResponse => ({
    outcome: 'ok',
    durationMs: 42,
    isError: false,
    text: 'Result:\n[1]',
    structured: {
      result: [1],
      logs: ['[log] working'],
      toolCalls: [{ name: 'files__list', outcome: 'ok', durationMs: 7, callId: 41 }],
      truncated: false,
    },
    callId: 40,
    keptOutTokens: 300,
    ...overrides,
  });

  it('runs a script as a profile, shows the result, logs, tool calls and tokens kept out, and keeps it in history', async () => {
    const { calls } = fakeApi({
      ...routes(),
      'GET /api/profiles': {
        profiles: [
          { name: 'default', builtIn: true, servers: [], enabledTools: 0, endpoint: '' },
          { name: 'work', builtIn: false, servers: [], enabledTools: 0, endpoint: '' },
        ],
      },
      'POST /api/code/run': answer(),
    });
    renderApp('/tester?mode=script');
    const editor = await screen.findByRole('textbox', { name: 'Script' });
    await userEvent.clear(editor);
    await userEvent.type(editor, 'return [[1];'); // [[ types one [
    await selectOption(userEvent, await screen.findByLabelText('As profile'), 'work');
    await userEvent.click(screen.getByRole('button', { name: 'Run' }));
    const result = await screen.findByRole('region', { name: 'Script result' });
    const sent = calls.find((call) => call.path === '/api/code/run')!;
    expect(sent.body).toEqual({ code: 'return [1];', profile: 'work' });
    expect(within(result).getByRole('region', { name: 'Returned' })).toHaveTextContent('[ 1 ]');
    expect(within(result).getByRole('region', { name: 'Logs' })).toHaveTextContent('[log] working');
    expect(within(result).getByRole('link', { name: 'files__list' })).toHaveAttribute(
      'href',
      '/calls?call=41',
    );
    expect(within(result).getByTestId('kept-out')).toHaveTextContent('~300 tokens kept out');
    const history = screen.getByRole('region', { name: 'Tester history' });
    expect(within(history).getByText(/script ·/)).toBeInTheDocument();
  });

  it('an error shows its position, and its line is marked', async () => {
    fakeApi({
      ...routes(),
      'POST /api/code/run': answer({
        outcome: 'tool_error',
        isError: true,
        structured: {
          result: null,
          logs: [],
          toolCalls: [],
          truncated: false,
          error: { name: 'TypeError', message: "cannot read property 'x' of null", line: 2, column: 5 },
        },
      }),
    });
    renderApp('/tester?mode=script');
    await userEvent.click(await screen.findByRole('button', { name: 'Run' }));
    const result = await screen.findByRole('region', { name: 'Script result' });
    expect(within(result).getByRole('region', { name: 'Returned' })).toHaveTextContent(
      "TypeError: cannot read property 'x' of null (line 2, column 5)",
    );
    const gutter = document.querySelector('[data-slot="gutter"]')!;
    expect(gutter.children[1]).toHaveClass('text-tone-bad-text');
  });
});

describe('Server detail: the signature', () => {
  it('is shown beside the schema, with Copy', async () => {
    const writeText = vi.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    fakeApi({
      ...routes(),
      'GET /api/servers/files': {
        server: server(),
        config: { name: 'files', transport: 'stdio', command: 'x' } as never,
        tools: [
          {
            fullName: 'files__read_file',
            server: 'files',
            name: 'read_file',
            inputSchema: { type: 'object' },
            enabled: true,
            available: true,
            signature: 'tools.files__read_file(input: { path: string }): Promise<unknown>',
          },
        ],
      } satisfies ServerDetailResponse,
    });
    renderApp('/servers/files?tab=tools&tool=read_file');
    const block = await screen.findByTestId('tool-signature');
    expect(block).toHaveTextContent('tools.files__read_file(input: { path: string }): Promise<unknown>');
    await userEvent.click(within(block).getByRole('button', { name: 'Copy the signature' }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        'tools.files__read_file(input: { path: string }): Promise<unknown>',
      ),
    );
  });
});

describe('Settings: Code mode', () => {
  it('the exposure, the call limit with validation, the fixed limits and the reconnect note', async () => {
    const { calls } = fakeApi({
      ...routes(),
      'GET /api/settings': { settings: defaultConfig().settings },
      'GET /api/meta-texts': { texts: [], anyEdited: false },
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
    renderApp('/settings?tab=tools');
    const panel = await screen.findByRole('region', { name: 'Code mode' });
    expect(within(panel).getByRole('radio', { name: 'Both' })).toBeChecked();
    expect(
      within(panel).getByText(
        /Clients see list_servers, search_tools, call_tool and execute\. They may need to reconnect to see a change\./,
      ),
    ).toBeInTheDocument();
    expect(within(panel).getByText('30 seconds per script')).toBeInTheDocument();
    expect(within(panel).getByText('64 MB')).toBeInTheDocument();
    const limit = within(panel).getByLabelText('Tool calls per script');
    expect(limit).toHaveValue('25');
    await userEvent.clear(limit);
    await userEvent.type(limit, '0');
    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      'Tool calls per script must be between 1 and 500.',
    );
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeDisabled();
    await userEvent.clear(limit);
    await userEvent.type(limit, '40');
    await userEvent.click(within(panel).getByRole('radio', { name: 'Classic' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'PATCH')?.body).toMatchObject({
        codeMode: { exposure: 'classic', maxToolCalls: 40 },
      }),
    );
  });
});

function totals(overrides: Partial<UsageTotals> = {}): UsageTotals {
  return {
    calls: 3,
    errors: 0,
    errorRate: 0,
    tokens: 150,
    avgTokensPerCall: 75,
    p95TokensPerCall: 100,
    p50Ms: 10,
    p95Ms: 10,
    callsWithoutSize: 0,
    searchTokens: 0,
    searches: 0,
    scripts: 1,
    keptOutTokens: 350,
    ...overrides,
  };
}

function usage(): UsageResponse {
  return {
    from: at(3600),
    to: at(0),
    bucket: 'hour',
    timeZone: 'UTC',
    clipped: false,
    retentionDays: 30,
    totals: totals(),
    previous: { ...totals({ scripts: 0, keptOutTokens: 0 }), from: at(7200), to: at(3600) },
    series: [
      {
        start: at(3600),
        calls: 3,
        errors: 0,
        tokens: 150,
        p50Ms: 10,
        byServer: { files: 3 },
        byClient: { agent: 3 },
      },
    ],
    byServer: [
      { server: 'files', calls: 3, errors: 0, tokens: 100, keptOutTokens: 350, p50Ms: 10, series: [3] },
    ],
    heaviestTools: [
      {
        tool: 'files__list',
        server: 'files',
        calls: 2,
        avgTokens: 150,
        tokens: 300,
        scriptTokens: 200,
        scriptCalls: 1,
        keptOutTokens: 175,
        series: [300],
        callSeries: [2],
      },
    ],
    byClient: [{ client: 'agent', calls: 3, share: 1 }],
    byProfile: [{ profile: 'default', calls: 3, share: 1 }],
  };
}

describe('Usage', () => {
  it('the Scripts KPI, tokens kept out with its explanation, per server and per tool, and the share in scripts', async () => {
    fakeApi({
      ...routes(),
      'GET /api/usage': usage(),
      'GET /api/settings': { settings: defaultConfig().settings },
      'GET /api/meta-texts': { texts: [], anyEdited: false },
    });
    renderApp('/usage');
    const scripts = (await screen.findByText('Scripts')).closest('div')!;
    expect(scripts).toHaveTextContent('1');
    const kept = screen.getByText('Tokens kept out').closest('div')!.parentElement!;
    expect(kept).toHaveTextContent('350');
    expect(screen.getByRole('button', { name: 'About tokens kept out' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Tokens by server' })).toHaveTextContent('kept out');
    expect(screen.getByTestId('script-share')).toHaveTextContent('67% · 175 kept out');
  });
});

describe('Settings: Cards in the chat (TR-040)', () => {
  it('the hint says that off also stops the claim to servers, which then act directly', async () => {
    fakeApi({
      ...routes(),
      'GET /api/settings': { settings: defaultConfig().settings },
      'GET /api/meta-texts': { texts: [], anyEdited: false },
      'GET /api/autostart': {
        status: { enabled: false, taskName: 'MCPier' },
        commands: { enable: 'e', disable: 'd' },
      },
      'GET /api/sessions': { sessions: [] },
    });
    renderApp('/settings');
    const panel = await screen.findByRole('region', { name: 'Cards in the chat' });
    expect(within(panel).getByRole('switch', { name: "Show servers' cards in the chat" })).toBeChecked();
    await userEvent.hover(within(panel).getByRole('button', { name: 'About cards in the chat' }));
    const tip = await screen.findByRole('tooltip');
    expect(tip).toHaveTextContent(/With it off, MCPier tells servers it cannot show cards/);
    expect(tip).toHaveTextContent(/act directly/);
    expect(tip).toHaveTextContent(/Servers on older connections restart when you change it/);
  });
});

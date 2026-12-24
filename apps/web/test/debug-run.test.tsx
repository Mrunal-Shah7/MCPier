// The dashboard bugs of the debug run (change 025). The number in each name is the bug's number in
// the change's build note. Each failed before its fix.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { type GatewayEvent } from '@mcpier/shared';
import { buildEntry, emptyForm, newRow, rowProblems } from '@/lib/entry-form';
import { createSharedLiveEvents } from '@/lib/shared-events';
import { applyEvent, createQueryClient, queryKeys } from '@/lib/queries';
import { rebaseForm } from '@/pages/settings';
import { currentLocation, fakeApi, FakeEvents, renderApp, server, status } from './helpers';

const tool = (schema: object) => ({
  fullName: 'files__write',
  server: 'files',
  name: 'write',
  inputSchema: schema,
  enabled: true,
  available: true,
});
const TESTER = {
  'GET /api/status': status(),
  'GET /api/servers': { servers: [server()] },
  'POST /api/tools/files__write/validate': { result: 'valid' },
  'POST /api/tools/files__write/test': {
    mode: 'model',
    outcome: 'ok',
    durationMs: 1,
    result: { content: [{ type: 'text', text: 'written' }] },
  },
};
const stored = {
  name: 'files',
  transport: 'stdio',
  command: 'node',
  args: [],
  env: {},
  enabled: true,
  protocol: 'auto',
  timeoutMs: 5000,
  startupTimeoutMs: 7000,
  disabledTools: [],
};
const detail = { server: server(), config: stored, tools: [] };

describe('one event stream for every tab (4)', () => {
  /** A Web Lock and a channel shared by "tabs" in this test. */
  function browser() {
    const queue: (() => void)[] = [];
    let held = false;
    const next = () => {
      held = false;
      queue.shift()?.();
    };
    const channels = new Set<{ onmessage: ((event: MessageEvent) => void) | null }>();
    const sources: FakeEvents[] = [];
    const tab = () =>
      createSharedLiveEvents({
        locks: {
          request: ((_name: string, _options: unknown, run: () => Promise<void>) =>
            new Promise<void>((resolve) => {
              const take = () => {
                held = true;
                void run().then(() => {
                  resolve();
                  next();
                });
              };
              if (held) queue.push(take);
              else take();
            })) as never,
        },
        channel: () => {
          const channel = {
            onmessage: null as ((event: MessageEvent) => void) | null,
            postMessage: (data: unknown) => {
              for (const other of channels)
                if (other !== channel) other.onmessage?.({ data } as MessageEvent);
            },
            close: () => void channels.delete(channel),
          };
          channels.add(channel);
          return channel;
        },
        source: () => {
          const source = new FakeEvents();
          sources.push(source);
          return source;
        },
      });
    return { tab, sources };
  }

  it('one tab holds it, the others hear every event, and the next takes over', async () => {
    const { tab, sources } = browser();
    const tabs = [tab(), tab(), tab()];
    const heard: number[] = [0, 0, 0];
    tabs.forEach((one, index) => one.subscribe(() => heard[index]!++));
    for (const one of tabs) one.start();
    await vi.waitFor(() => expect(tabs.map((one) => one.state)).toEqual(['open', 'open', 'open']));
    expect(sources).toHaveLength(1);
    sources[0]!.emit({ type: 'secrets_changed', data: {} } as unknown as GatewayEvent);
    expect(heard).toEqual([1, 1, 1]);

    const refetched = vi.fn();
    tabs[1]!.onReconnect(refetched);
    tabs[0]!.stop();
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    expect(sources[0]!.stopped).toBe(1);
    expect(refetched).toHaveBeenCalled();
    sources[1]!.emit({ type: 'secrets_changed', data: {} } as unknown as GatewayEvent);
    expect(heard).toEqual([1, 2, 2]);
  });
});

describe('the shared stream opening late (4)', () => {
  it.each([
    [0, 0],
    [1_000, 1],
  ])('opened %i ms after the page: fetched again %i times', async (delay, times) => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    try {
      const source = new FakeEvents();
      const events = createSharedLiveEvents({
        locks: {
          request: ((_name: string, _options: unknown, run: () => Promise<void>) => {
            now.mockReturnValue(1_000_000 + delay);
            return run();
          }) as never,
        },
        channel: () => ({ onmessage: null, postMessage: () => {}, close: () => {} }),
        source: () => source,
      });
      const refetched = vi.fn();
      events.onReconnect(refetched);
      events.start();
      expect(events.state).toBe('open');
      expect(refetched).toHaveBeenCalledTimes(times);
    } finally {
      now.mockRestore();
    }
  });
});

describe('forms', () => {
  it('36: an optional registry value left as it came is not saved and blocks nothing', () => {
    const form = {
      ...emptyForm(),
      name: 'x',
      transport: 'http' as const,
      url: 'https://x.example/mcp',
      headers: [
        newRow({
          key: 'Authorization',
          value: 'Bearer ',
          prefilled: 'Bearer ',
          mode: 'new-secret',
          secretName: 'x-a',
          optional: true,
        }),
        newRow({ key: 'X-Key', mode: 'new-secret', secretName: 'x-k', optional: true }),
      ],
    };
    expect(rowProblems(form)).toEqual([]);
    expect(buildEntry(form, 'save')).toMatchObject({ entry: { headers: {} }, secrets: [] });
    const required = { ...form, headers: form.headers.map((row) => ({ ...row, optional: false })) };
    expect(rowProblems(required)).toHaveLength(2);
  });

  it("8: Change sign-in shows the account's own client, and saving scopes keeps the rest", async () => {
    const user = userEvent.setup();
    const oauth = { clientId: 'mine', clientSecret: 'secret:files-work-client-secret', scopes: ['read'] };
    const since = new Date().toISOString();
    const account = (name: string, extra: object) => ({
      name,
      default: name === 'default',
      status: { state: 'stopped', since },
      auth: 'oauth',
      oauth: true,
      overrides: [],
      ...extra,
    });
    const summary = server({
      transport: 'http',
      accounts: [account('default', { auth: 'none', oauth: false }), account('work', {})],
    } as never);
    const { calls } = fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [summary] },
      'GET /api/secrets': { secrets: [], missing: [] },
      'GET /api/servers/files': {
        server: summary,
        tools: [],
        config: {
          ...stored,
          transport: 'http',
          url: 'https://x.example/mcp',
          headers: { Authorization: 'secret:k' },
          auth: 'none',
          accounts: [{ name: 'work', auth: 'oauth', oauth }],
        },
      },
      'PATCH /api/servers/files/accounts/work': {},
    });
    renderApp('/servers/files');
    await user.click(await screen.findByRole('button', { name: 'Change how work signs in' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Client ID')).toHaveValue('mine');
    const scopes = within(dialog).getByLabelText(/^Scopes/);
    await user.clear(scopes);
    await user.type(scopes, 'read write');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.find((call) => call.method === 'PATCH')).toBeDefined());
    expect(calls.find((call) => call.method === 'PATCH')!.body).toEqual({
      auth: 'oauth',
      oauth: { ...oauth, scopes: ['read', 'write'] },
    });
  });

  it('38: Paste JSON goes on with the servers not saved yet', async () => {
    const user = userEvent.setup();
    let refuse = true;
    const posted: string[] = [];
    const entry = (name: string) => ({
      key: name,
      name,
      entry: { name, transport: 'stdio', command: 'node', args: [], env: {} },
      ignored: [],
      sensitive: [],
    });
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [] },
      'GET /api/secrets': { secrets: [], missing: [] },
      'POST /api/import': {
        dryRun: true,
        shape: 'mcpServers',
        entries: [entry('a'), entry('b')],
        errors: [],
        created: [],
      },
      'POST /api/servers': (call: { body: unknown }) => {
        const { name } = call.body as { name: string };
        posted.push(name);
        return name === 'b' && refuse
          ? { status: 400, body: { error: { code: 'invalid_request', message: 'No.' } } }
          : { body: { server: server({ name }) } };
      },
    });
    renderApp('/servers/+new?tab=paste');
    fireEvent.change(await screen.findByRole('textbox', { name: 'A mcpServers block' }), {
      target: { value: '{"mcpServers":{"a":{"command":"node"},"b":{"command":"node"}}}' },
    });
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    await user.click(await screen.findByRole('button', { name: 'Save 2 servers' }));
    expect(await screen.findByText('Not every server was saved')).toBeInTheDocument();
    refuse = false;
    await user.click(await screen.findByRole('button', { name: 'Save 1 server' }));
    await waitFor(() => expect(posted).toEqual(['a', 'b', 'b']));
  });

  it('44, 45: Edit keeps what the JSON tab changed, and a cleared time limit goes back to the default', async () => {
    const user = userEvent.setup();
    const { calls } = fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server()] },
      'GET /api/secrets': { secrets: [], missing: [] },
      'GET /api/servers/files': detail,
      'PUT /api/servers/files': { server: server(), warnings: [] },
      'PATCH /api/servers/files': { server: server() },
    });
    renderApp('/servers/files/edit');
    await user.click(await screen.findByRole('tab', { name: 'JSON' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'files as JSON' }), {
      target: { value: JSON.stringify({ ...stored, disabledTools: ['write'] }) },
    });
    await user.click(screen.getByRole('tab', { name: 'Form' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(calls.find((call) => call.method === 'PUT')).toBeDefined());
    expect(calls.find((call) => call.method === 'PUT')!.body).toMatchObject({ disabledTools: ['write'] });
  });

  it('45: a cleared time limit goes back to the default', async () => {
    const user = userEvent.setup();
    const { calls } = fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server()] },
      'GET /api/secrets': { secrets: [], missing: [] },
      'GET /api/servers/files': detail,
      'PATCH /api/servers/files': { server: server() },
    });
    renderApp('/servers/files/edit');
    await user.click(await screen.findByRole('button', { name: /Advanced/ }));
    await user.clear(await screen.findByLabelText('Call timeout (ms)'));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(calls.find((call) => call.method === 'PATCH')).toBeDefined());
    expect(calls.find((call) => call.method === 'PATCH')!.body).toMatchObject({
      timeoutMs: null,
      startupTimeoutMs: 7000,
    });
  });

  it('12: settings changed elsewhere, or by a switch, leave the edits here alone', () => {
    const was = { port: '1', logRetentionDays: '30', extraPath: [] as string[] };
    const now = { ...was, port: '2' };
    const edited = { ...was, logRetentionDays: '7' };
    expect(rebaseForm(edited as never, was as never, now as never)).toEqual({
      port: '2',
      logRetentionDays: '7',
      extraPath: [],
    });
  });

  it('13: leaving the profile editor with changes asks first', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [server()] },
      'GET /api/profiles': { profiles: [] },
    });
    renderApp('/profiles/new');
    await user.type(await screen.findByLabelText('Name'), 'work');
    await user.click(screen.getByRole('link', { name: 'Cancel' }));
    expect(confirm).toHaveBeenCalled();
    expect(currentLocation()).toContain('/profiles/new');
    confirm.mockRestore();
  });
});

describe('secrets', () => {
  const SECRETS = {
    'GET /api/status': status(),
    'GET /api/servers': { servers: [] },
    'GET /api/secrets': {
      secrets: [
        { name: 'one', usedBy: ['a'] },
        { name: 'two', usedBy: ['b'] },
      ],
      missing: [],
    },
  };

  it('40, 41: the value never takes a saved login, and an existing name says it is replaced', async () => {
    const user = userEvent.setup();
    fakeApi(SECRETS);
    renderApp('/secrets');
    await user.click(await screen.findByRole('button', { name: 'New secret' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Value')).toHaveAttribute('autocomplete', 'new-password');
    expect(within(dialog).getByLabelText('Name')).toHaveAttribute('autocomplete', 'off');
    await user.type(within(dialog).getByLabelText('Name'), 'one');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('used by a. Saving replaces its value');
    expect(within(dialog).getByRole('button', { name: 'Replace secret' })).toBeInTheDocument();
  });

  it('42: "Delete it anyway" is asked again for each secret', async () => {
    const user = userEvent.setup();
    fakeApi(SECRETS);
    renderApp('/secrets');
    const open = async (index: number) => {
      await user.click((await screen.findAllByRole('button', { name: 'Delete' }))[index]!);
      return screen.findByRole('dialog');
    };
    let dialog = await open(0);
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    dialog = await open(1);
    expect(within(dialog).getByRole('checkbox')).not.toBeChecked();
    expect(within(dialog).getByRole('button', { name: 'Delete two' })).toBeDisabled();
  });
});

describe('the Tester', () => {
  it('Run pressed right after typing runs, whatever the check of the old text said (TR-068)', async () => {
    let checked = 0;
    const { calls } = fakeApi({
      ...TESTER,
      'GET /api/tools': {
        tools: [tool({ type: 'object', properties: { text: { type: 'string' } }, required: ['text'] })],
      },
      'POST /api/tools/files__write/validate': (call: { body: unknown }) => {
        checked += 1;
        return (call.body as { arguments: { text?: string } }).arguments.text
          ? { body: { result: 'valid' } }
          : {
              body: {
                result: 'invalid',
                problems: [{ path: ['text'], location: 'arguments.text', message: 'is required' }],
              },
            };
      },
    });
    renderApp('/tools?tab=try&tool=files__write');
    const text = await screen.findByLabelText(/^text/);
    await waitFor(() => expect(checked).toBe(1));
    // The empty form was refused; Run on it shows why and sends nothing.
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => expect(text).toHaveAttribute('aria-invalid', 'true'));
    expect(calls.some((call) => call.path.endsWith('/test'))).toBe(false);
    fireEvent.change(text, { target: { value: 'hi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() =>
      expect(calls.find((call) => call.path.endsWith('/test'))?.body).toMatchObject({
        arguments: { text: 'hi' },
      }),
    );
  });

  const schema = { type: 'object', properties: { tags: { type: 'array', items: { type: 'string' } } } };

  it('43: does not run while the JSON shown is not valid', async () => {
    const user = userEvent.setup();
    const { calls } = fakeApi({ ...TESTER, 'GET /api/tools': { tools: [tool(schema)] } });
    renderApp('/tools?tab=try&tool=files__write');
    await user.click(await screen.findByRole('switch', { name: 'Raw JSON' }));
    const editor = screen.getByRole('textbox', { name: 'Arguments (JSON)' });
    fireEvent.change(editor, { target: { value: '{"tags":["old"]}' } });
    fireEvent.change(editor, { target: { value: '{"tags":["new"' } });
    await user.click(screen.getByRole('button', { name: 'Run' }));
    expect(await screen.findByText(/Fix the JSON above first/)).toBeInTheDocument();
    expect(calls.some((call) => call.path.endsWith('/test'))).toBe(false);
    fireEvent.change(editor, { target: { value: '{"tags":["new"]}' } });
    await user.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() =>
      expect(calls.find((call) => call.path.endsWith('/test'))?.body).toMatchObject({
        arguments: { tags: ['new'] },
      }),
    );
  });

  it('59: a cleared text item is sent as an empty text', async () => {
    const user = userEvent.setup();
    const { calls } = fakeApi({ ...TESTER, 'GET /api/tools': { tools: [tool(schema)] } });
    renderApp('/tools?tab=try&tool=files__write');
    await user.click(await screen.findByRole('button', { name: 'Add item to tags' }));
    const item = screen.getByLabelText('tags item 1');
    await user.type(item, 'x');
    await user.clear(item);
    await user.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() =>
      expect(calls.find((call) => call.path.endsWith('/test'))?.body).toMatchObject({
        arguments: { tags: [''] },
      }),
    );
  });
});

describe('the shell', () => {
  it('35: a page that fails to draw leaves the sidebar, and another page works', async () => {
    const user = userEvent.setup();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [] },
      // A broken answer: no list of secrets.
      'GET /api/secrets': {},
      'GET /api/profiles': { profiles: [] },
    });
    renderApp('/secrets');
    expect(await screen.findByText('This page could not be shown')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Profiles' }));
    expect(await screen.findByRole('heading', { name: 'Profiles' })).toBeInTheDocument();
    quiet.mockRestore();
  });

  it('48: the Add page keeps its old address, and a server named "new" has its own page', async () => {
    fakeApi({ 'GET /api/status': status(), 'GET /api/servers': { servers: [] } });
    const first = renderApp('/servers/new?tab=paste');
    expect(await screen.findByRole('heading', { name: 'Add server' })).toBeInTheDocument();
    expect(currentLocation()).toContain('/servers/+new?tab=paste');
    first.unmount();
    const named = server({ name: 'new' });
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [named] },
      'GET /api/servers/new': { ...detail, server: named },
    });
    renderApp('/servers/new');
    expect(await screen.findByRole('heading', { name: 'new' })).toBeInTheDocument();
  });

  it('24: a server that becomes ready shows its uptime at once', () => {
    const client = createQueryClient();
    // Starting: no uptime yet.
    client.setQueryData(queryKeys.servers, { servers: [server({ uptimeSeconds: undefined })] });
    applyEvent(client, {
      type: 'server_status',
      data: { name: 'files', status: { state: 'ready', since: new Date(Date.now() - 5000).toISOString() } },
    } as GatewayEvent);
    const { servers } = client.getQueryData<{ servers: { uptimeSeconds?: number }[] }>(queryKeys.servers)!;
    expect(servers[0]!.uptimeSeconds).toBeGreaterThanOrEqual(5);
  });

  it('25: quick search opens empty each time and keeps the choice in view', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    const user = userEvent.setup();
    fakeApi({
      'GET /api/status': status(),
      'GET /api/servers': { servers: [] },
      'GET /api/tools': { tools: [] },
    });
    renderApp('/servers');
    const open = async () => {
      await user.click((await screen.findAllByRole('button', { name: /^Jump to a page/ }))[0]!);
      return screen.findByRole('combobox', { name: /Page, server/ });
    };
    const box = await open();
    await user.type(box, 'set');
    await user.clear(box);
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(scrolled).toHaveBeenCalled();
    await user.type(box, 'set');
    act(() => void fireEvent.keyDown(window, { key: 'k', ctrlKey: true }));
    await waitFor(() => expect(screen.queryByRole('combobox', { name: /Page, server/ })).toBeNull());
    expect(await open()).toHaveValue('');
  });
});

// Cards in the chat (MCP Apps pass-through): a client that shows cards sees each card server's
// card tools under their own names, reads the cards through MCPier, and its card can call the
// server's tools; a client that does not sees only the meta-tools.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { MODERN_PROTOCOL_VERSION, TOOLS_LIST_CACHE_HINT } from '@mcpier/core';
import { MCP_APP_MIME_TYPE, MCP_APPS_EXTENSION, toolUiOf, unproxyUiUri } from '@mcpier/shared';
import {
  CARD_HTML,
  CARD_URI,
  startCardServer,
  startStatelessServer,
  type CardFixture,
  type RunningFixture,
} from '@mcpier/test-fixtures';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  type TestGateway,
} from '../../../test/helpers/gateway.js';

type Mode = 'modern' | 'legacy';
const MODES: Mode[] = ['modern', 'legacy'];
const SHOWS_CARDS = { extensions: { [MCP_APPS_EXTENSION]: { mimeTypes: [MCP_APP_MIME_TYPE] } } };
const META = ['call_tool', 'execute', 'list_servers', 'search_tools'];

let t: TestGateway;
let board: CardFixture;
let other: CardFixture;
let plain: RunningFixture;
const open: Client[] = [];

beforeAll(async () => {
  board = await startCardServer({ name: 'board' });
  other = await startCardServer({ name: 'other' });
  plain = await startStatelessServer();
  t = await startTestGateway({
    timing: FAST_TIMING,
    config: {
      servers: [
        { name: 'board', transport: 'http', url: board.url },
        // Same tool names as `board`: the first server (by name) keeps them.
        { name: 'zboard', transport: 'http', url: other.url },
        { name: 'plain', transport: 'http', url: plain.url },
      ],
      profiles: [{ name: 'noboard', servers: ['plain'] }],
    } as never,
  });
  for (const name of ['board', 'zboard', 'plain']) await waitForStatus(t.gateway, name, 'ready');
  t.gateway.meta.refresh();
});

afterAll(async () => {
  await Promise.all(open.map((client) => client.close().catch(() => {})));
  await t.cleanup();
  await Promise.all([board.close(), other.close(), plain.close()]);
});

async function connect(
  mode: Mode,
  cards: boolean,
  path = '/mcp',
  extra: Record<string, unknown> = {},
): Promise<Client> {
  const client = new Client(
    { name: `cards-${mode}`, version: '1.0.0' },
    {
      capabilities: { ...(cards ? SHOWS_CARDS : {}), ...extra } as never,
      versionNegotiation: { mode: mode === 'modern' ? { pin: MODERN_PROTOCOL_VERSION } : 'legacy' } as never,
    },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(`${t.gateway.url}${path}`)));
  open.push(client);
  return client;
}

const textOf = (result: unknown) =>
  ((result as { content: { type: string; text?: string }[] }).content ?? [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n');

describe('upstream', () => {
  it('MCPier tells servers it can show cards', async () => {
    const result = await t.gateway.manager.callTool('board__client_caps', {});
    const caps = JSON.parse(textOf((result as { result: unknown }).result));
    expect(caps.extensions[MCP_APPS_EXTENSION].mimeTypes).toEqual([MCP_APP_MIME_TYPE]);
  });

  it('keeps the card extension when it forwards elicitation', async () => {
    const client = await connect('modern', false, '/mcp', { elicitation: { form: {} } });
    // A modern client declaring elicitation: MCPier restates its own capabilities upstream.
    await client.callTool({ name: 'call_tool', arguments: { name: 'board__client_caps', arguments: {} } });
    const last = board.seenCapabilities().at(-1) as {
      extensions?: Record<string, unknown>;
      elicitation?: unknown;
    };
    expect(last.elicitation).toEqual({ form: {} });
    expect(last.extensions?.[MCP_APPS_EXTENSION]).toBeDefined();
  });

  it('reads each tool’s card settings into the catalog', () => {
    const tools = t.gateway.manager.tools('board');
    expect(tools.find((tool) => tool.name === 'show_board')?.ui).toEqual({ resourceUri: CARD_URI });
    expect(tools.find((tool) => tool.name === 'move_card')?.ui).toEqual({ visibility: ['app'] });
    expect(tools.find((tool) => tool.name === 'plain_tool')?.ui).toBeUndefined();
    expect(t.gateway.manager.summary('board').cards).toBe(1);
    expect(t.gateway.manager.summary('plain').cards).toBeUndefined();
  });
});

describe('toolUiOf', () => {
  it('reads _meta.ui, the deprecated flat key, and ignores what is not a ui:// card', () => {
    expect(toolUiOf({ _meta: { ui: { resourceUri: 'ui://a/b', visibility: ['app', 'x'] } } })).toEqual({
      resourceUri: 'ui://a/b',
      visibility: ['app'],
    });
    expect(toolUiOf({ _meta: { 'ui/resourceUri': 'ui://a/b' } })).toEqual({ resourceUri: 'ui://a/b' });
    expect(toolUiOf({ _meta: { ui: { resourceUri: 'https://evil.example/x' } } })).toBeUndefined();
    expect(toolUiOf({})).toBeUndefined();
    expect(unproxyUiUri('ui://mcpier/board/board/view.html')).toEqual({
      server: 'board',
      uri: 'ui://board/view.html',
    });
    expect(unproxyUiUri('ui://board/view.html')).toBeUndefined();
  });
});

describe.each(MODES)('%s client', (mode) => {
  it('without the card extension: only the meta-tools, cached as before', async () => {
    const client = await connect(mode, false);
    expect(client.getServerCapabilities()).toEqual({ tools: { listChanged: false } });
    const listed = await client.listTools();
    expect(listed.tools.map((tool) => tool.name).sort()).toEqual(META);
    if (mode === 'modern') expect(listed).toMatchObject(TOOLS_LIST_CACHE_HINT);
    const resources = await client.listResources();
    expect(resources.resources).toEqual([]);
    await expect(client.readResource({ uri: `ui://mcpier/board/${CARD_URI.slice(5)}` })).rejects.toThrow();
    const direct = await client.callTool({ name: 'show_board', arguments: { project: 'x' } });
    expect(direct.isError).toBe(true);
    expect(textOf(direct)).toContain('board__show_board');
  });

  it('with the card extension: card tools and the tools the card may call', async () => {
    const client = await connect(mode, true);
    expect(client.getServerCapabilities()?.extensions?.[MCP_APPS_EXTENSION]).toBeDefined();
    const listed = await client.listTools();
    const byName = new Map(listed.tools.map((tool) => [tool.name, tool]));
    expect([...byName.keys()].sort()).toEqual(
      [...META, 'client_caps', 'draft_form', 'move_card', 'plain_tool', 'show_board'].sort(),
    );
    const show = byName.get('show_board')!;
    const uri = 'ui://mcpier/board/board/view.html';
    expect(show._meta).toEqual({ ui: { resourceUri: uri }, 'ui/resourceUri': uri });
    expect(show.inputSchema).toMatchObject({ properties: { project: { type: 'string' } } });
    expect(show.annotations?.readOnlyHint).toBe(true);
    // Tools that are not cards are for the card only; the model keeps using call_tool for them.
    expect(byName.get('plain_tool')!._meta).toEqual({ ui: { visibility: ['app'] } });
    expect(byName.get('move_card')!._meta).toEqual({ ui: { visibility: ['app'] } });
    // Only the model may call model_only: never offered to the card.
    expect(byName.has('model_only')).toBe(false);
    if (mode === 'modern') expect((listed as { ttlMs?: number }).ttlMs).toBe(60_000);

    const resources = await client.listResources();
    expect(resources.resources).toEqual([expect.objectContaining({ uri, mimeType: MCP_APP_MIME_TYPE })]);
    const read = await client.readResource({ uri });
    expect(read.contents).toEqual([
      {
        uri,
        mimeType: MCP_APP_MIME_TYPE,
        text: CARD_HTML,
        _meta: { ui: { csp: { connectDomains: ['https://api.example.com'] }, prefersBorder: true } },
      },
    ]);
    await expect(client.readResource({ uri: 'ui://mcpier/nope/x.html' })).rejects.toThrow();
    await expect(client.readResource({ uri: CARD_URI })).rejects.toThrow();
  });

  it('calls go through call_tool’s path and are logged under the full name', async () => {
    const client = await connect(mode, true);
    const shown = await client.callTool({ name: 'show_board', arguments: { project: 'apollo' } });
    expect(shown.structuredContent).toEqual({ project: 'apollo', columns: ['todo', 'done'] });
    const moved = await client.callTool({ name: 'move_card', arguments: { id: '7', to: 'done' } });
    expect(textOf(moved)).toBe('Moved 7 to done');
    const invalid = await client.callTool({ name: 'move_card', arguments: { id: 7 } });
    expect(invalid.isError).toBe(true);
    t.gateway.callLog!.flush();
    const calls = t.gateway.callLog!.listCalls({});
    expect(calls.calls.map((call) => call.tool)).toContain('board__move_card');
    // The card the client was shown is kept with the call; a call the card made has none.
    const card = 'ui://mcpier/board/board/view.html';
    expect(calls.calls.find((call) => call.tool === 'board__show_board')?.card).toBe(card);
    expect(calls.calls.find((call) => call.tool === 'board__move_card')?.card).toBeUndefined();
  });

  it('search_tools leaves out tools only a card may call', async () => {
    const client = await connect(mode, true);
    const found = await client.callTool({
      name: 'search_tools',
      arguments: { query: 'move card board', server: 'board', limit: 20 },
    });
    const names = (found.structuredContent as { results: { name: string }[] }).results.map((r) => r.name);
    expect(names).toContain('board__show_board');
    expect(names).not.toContain('board__move_card');
  });

  it('a profile without card servers lists only the meta-tools', async () => {
    const client = await connect(mode, true, '/mcp/p/noboard');
    const listed = await client.listTools();
    expect(listed.tools.map((tool) => tool.name).sort()).toEqual(META);
  });
});

describe('settings', () => {
  it('apps.enabled false turns the pass-through off for new connections', async () => {
    await t.gateway.config.update((draft) => {
      draft.settings.apps = { enabled: false };
    });
    try {
      const client = await connect('modern', true);
      expect(client.getServerCapabilities()?.extensions).toBeUndefined();
      const listed = await client.listTools();
      expect(listed.tools.map((tool) => tool.name).sort()).toEqual(META);
    } finally {
      await t.gateway.config.update((draft) => {
        delete draft.settings.apps;
      });
    }
  });
});

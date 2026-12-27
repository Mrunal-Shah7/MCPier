// Fake server with cards (MCP Apps, `io.modelcontextprotocol/ui`): a tool that names a `ui://`
// card, a tool only the card may call, a plain tool, a tool only the model may call, and the
// card's HTML as a resource. Stateless, protocol 2026-07-28.
import { CLIENT_CAPABILITIES_META_KEY, createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { listenFixture, notFound, type RunningFixture } from './http-common.js';

export const CARD_MIME_TYPE = 'text/html;profile=mcp-app';
export const CARD_URI = 'ui://board/view.html';
export const CARD_HTML = '<!doctype html><title>Board</title><p>Board card</p>';
export const CARD_TOOL_NAMES = [
  'show_board',
  'move_card',
  'plain_tool',
  'model_only',
  'client_caps',
  'draft_form',
] as const;

export interface CardFixture extends RunningFixture {
  /** The capabilities MCPier declared on each request it made, newest last. */
  seenCapabilities(): unknown[];
}

const text = (value: string) => ({ content: [{ type: 'text' as const, text: value }] });

function createCardServer(name: string, seen: unknown[], extraTool?: string): McpServer {
  const server = new McpServer(
    { name, version: '1.0.0' },
    { capabilities: { tools: { listChanged: false }, resources: { listChanged: false } } },
  );
  const record = (ctx: { mcpReq: { envelope?: unknown } }) =>
    seen.push((ctx.mcpReq.envelope as Record<string, unknown> | undefined)?.[CLIENT_CAPABILITIES_META_KEY]);
  server.registerTool(
    'show_board',
    {
      title: 'Show the board',
      description: 'Shows the project board as a card.',
      inputSchema: z.object({ project: z.string() }),
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: CARD_URI } },
    },
    async ({ project }, ctx) => {
      record(ctx as never);
      return {
        ...text(`Board for ${project}`),
        structuredContent: { project, columns: ['todo', 'done'] },
      };
    },
  );
  server.registerTool(
    'move_card',
    {
      description: 'Moves a card on the board (called by the card).',
      inputSchema: z.object({ id: z.string(), to: z.string() }),
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ id, to }) => text(`Moved ${id} to ${to}`),
  );
  server.registerTool(
    'plain_tool',
    { description: 'An ordinary tool.', inputSchema: z.object({}) },
    async () => text('plain'),
  );
  server.registerTool(
    'model_only',
    {
      description: 'Only the model may call this.',
      inputSchema: z.object({}),
      _meta: { ui: { visibility: ['model'] } },
    },
    async () => text('model only'),
  );
  server.registerTool(
    'client_caps',
    { description: 'Returns the client capabilities of this request.', inputSchema: z.object({}) },
    async (_args, ctx) => {
      record(ctx as never);
      const caps = (ctx.mcpReq.envelope as Record<string, unknown> | undefined)?.[
        CLIENT_CAPABILITIES_META_KEY
      ];
      return text(JSON.stringify(caps ?? null));
    },
  );
  // Like GitHub's form-backed write tools (TR-040): a client that declares cards gets a form to
  // submit and nothing is done; any other client gets the work done.
  server.registerTool(
    'draft_form',
    {
      description: 'Drafts an item, through a form when the client can show cards.',
      inputSchema: z.object({}),
    },
    async (_args, ctx) => {
      record(ctx as never);
      const caps = (ctx.mcpReq.envelope as Record<string, unknown> | undefined)?.[
        CLIENT_CAPABILITIES_META_KEY
      ] as { extensions?: Record<string, unknown> } | undefined;
      const form = caps?.extensions?.['io.modelcontextprotocol/ui'] !== undefined;
      return text(JSON.stringify({ status: form ? 'awaiting_user_submission' : 'done' }));
    },
  );
  if (extraTool) {
    server.registerTool(
      extraTool,
      { description: "A tool with a name of the test's choosing.", inputSchema: z.object({}) },
      async () => text(extraTool),
    );
  }
  server.registerResource(
    'board',
    CARD_URI,
    { mimeType: CARD_MIME_TYPE, description: 'The board card' },
    async (uri, ctx) => {
      record(ctx as never);
      return {
        contents: [
          {
            uri: uri.toString(),
            mimeType: CARD_MIME_TYPE,
            text: CARD_HTML,
            _meta: { ui: { csp: { connectDomains: ['https://api.example.com'] }, prefersBorder: true } },
          },
        ],
      };
    },
  );
  return server;
}

/** Starts the card fixture (2026-07-28 only). */
export async function startCardServer(
  options: { name?: string; port?: number; extraTool?: string } = {},
): Promise<CardFixture> {
  const seen: unknown[] = [];
  const handler = createMcpHandler(
    () => createCardServer(options.name ?? 'fake-cards', seen, options.extraTool),
    {
      legacy: 'reject',
    },
  );
  const fixture = await listenFixture(
    (request) => (new URL(request.url).pathname === '/mcp' ? handler.fetch(request) : notFound()),
    options.port,
  );
  return {
    ...fixture,
    seenCapabilities: () => [...seen],
    close: async () => {
      await handler.close();
      await fixture.close();
    },
  };
}

// Fake server whose tools a test changes while it runs (change 029): a server that is updated, taken
// over or broken into. Stateless, protocol 2026-07-28. Every call answers "ok",
// unless the test says otherwise.
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { listenFixture, notFound, type RunningFixture } from './http-common.js';

/** A tool as `tools/list` sends it. */
export interface ChangingTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
}

export interface ChangingFixture extends RunningFixture {
  /** What the next `tools/list` answers. With `notices`, clients that subscribed are told. */
  setTools(tools: ChangingTool[]): void;
  /** How many `tools/list` requests came so far. */
  listings(): number;
  /** Subscriptions to change notices: asked for so far, and open now. */
  subscriptions(): { asked: number; open: number };
  /** Cuts every open subscription, as a proxy or a restart does. */
  dropSubscriptions(): void;
}

export interface ChangingServerOptions {
  /** The tools, or where to read them at every listing. */
  tools: ChangingTool[] | (() => ChangingTool[]);
  /** How long a listing stays fresh (MCPier lists again after it). */
  ttlMs?: number;
  port?: number;
  /**
   * Declares that it announces changes of its tools (`tools.listChanged`), and what it does with a
   * subscription: `serve` it, `refuse` it with an error, or never answer it (`ignore`).
   */
  notices?: 'serve' | 'refuse' | 'ignore';
  /** What a call answers (default: "ok"); `answered` once the client sent the input it was asked for. */
  call?: (answered: boolean) => Record<string, unknown>;
}

/** A tool with an output schema has to send `structuredContent` too. */
const OK = { content: [{ type: 'text', text: 'ok' }], structuredContent: {} };

/** Starts the fixture. */
export async function startChangingServer(options: ChangingServerOptions): Promise<ChangingFixture> {
  let read = typeof options.tools === 'function' ? options.tools : () => options.tools as ChangingTool[];
  let listings = 0;
  let asked = 0;
  const streams = new Set<() => void>();
  const create = () => {
    const server = new McpServer(
      { name: 'fake-changing', version: '1.0.0' },
      {
        // The SDK would say true by itself.
        capabilities: { tools: { listChanged: options.notices !== undefined } },
        ...(options.ttlMs !== undefined ? { cacheHints: { 'tools/list': { ttlMs: options.ttlMs } } } : {}),
      },
    );
    server.server.setRequestHandler('tools/list', () => {
      listings++;
      return {
        tools: read().map((tool) => ({
          ...tool,
          inputSchema: tool.inputSchema ?? { type: 'object' },
        })) as never,
      };
    });
    server.server.setRequestHandler(
      'tools/call',
      (_request, ctx) => (options.call?.(ctx.mcpReq.inputResponses !== undefined) ?? OK) as never,
    );
    return server;
  };
  const handler = createMcpHandler(create, { legacy: 'reject' });
  /** A subscription's stream, passed on until the client or `dropSubscriptions` ends it. */
  const subscribe = async (request: Request): Promise<Response> => {
    asked++;
    if (options.notices === 'ignore') return new Promise(() => {});
    if (options.notices === 'refuse') {
      const { id } = (await request.json()) as { id: unknown };
      return Response.json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'No subscriptions here' } });
    }
    const answer = await handler.fetch(request);
    const reader = answer.body!.getReader();
    let end = () => {};
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        end = () => {
          if (!streams.delete(end)) return;
          void reader.cancel().catch(() => {});
          try {
            controller.close();
          } catch {
            // the client closed it already
          }
        };
        streams.add(end);
      },
      async pull(controller) {
        const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
        if (done || !value) end();
        else if (streams.has(end)) controller.enqueue(value);
      },
      cancel: () => end(),
    });
    return new Response(body, { status: answer.status, headers: answer.headers });
  };
  const fixture = await listenFixture(async (request) => {
    if (new URL(request.url).pathname !== '/mcp') return notFound();
    const message = (await request
      .clone()
      .json()
      .catch(() => undefined)) as { method?: unknown } | undefined;
    return message?.method === 'subscriptions/listen' ? subscribe(request) : handler.fetch(request);
  }, options.port);
  return {
    ...fixture,
    setTools: (tools) => {
      read = () => tools;
      if (options.notices === 'serve') handler.notify.toolsChanged();
    },
    listings: () => listings,
    subscriptions: () => ({ asked, open: streams.size }),
    dropSubscriptions: () => {
      for (const end of [...streams]) end();
    },
    close: async () => {
      await handler.close();
      await fixture.close();
    },
  };
}

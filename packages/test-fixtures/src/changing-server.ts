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
  /** What the next `tools/list` answers. */
  setTools(tools: ChangingTool[]): void;
}

export interface ChangingServerOptions {
  /** The tools, or where to read them at every listing. */
  tools: ChangingTool[] | (() => ChangingTool[]);
  /** How long a listing stays fresh (MCPier lists again after it). */
  ttlMs?: number;
  port?: number;
  /** What a call answers (default: "ok"); `answered` once the client sent the input it was asked for. */
  call?: (answered: boolean) => Record<string, unknown>;
}

/** A tool with an output schema has to send `structuredContent` too. */
const OK = { content: [{ type: 'text', text: 'ok' }], structuredContent: {} };

/** Starts the fixture. */
export async function startChangingServer(options: ChangingServerOptions): Promise<ChangingFixture> {
  let read = typeof options.tools === 'function' ? options.tools : () => options.tools as ChangingTool[];
  const create = () => {
    const server = new McpServer(
      { name: 'fake-changing', version: '1.0.0' },
      {
        capabilities: { tools: {} },
        ...(options.ttlMs !== undefined ? { cacheHints: { 'tools/list': { ttlMs: options.ttlMs } } } : {}),
      },
    );
    server.server.setRequestHandler('tools/list', () => ({
      tools: read().map((tool) => ({
        ...tool,
        inputSchema: tool.inputSchema ?? { type: 'object' },
      })) as never,
    }));
    server.server.setRequestHandler(
      'tools/call',
      (_request, ctx) => (options.call?.(ctx.mcpReq.inputResponses !== undefined) ?? OK) as never,
    );
    return server;
  };
  const handler = createMcpHandler(create, { legacy: 'reject' });
  const fixture = await listenFixture(
    (request) => (new URL(request.url).pathname === '/mcp' ? handler.fetch(request) : notFound()),
    options.port,
  );
  return {
    ...fixture,
    setTools: (tools) => {
      read = () => tools;
    },
    close: async () => {
      await handler.close();
      await fixture.close();
    },
  };
}

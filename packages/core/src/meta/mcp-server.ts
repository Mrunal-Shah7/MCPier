// The MCP server clients talk to on /mcp: the meta-tools over the shared meta-tool functions.
// One factory serves both eras; only how the caller is read differs. Which tools it offers follows
// `codeMode.exposure` (Sprint 9): `classic` is exactly 1.2.0's three, `code` swaps call_tool for
// execute, `both` offers all four.
import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  McpServer,
  ProtocolError,
  ProtocolErrorCode,
  ResourceNotFoundError,
  type RegisteredTool,
  type ServerContext,
} from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  appsEnabled,
  clientShowsApps,
  MCP_APP_MIME_TYPE,
  MCP_APPS_EXTENSION,
  CODE_MODE_LIMITS,
  codeModeSettings,
  DEFAULT_PROFILE,
  exposedMetaTools,
  type CodeModeExposure,
} from '@mcpier/shared';
import { runExecute } from './execute.js';
import { CardReadError, cardResources, passThroughTools, readCard, type PassThrough } from './apps.js';
import type { Logger } from '../logger.js';
import {
  callTool,
  listServers,
  runCallTool,
  searchTools,
  SEARCH_LIMIT_DEFAULT,
  SEARCH_LIMIT_MAX,
  type Caller,
  type ElicitFormParams,
  type MetaToolContext,
} from './meta-tools.js';

/** Told to the model in `server/discover` and the legacy `initialize` result. Under 600 characters. */
export const MCP_INSTRUCTIONS =
  'MCPier connects you to the MCP servers this user has set up, through three tools. ' +
  'First call list_servers to see what is connected and whether each server is working. ' +
  'Then call search_tools with a few words about the task to find a tool; each match has its full name ' +
  '(server__tool) and input schema. Then call call_tool with that name and arguments that match the schema. ' +
  'If a server needs sign-in or is not working, tell the user to fix it in MCPier.';

/** Code mode (`code`): search, then one script. Under 800 characters. */
export const CODE_INSTRUCTIONS =
  'MCPier connects you to the MCP servers this user has set up. First call list_servers to see what is ' +
  'connected and whether each server is working. Then call search_tools with a few words about the task; each ' +
  'match has its full name (server__tool) and a TypeScript signature. Then call execute with a short script ' +
  'that calls those tools (await tools.server__tool({ … })) and returns only what you need. ' +
  'If a server needs sign-in or is not working, tell the user to fix it in MCPier.';

/** Both (`both`): when to use which. Under 800 characters. */
export const BOTH_INSTRUCTIONS =
  'MCPier connects you to the MCP servers this user has set up. First call list_servers to see what is ' +
  'connected and whether each server is working. Then call search_tools with a few words about the task; each ' +
  'match has its full name (server__tool), input schema and a TypeScript signature. For a single call, or a ' +
  'tool that needs input from the user, use call_tool. For several calls, or calls whose results need ' +
  'filtering, use execute with a short script that calls the tools and returns only what you need. ' +
  'If a server needs sign-in or is not working, tell the user to fix it in MCPier.';

/** The instructions for an exposure (`classic`: 1.2.0's). */
export const INSTRUCTIONS: Record<CodeModeExposure, string> = {
  classic: MCP_INSTRUCTIONS,
  code: CODE_INSTRUCTIONS,
  both: BOTH_INSTRUCTIONS,
};

/** How `execute` is described to the model. */
export const EXECUTE_DESCRIPTION =
  'Runs a short JavaScript or TypeScript script that calls tools found with search_tools, and returns ' +
  'only what the script returns. Write the body of an async function (await works; return gives the result), ' +
  'or one async () => { … } function. Inside: tools.server__tool(args) for each tool (tools["name"] when the ' +
  'name has a hyphen), each returning its structured result, or its text parsed as JSON when it is JSON, else ' +
  'the text; mcp.call(name, args); mcp.search(query, { limit, server }); mcp.listServers(); console.log. For a ' +
  'server with several accounts, add { account } after the arguments: tools.server__tool(args, { account: "work" }). A ' +
  'failing call throws a ToolError with name, code and message, which you can catch. No network, files or ' +
  `modules. Limits: ${CODE_MODE_LIMITS.timeoutMs / 1000} seconds, ${CODE_MODE_LIMITS.memoryBytes / 1024 / 1024} MB, ` +
  'and a limited number of tool calls per script. A tool that needs input from the user cannot run in a ' +
  'script: use call_tool for it.';

/** `tools/list` changes only with the exposure setting, so clients may cache it for a day. */
export const TOOLS_LIST_CACHE_HINT = { ttlMs: 86_400_000, cacheScope: 'public' } as const;

/**
 * With cards passed through, the list follows the servers' own tools, so it is fresh for a
 * minute only, and only for this client (it depends on the client showing cards).
 */
export const CARD_TOOLS_LIST_TTL_MS = 60_000;

/** Every meta-tool name, never taken by a passed-through tool. */
const META_TOOL_NAMES: ReadonlySet<string> = new Set([
  'list_servers',
  'search_tools',
  'call_tool',
  'execute',
]);

export type McpEra = 'modern' | 'legacy';

export interface MetaServerOptions {
  meta: MetaToolContext;
  era: McpEra;
  version: string;
  logger: Logger;
  /** A named profile (`/mcp/p/<name>`); absent for the default profile. */
  profile?: string;
}

const statusEnum = z.enum(['starting', 'ready', 'needs_auth', 'error', 'crashed', 'stopped']);

const listServersOutput = z.looseObject({
  servers: z.array(
    z.looseObject({
      name: z.string(),
      description: z.string().optional(),
      status: statusEnum,
      detail: z.string().optional(),
      tools: z.number().int(),
      // `accounts` and `defaultAccount` (a server with several accounts) pass as extra keys, so
      // the declared shape stays 1.2.0's.
    }),
  ),
});

const searchToolsOutput = z.looseObject({
  query: z.string(),
  results: z.array(
    z.looseObject({
      name: z.string(),
      server: z.string(),
      title: z.string().optional(),
      description: z.string().optional(),
      inputSchema: z.record(z.string(), z.unknown()),
      inputSchemaOutlined: z.boolean().optional(),
      readOnlyHint: z.boolean().optional(),
      destructiveHint: z.boolean().optional(),
      available: z.boolean(),
      serverStatus: statusEnum.optional(),
    }),
  ),
});

/** In code mode a match carries its signature, and (`code`) no input schema. */
const searchToolsOutputCode = z.looseObject({
  query: z.string(),
  results: z.array(
    z.looseObject({
      name: z.string(),
      server: z.string(),
      title: z.string().optional(),
      description: z.string().optional(),
      inputSchema: z.record(z.string(), z.unknown()).optional(),
      inputSchemaOutlined: z.boolean().optional(),
      signature: z.string(),
      readOnlyHint: z.boolean().optional(),
      destructiveHint: z.boolean().optional(),
      available: z.boolean(),
      serverStatus: statusEnum.optional(),
    }),
  ),
});

const executeOutput = z.looseObject({
  result: z.unknown(),
  logs: z.array(z.string()),
  toolCalls: z.array(
    z.looseObject({
      name: z.string(),
      outcome: z.string(),
      durationMs: z.number(),
      callId: z.number().optional(),
    }),
  ),
  truncated: z.boolean(),
  error: z
    .looseObject({
      name: z.string(),
      message: z.string(),
      line: z.number().optional(),
      column: z.number().optional(),
    })
    .optional(),
});

function callerOf(server: McpServer, ctx: ServerContext, era: McpEra, profile?: string): Caller {
  const request = ctx.mcpReq;
  const envelope = (request.envelope ?? {}) as Record<string, unknown>;
  const info = (era === 'modern' ? envelope[CLIENT_INFO_META_KEY] : server.server.getClientVersion()) as
    { name?: unknown; version?: unknown } | undefined;
  const capabilities = envelope[CLIENT_CAPABILITIES_META_KEY] as { elicitation?: unknown } | undefined;
  const elicitation =
    era === 'modern' && capabilities?.elicitation && typeof capabilities.elicitation === 'object'
      ? (capabilities.elicitation as Record<string, unknown>)
      : undefined;
  const requestState = request.requestState<string>();
  // A legacy client that declared elicitation is asked over its session (MCPier's approval
  // question only; upstream questions are never pushed).
  const legacyElicits = era === 'legacy' && server.server.getClientCapabilities()?.elicitation !== undefined;
  return {
    ...(legacyElicits
      ? {
          elicit: async (params: ElicitFormParams) => {
            const answer = await request.elicitInput(params as never, { signal: request.signal });
            return answer as { action: string; content?: Record<string, unknown> };
          },
        }
      : {}),
    era,
    client: {
      ...(typeof info?.name === 'string' ? { name: info.name } : {}),
      ...(typeof info?.version === 'string' ? { version: info.version } : {}),
    },
    ...(profile ? { profile } : {}),
    meta: (request._meta ?? {}) as Record<string, unknown>,
    signal: request.signal,
    ...(elicitation ? { elicitation } : {}),
    ...(request.inputResponses ? { inputResponses: request.inputResponses as Record<string, unknown> } : {}),
    ...(typeof requestState === 'string' ? { requestState } : {}),
  };
}

const internalError = (tool: string) => ({
  content: [
    {
      type: 'text' as const,
      text: `MCPier hit an internal error while running ${tool}. The details are in MCPier's gateway log.`,
    },
  ],
  isError: true,
});

const synced = new WeakMap<McpServer, () => void>();

/**
 * Brings a long-lived server (a legacy session's) in line with the exposure setting, so a change
 * applies to its next request: hidden tools are removed (a call to one then answers like a tool
 * that does not exist), shown ones registered. The SDK tells a listening client the list changed.
 */
export function syncExposure(server: McpServer): void {
  synced.get(server)?.();
}

/** A fresh MCP server offering the meta-tools of the exposure in force now. */
export function createMetaServer({ meta, era, version, logger, profile }: MetaServerOptions): McpServer {
  const named = profile && profile !== DEFAULT_PROFILE ? profile : undefined;
  const exposure = () => codeModeSettings(meta.settings()).exposure;
  // Cards (MCP Apps): read when the server is made, so a legacy session keeps what it was opened
  // with; a change applies to new sessions and every 2026 request.
  const cards = appsEnabled(meta.settings());
  const server = new McpServer(
    // Only the title names the profile; the name, version and capabilities stay.
    { name: 'mcpier', title: named ? `MCPier · ${named}` : 'MCPier', version },
    {
      instructions: INSTRUCTIONS[exposure()],
      capabilities: {
        tools: { listChanged: false },
        ...(cards
          ? {
              resources: { listChanged: false },
              extensions: { [MCP_APPS_EXTENSION]: { mimeTypes: [MCP_APP_MIME_TYPE] } },
            }
          : {}),
      },
      cacheHints: { 'tools/list': TOOLS_LIST_CACHE_HINT },
      // Legacy clients cannot answer input_required; call_tool tells them so itself.
      inputRequired: { legacyShim: false },
    },
  );

  /** A server has more accounts than its own: call_tool offers `account`. */
  const withAccounts = () => meta.manager.hasAccounts();

  /** A tool handler never throws: anything unexpected becomes an error result. */
  const guarded =
    <A>(tool: string, run: (args: A, ctx: ServerContext) => unknown) =>
    async (args: A, ctx: ServerContext) => {
      try {
        return await run(args, ctx);
      } catch (error) {
        logger.error({ tool, err: { message: (error as Error)?.message } }, 'Meta-tool failed unexpectedly');
        return internalError(tool);
      }
    };

  const register: Record<string, (mode: CodeModeExposure) => RegisteredTool> = {
    list_servers: () =>
      server.registerTool(
        'list_servers',
        {
          title: 'List connected servers',
          description:
            'Lists the MCP servers connected through MCPier, with what each is for, whether it is working, and how many tools it has. Call this first.',
          inputSchema: z.object({}),
          outputSchema: listServersOutput,
          annotations: { readOnlyHint: true, openWorldHint: false },
        },
        guarded('list_servers', () => listServers(meta, named ? { profile: named } : undefined)) as never,
      ),
    search_tools: (mode) =>
      server.registerTool(
        'search_tools',
        {
          title: 'Search tools',
          description:
            mode === 'classic'
              ? 'Finds tools across every connected server. Give a few words about what you want to do. ' +
                'Each match has the full tool name to pass to call_tool and its input schema.'
              : 'Finds tools across every connected server. Give a few words about what you want to do. ' +
                `Each match has the full tool name${mode === 'both' ? ', its input schema for call_tool,' : ''} and its TypeScript signature for execute.`,
          inputSchema: z.object({
            query: z.string().default('').describe('What you want to do, in a few words'),
            limit: z
              .number()
              .int()
              .min(1)
              .max(SEARCH_LIMIT_MAX)
              .default(SEARCH_LIMIT_DEFAULT)
              .describe(`How many matches to return (1-${SEARCH_LIMIT_MAX})`),
            server: z.string().optional().describe('Only search this server (a name from list_servers)'),
          }),
          outputSchema: mode === 'classic' ? searchToolsOutput : searchToolsOutputCode,
          annotations: { readOnlyHint: true, openWorldHint: false },
        },
        guarded('search_tools', (args: { query: string; limit: number; server?: string }, ctx) =>
          searchTools(meta, args, callerOf(server, ctx, era, named)),
        ) as never,
      ),
    call_tool: () =>
      // `account` is offered only while a server has more than one account, so a setup without
      // any lists call_tool exactly as before (classic stays 1.2.0's).
      server.registerTool(
        'call_tool',
        withAccounts()
          ? {
              title: 'Call a tool',
              description:
                'Runs a tool found with search_tools. Pass its full name (server__tool) and arguments matching its input schema. ' +
                'For a server with several accounts (list_servers shows them), pass "account" to choose one; without it the default account is used.',
              inputSchema: z.object({
                name: z.string().describe('Full tool name from search_tools, like server__tool'),
                arguments: z.record(z.string(), z.unknown()).optional().describe('Arguments for the tool'),
                account: z
                  .string()
                  .optional()
                  .describe(
                    "Which of the server's accounts to use (from list_servers); default: its default account",
                  ),
              }),
              annotations: { readOnlyHint: false, openWorldHint: true },
            }
          : {
              title: 'Call a tool',
              description:
                'Runs a tool found with search_tools. Pass its full name (server__tool) and arguments matching its input schema.',
              inputSchema: z.object({
                name: z.string().describe('Full tool name from search_tools, like server__tool'),
                arguments: z.record(z.string(), z.unknown()).optional().describe('Arguments for the tool'),
              }),
              annotations: { readOnlyHint: false, openWorldHint: true },
            },
        guarded(
          'call_tool',
          (args: { name: string; arguments?: Record<string, unknown>; account?: string }, ctx) =>
            callTool(meta, args, callerOf(server, ctx, era, named)),
        ) as never,
      ),
    execute: () =>
      server.registerTool(
        'execute',
        {
          title: 'Run a script',
          description: EXECUTE_DESCRIPTION,
          inputSchema: z.object({
            code: z
              .string()
              .max(CODE_MODE_LIMITS.codeBytes)
              .describe('The script: the body of an async function, or one async () => { … } function'),
          }),
          outputSchema: executeOutput,
          annotations: { readOnlyHint: false, openWorldHint: true },
        },
        guarded('execute', async (args: { code: string }, ctx) => {
          if (!meta.sandbox) return internalError('execute');
          return (await runExecute(meta, meta.sandbox, args, callerOf(server, ctx, era, named))).result;
        }) as never,
      ),
  };

  // What is registered now, for which exposure (search_tools' shape depends on it), and whether
  // call_tool offered `account` (it does while a server has several accounts).
  const registered = new Map<string, { tool: RegisteredTool; mode: CodeModeExposure; accounts: boolean }>();
  const apply = () => {
    const mode = exposure();
    const wanted = exposedMetaTools(mode);
    const accounts = withAccounts();
    for (const [name, entry] of registered) {
      const stale =
        !wanted.includes(name) ||
        (name === 'search_tools' && (entry.mode === 'classic') !== (mode === 'classic')) ||
        (name === 'call_tool' && entry.accounts !== accounts);
      if (stale) {
        entry.tool.remove();
        registered.delete(name);
      }
    }
    for (const name of wanted) {
      if (!registered.has(name)) registered.set(name, { tool: register[name]!(mode), mode, accounts });
    }
  };
  // Passed-through tools (cards): registered so tools/call finds them, listed only to clients
  // that show cards (the tools/list handler below).
  let passThrough: PassThrough = passThroughTools(meta, named, META_TOOL_NAMES);
  const passed = new Map<string, { tool: RegisteredTool; fullName: string }>();
  const syncPassThrough = () => {
    passThrough = cards ? passThroughTools(meta, named, META_TOOL_NAMES) : { tools: [], servers: new Set() };
    const wanted = new Map(passThrough.tools.map((tool) => [tool.name, tool]));
    for (const [name, entry] of passed) {
      if (wanted.get(name)?.fullName !== entry.fullName) {
        entry.tool.remove();
        passed.delete(name);
      }
    }
    for (const tool of passThrough.tools) {
      if (passed.has(tool.name)) continue;
      const fullName = tool.fullName;
      const registered = server.registerTool(
        tool.name,
        // The real schema is listed by tools/list below; call_tool's path checks the arguments.
        { inputSchema: z.looseObject({}) },
        guarded(tool.name, (args: Record<string, unknown>, ctx) => {
          if (!showsCards(ctx)) {
            return {
              content: [
                {
                  type: 'text' as const,
                  text: `Use call_tool with the name "${fullName}" to run this tool.`,
                },
              ],
              isError: true,
            };
          }
          const card = tool.resourceUri;
          return runCallTool(
            meta,
            { name: fullName, arguments: args },
            callerOf(server, ctx, era, named),
            card ? { card } : {},
          ).then((run) => run.result);
        }) as never,
      );
      passed.set(tool.name, { tool: registered, fullName });
    }
  };

  /** Whether the client of this request shows cards (MCP Apps). */
  const showsCards = (ctx: ServerContext): boolean => {
    const capabilities =
      era === 'modern'
        ? (ctx.mcpReq.envelope as Record<string, unknown> | undefined)?.[CLIENT_CAPABILITIES_META_KEY]
        : server.server.getClientCapabilities();
    return clientShowsApps(capabilities);
  };

  const sync = () => {
    apply();
    syncPassThrough();
  };
  sync();
  synced.set(server, sync);

  // tools/list: the meta-tools, plus the passed-through tools for a client that shows cards.
  type Handler = (request: unknown, ctx: ServerContext) => Promise<Record<string, unknown>>;
  const protocol = server.server as unknown as { _getRequestHandler(method: string): Handler | undefined };
  const listMetaTools = protocol._getRequestHandler('tools/list')!;
  server.server.setRequestHandler('tools/list', async (request, ctx) => {
    const result = await listMetaTools(request, ctx);
    const listed = (result.tools as { name: string }[]).filter((tool) => META_TOOL_NAMES.has(tool.name));
    const shows = showsCards(ctx);
    // Says in the gateway log whether a client can show cards and how many card tools it got,
    // which is the first thing to check when a card does not appear.
    const client = callerOf(server, ctx, era, named).client;
    logger.info(
      {
        client: client.name ?? 'unknown',
        era,
        ...(named ? { profile: named } : {}),
        showsCards: shows,
        cardServers: [...passThrough.servers],
        passedThrough: shows ? passThrough.tools.length : 0,
      },
      'MCP client listed tools',
    );
    // While accounts exist, call_tool's schema follows them: fresh for a minute, not a day.
    const accountHint =
      era === 'modern' && withAccounts() ? { ttlMs: CARD_TOOLS_LIST_TTL_MS, cacheScope: 'private' } : {};
    if (passThrough.tools.length === 0 || !shows)
      return { ...result, tools: listed, ...accountHint } as never;
    return {
      ...result,
      tools: [...listed, ...passThrough.tools.map((tool) => tool.definition)],
      ...(era === 'modern' ? { ttlMs: CARD_TOOLS_LIST_TTL_MS, cacheScope: 'private' } : {}),
    } as never;
  });

  if (cards) {
    // The card capabilities are told only to a client that shows cards, so every other client
    // sees exactly the capabilities it always did. (The client's capabilities are known by then:
    // from `initialize` on 2025 sessions, from the request's envelope on 2026 requests.)
    const declared = server.server.getCapabilities.bind(server.server);
    server.server.getCapabilities = () => {
      const capabilities = declared();
      if (clientShowsApps(server.server.getClientCapabilities())) return capabilities;
      const { resources: _resources, extensions: _extensions, ...rest } = capabilities;
      return rest;
    };
    server.server.setRequestHandler('resources/list', (_request, ctx) => ({
      resources: showsCards(ctx) ? cardResources(passThrough) : [],
    }));
    server.server.setRequestHandler('resources/templates/list', () => ({ resourceTemplates: [] }));
    server.server.setRequestHandler('resources/read', async (request, ctx) => {
      const uri = request.params.uri;
      if (!showsCards(ctx)) throw new ResourceNotFoundError(uri);
      try {
        return (await readCard(meta, passThrough, uri, ctx.mcpReq.signal)) as never;
      } catch (error) {
        if (error instanceof CardReadError) {
          if (error.kind === 'not_found') throw new ResourceNotFoundError(uri);
          throw new ProtocolError(ProtocolErrorCode.InternalError, error.message);
        }
        logger.error({ err: { message: (error as Error)?.message } }, 'Reading a card failed unexpectedly');
        throw new ProtocolError(
          ProtocolErrorCode.InternalError,
          'MCPier hit an internal error while reading a card.',
        );
      }
    });
  }
  return server;
}

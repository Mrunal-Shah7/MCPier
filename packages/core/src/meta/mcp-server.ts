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
import {
  SkillsExtension,
  SKILLS_EXTENSION_ID,
  type SkillSource,
} from '@modelcontextprotocol/server/ext/skills';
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
  isMetaTextName,
  META_TEXT_NAMES,
  type CodeModeExposure,
  type MetaTextName,
  type MetaTextsResponse,
} from '@mcpier/shared';
import { runExecute } from './execute.js';
import { OWN_SKILLS_FIXED_TEXT, ownText, SKILLS_FIXED_TEXT, textInUse } from './meta-texts.js';
import { loadSkill, readNativeSkill, SkillReadError, type LoadSkillInput } from './load-skill.js';
import { nativeEntry, NATIVE_SKILLS_BASE, parseNativeUri, SKILL_MANIFEST } from '../skills/entries.js';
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

/**
 * `tools/list` changes only with settings (Code mode, an edited description), so clients may cache it
 * for a day.
 */
export const TOOLS_LIST_CACHE_HINT = { ttlMs: 86_400_000, cacheScope: 'public' } as const;

/**
 * With cards passed through, the list follows the servers' own tools, so it is fresh for a
 * minute only, and only for this client (it depends on the client showing cards).
 */
export const CARD_TOOLS_LIST_TTL_MS = 60_000;

/** The meta-tools every client may see. */
const META_TOOL_NAMES: ReadonlySet<string> = new Set([
  'list_servers',
  'search_tools',
  'call_tool',
  'execute',
]);
const WITH_LOAD_SKILL: ReadonlySet<string> = new Set([...META_TOOL_NAMES, 'load_skill']);
/** The names no passed-through tool may take: `load_skill` is one only while it is listed. */
const metaToolNames = (skillsOnOffer: boolean) => (skillsOnOffer ? WITH_LOAD_SKILL : META_TOOL_NAMES);

/** How long a client may keep the native list of skills: they come and go with the servers. */
const SKILLS_CACHE_HINT = { ttlMs: 60_000, cacheScope: 'private' } as const;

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
 * Brings a long-lived server (a legacy session's) in line with the settings, so a change applies to
 * its next request: hidden tools are removed (a call to one then answers like a tool that does not
 * exist), shown ones registered, and a changed description replaced. The SDK tells a listening client
 * the list changed. The instructions were sent when the session began and stay.
 */
export function syncExposure(server: McpServer): void {
  synced.get(server)?.();
}

/** Each server's own `tools/list` answer, without a client asking (the dashboard's panel). */
const listers = new WeakMap<McpServer, () => Promise<Record<string, unknown>>>();

/**
 * What MCPier tells the model now, for the dashboard (change 033): the instructions, and each meta-tool
 * as `tools/list` answers it. Asked of a server made as for a client, so the two cannot drift apart.
 */
export async function metaTexts(
  meta: MetaToolContext,
  version: string,
  logger: Logger,
): Promise<MetaTextsResponse> {
  const settings = meta.settings();
  const { exposure } = codeModeSettings(settings);
  const accounts = meta.manager.hasAccounts();
  const edited = (name: MetaTextName) => settings.metaDescriptions?.[name] !== undefined;
  const skills = skillsOnOffer(meta);
  const server = createMetaServer({ meta, era: 'modern', version, logger });
  try {
    const listed = (await listers.get(server)!()).tools as {
      name: string;
      title?: string;
      description?: string;
      inputSchema: Record<string, unknown>;
    }[];
    const tools = listed.flatMap(({ name, title, description, inputSchema }) =>
      // Not a server's own card tool that happens to be called `instructions`.
      isMetaTextName(name) && metaToolNames(skills).has(name)
        ? [
            {
              name,
              ...(title ? { title } : {}),
              text: description ?? '',
              own: ownText(name, exposure, accounts),
              edited: edited(name),
              inputSchema,
            },
          ]
        : [],
    );
    return {
      texts: [
        {
          name: 'instructions',
          text: textInUse(settings, 'instructions', exposure, accounts),
          own: ownText('instructions', exposure, accounts),
          edited: edited('instructions'),
        },
        ...tools,
      ],
      ...(skills ? { fixed: skillsText(meta) } : {}),
      anyEdited: META_TEXT_NAMES.some(edited),
    };
  } finally {
    await server.close().catch(() => {});
  }
}

/** Whether a client on this profile has any skill to read. */
const skillsOnOffer = (meta: MetaToolContext, profile?: string): boolean =>
  (meta.skills?.offered(profile).length ?? 0) > 0;

/** Who wrote the skills this profile has. */
const skillsText = (meta: MetaToolContext, profile?: string): string =>
  meta.skills?.offered(profile).some(({ own }) => own) ? OWN_SKILLS_FIXED_TEXT : SKILLS_FIXED_TEXT;

/** The native way: what the SDK's Skills extension serves, asked of the skill service at every request. */
function skillsExtension(meta: MetaToolContext, profile: string | undefined, logger: Logger) {
  const offered = () => meta.skills?.offered(profile) ?? [];
  const source: SkillSource = {
    list: async () => ({ skills: meta.skills?.native(offered()).entries ?? [] }),
    // Also for a skill the list leaves out, as the extension demands.
    get: async (uri) => {
      const at = parseNativeUri(uri);
      if (at?.path !== SKILL_MANIFEST) return undefined;
      const found = offered().find(({ server, skill }) => server === at.server && skill.name === at.skill);
      return found && nativeEntry(found.server, found.skill);
    },
    // Files are read through `resources/read` below, which records who read what.
    read: async () => undefined,
  };
  return new SkillsExtension({
    source,
    baseUri: NATIVE_SKILLS_BASE,
    cacheHint: SKILLS_CACHE_HINT,
    onWarning: ({ path, message }) => logger.warn({ path }, `Skills: ${message}`),
  });
}

/** A fresh MCP server offering the meta-tools of the exposure in force now. */
export function createMetaServer({ meta, era, version, logger, profile }: MetaServerOptions): McpServer {
  const named = profile && profile !== DEFAULT_PROFILE ? profile : undefined;
  const exposure = () => codeModeSettings(meta.settings()).exposure;
  // Cards (MCP Apps): read when the server is made, so a legacy session keeps what it was opened
  // with; a change applies to new sessions and every 2026 request.
  const cards = appsEnabled(meta.settings());
  // The same for skills: a client is told of the extension when it connects.
  const nativeSkills = skillsOnOffer(meta, named);
  const instructions = textInUse(meta.settings(), 'instructions', exposure(), false);
  const server = new McpServer(
    // Only the title names the profile; the name, version and capabilities stay.
    { name: 'mcpier', title: named ? `MCPier · ${named}` : 'MCPier', version },
    {
      instructions: nativeSkills ? `${skillsText(meta, named)}\n\n${instructions}` : instructions,
      ...(nativeSkills ? { extensions: [skillsExtension(meta, named, logger)] } : {}),
      capabilities: {
        tools: { listChanged: false },
        ...(cards || nativeSkills ? { resources: { listChanged: false } } : {}),
        ...(cards
          ? {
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
  /** A meta-tool's description now: the owner's, else MCPier's own. */
  const textOf = (name: MetaTextName) => textInUse(meta.settings(), name, exposure(), withAccounts());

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
          description: textOf('list_servers'),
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
          description: textOf('search_tools'),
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
              description: textOf('call_tool'),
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
              description: textOf('call_tool'),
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
          description: textOf('execute'),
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
    load_skill: () =>
      server.registerTool(
        'load_skill',
        {
          title: 'Read a skill',
          description: textOf('load_skill'),
          inputSchema: z.object({
            skill: z.string().describe("The skill's id, like server:skill"),
            file: z
              .string()
              .optional()
              .describe("One of the skill's other files, as its text lists them; without it, SKILL.md"),
          }),
          annotations: { readOnlyHint: true, openWorldHint: true },
        },
        guarded('load_skill', (args: LoadSkillInput, ctx) =>
          loadSkill(meta, args, callerOf(server, ctx, era, named)),
        ) as never,
      ),
  };

  // What is registered now, for which exposure (search_tools' shape depends on it), whether call_tool
  // offered `account` (it does while a server has several accounts), and with which description.
  const registered = new Map<
    MetaTextName,
    { tool: RegisteredTool; mode: CodeModeExposure; accounts: boolean; text: string }
  >();
  let reserved = metaToolNames(nativeSkills);
  const apply = () => {
    const mode = exposure();
    const wanted = exposedMetaTools(mode) as MetaTextName[];
    if (reserved.has('load_skill')) wanted.push('load_skill');
    const accounts = withAccounts();
    for (const [name, entry] of registered) {
      const stale =
        !wanted.includes(name) ||
        (name === 'search_tools' && (entry.mode === 'classic') !== (mode === 'classic')) ||
        (name === 'call_tool' && entry.accounts !== accounts);
      if (stale) {
        entry.tool.remove();
        registered.delete(name);
        continue;
      }
      // Only the words changed: in place, so the tool keeps its position in the list.
      const text = textOf(name);
      if (text !== entry.text) {
        entry.tool.update({ description: text });
        entry.text = text;
      }
      entry.mode = mode;
    }
    for (const name of wanted) {
      if (!registered.has(name))
        registered.set(name, { tool: register[name]!(mode), mode, accounts, text: textOf(name) });
    }
  };
  // Passed-through tools (cards): registered so tools/call finds them, listed only to clients
  // that show cards (the tools/list handler below).
  let passThrough: PassThrough = passThroughTools(meta, named, reserved);
  const passed = new Map<string, { tool: RegisteredTool; fullName: string }>();
  const syncPassThrough = () => {
    passThrough = cards ? passThroughTools(meta, named, reserved) : { tools: [], servers: new Set() };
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
    reserved = metaToolNames(skillsOnOffer(meta, named));
    // First, so that a meta-tool never meets a card tool that already has its name.
    for (const [name, entry] of passed) {
      if (!reserved.has(name)) continue;
      entry.tool.remove();
      passed.delete(name);
    }
    apply();
    syncPassThrough();
  };
  sync();
  synced.set(server, sync);

  // tools/list: the meta-tools, plus the passed-through tools for a client that shows cards.
  type Handler = (request: unknown, ctx: ServerContext) => Promise<Record<string, unknown>>;
  const protocol = server.server as unknown as { _getRequestHandler(method: string): Handler | undefined };
  const listMetaTools = protocol._getRequestHandler('tools/list')!;
  listers.set(server, () => listMetaTools({ method: 'tools/list' }, {} as ServerContext));
  server.server.setRequestHandler('tools/list', async (request, ctx) => {
    const result = await listMetaTools(request, ctx);
    const listed = (result.tools as { name: string }[]).filter((tool) => reserved.has(tool.name));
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
    // While accounts exist, call_tool's schema follows them, and load_skill comes and goes with the
    // skills: fresh for a minute, not a day.
    const accountHint =
      era === 'modern' && (withAccounts() || reserved.has('load_skill'))
        ? { ttlMs: CARD_TOOLS_LIST_TTL_MS, cacheScope: 'private' }
        : {};
    if (passThrough.tools.length === 0 || !shows)
      return { ...result, tools: listed, ...accountHint } as never;
    return {
      ...result,
      tools: [...listed, ...passThrough.tools.map((tool) => tool.definition)],
      ...(era === 'modern' ? { ttlMs: CARD_TOOLS_LIST_TTL_MS, cacheScope: 'private' } : {}),
    } as never;
  });

  if (cards || nativeSkills) {
    // The card capabilities are told only to a client that shows cards, so every other client
    // sees exactly the capabilities it always did, and those of skills while there are any. (The client's capabilities are known by then:
    // from `initialize` on 2025 sessions, from the request's envelope on 2026 requests.)
    const declared = server.server.getCapabilities.bind(server.server);
    server.server.getCapabilities = () => {
      const capabilities = declared();
      if (clientShowsApps(server.server.getClientCapabilities())) return capabilities;
      const { resources, extensions, ...rest } = capabilities;
      const skills = extensions?.[SKILLS_EXTENSION_ID];
      return skills ? { ...rest, resources, extensions: { [SKILLS_EXTENSION_ID]: skills } } : rest;
    };
    server.server.setRequestHandler('resources/list', (_request, ctx) => ({
      resources: cards && showsCards(ctx) ? cardResources(passThrough) : [],
    }));
    server.server.setRequestHandler('resources/templates/list', () => ({ resourceTemplates: [] }));
    server.server.setRequestHandler('resources/read', async (request, ctx) => {
      const uri = request.params.uri;
      if (nativeSkills && uri.startsWith(NATIVE_SKILLS_BASE)) {
        try {
          return (await readNativeSkill(meta, uri, callerOf(server, ctx, era, named))) as never;
        } catch (error) {
          if (error instanceof SkillReadError && error.kind === 'failed')
            throw new ProtocolError(ProtocolErrorCode.InternalError, error.message);
          if (error instanceof SkillReadError) throw new ResourceNotFoundError(uri);
          logger.error(
            { err: { message: (error as Error)?.message } },
            'Reading a skill failed unexpectedly',
          );
          throw new ProtocolError(
            ProtocolErrorCode.InternalError,
            'MCPier hit an internal error while reading a skill.',
          );
        }
      }
      if (!cards || !showsCards(ctx)) throw new ResourceNotFoundError(uri);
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

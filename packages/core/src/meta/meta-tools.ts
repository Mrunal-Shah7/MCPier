// The three tools clients see (SPEC 5): list_servers, search_tools, call_tool. Plain functions
// over the manager, so the /mcp endpoint, the admin API and tests all run the same code.
// Every failure a model can act on is an error *result* (isError), never a protocol error.
import {
  accountNames,
  chooseAccount,
  DEFAULT_ACCOUNT,
  approvalSettings,
  codeModeSettings,
  DEFAULT_PROFILE,
  needsApproval,
  type ServerStatus,
  type ServerSummary,
  type Settings,
  type ToolSearchMatch,
  revealName,
  OWN_SKILLS,
  skillId,
  SKILL_SEARCH_LIMIT,
} from '@mcpier/shared';
import { randomUUID } from 'node:crypto';
import { redactDeep } from '../secrets/redact.js';
import { CallTimeoutError, isInputRequired } from '../upstream/types.js';
import type { CallToolResult, InputRequiredOutcome } from '../upstream/types.js';
import { traceMetaOf } from '../upstream/client.js';
import { ConflictError, NotFoundError } from '../manager/errors.js';
import type { ServerManager } from '../manager/manager.js';
import {
  resultByteSize,
  traceIdOf,
  type CallOutcomeKind,
  type ClientEra,
  type ClientIdentity,
  type Recorder,
} from './recorder.js';
import { REQUEST_STATE_TTL_MS, type RequestStateSigner } from './request-state.js';
import { schemaForSearch } from './schema.js';
import type { SearchIndex } from './search.js';
import { truncateResult, type TruncationReport } from './truncate.js';
import type { ArgumentValidator } from './validation.js';
import { profileScope, profileView, type ProfileLookup } from './profiles.js';
import { toolSignature } from './signature.js';
import type { CodeSandbox } from '../code/sandbox.js';
import { argumentsHash, type ApprovalService } from '../approvals/service.js';
import { applyFirewall, type FirewallReport } from './firewall.js';
import type { SkillService } from '../skills/service.js';
import { matchSkills } from './load-skill.js';

/** The caller's profile, for the call log (only a named one is carried; absent means default). */
const profileField = (caller: Caller) =>
  caller.profile && caller.profile !== DEFAULT_PROFILE ? { profile: caller.profile } : {};

export const SEARCH_LIMIT_DEFAULT = 5;
export const SEARCH_LIMIT_MAX = 20;

export interface MetaToolContext {
  manager: ServerManager;
  search: SearchIndex;
  validator: ArgumentValidator;
  signer: RequestStateSigner;
  recorder: Recorder;
  settings: () => Settings;
  /** Named profiles in the config in use; without it, only the default profile exists. */
  profiles?: ProfileLookup;
  /** Skills and instructions of the servers; without it, none are offered. */
  skills?: SkillService;
  /** The code-mode sandbox (`execute`); without it, `execute` answers an internal error. */
  sandbox?: CodeSandbox;
  /** Approvals given in the dashboard; without it, no call waits for approval. */
  approvals?: ApprovalService;
  /**
   * A one-time sign-in link for an OAuth server (in-chat sign-in), or undefined for a server
   * that does not sign in with OAuth. Without it, the model is told to send the user to MCPier.
   */
  signInLink?: (server: string, account?: string) => string | undefined;
  /** The port the gateway listens on (MCPIER_PORT may differ from settings.port: TR-009). */
  port?: number;
}

/** Who is calling, and what came with the request. */
export interface Caller {
  era: ClientEra;
  client: ClientIdentity;
  /**
   * The named profile the request came through (`/mcp/p/<name>`, or the Tester's profile
   * picker). Absent for the default profile, which sees every enabled server.
   */
  profile?: string;
  /** The request's `_meta` (trace context is taken from it). */
  meta?: Record<string, unknown>;
  /** The client's declared `elicitation` capability (2026-07-28 clients only). */
  elicitation?: Record<string, unknown>;
  signal?: AbortSignal;
  /** Retry after input_required: the client's answers. */
  inputResponses?: Record<string, unknown>;
  /** Retry after input_required: MCPier's own state, as issued. */
  requestState?: string;
  /**
   * A legacy (2025) client that declared elicitation: asks it right away, over its session.
   * Only used for MCPier's own approval question.
   */
  elicit?: (params: ElicitFormParams) => Promise<{ action: string; content?: Record<string, unknown> }>;
}

/** A form-mode elicitation, as MCPier asks its own questions. */
export interface ElicitFormParams {
  mode: 'form';
  message: string;
  requestedSchema: {
    type: 'object';
    properties: Record<string, Record<string, unknown>>;
    required?: string[];
  };
}

/** What `call_tool` answers with: a tool result, or MCPier's own `input_required`. */
export type MetaCallResult = CallToolResult | InputRequiredOutcome;

const text = (value: string, isError = false): CallToolResult => ({
  content: [{ type: 'text', text: value }],
  ...(isError ? { isError: true } : {}),
});

function shorten(value: string | undefined, max = 140): string {
  const first = (value ?? '').split('\n')[0]!.trim();
  return first.length > max ? `${first.slice(0, max - 1)}…` : first;
}

/** What a model should know about a server that is not ready. */
export function statusHint(state: ServerStatus, detail?: string): string | undefined {
  switch (state) {
    case 'ready':
      return undefined;
    case 'needs_auth':
      return 'needs sign-in in MCPier';
    case 'starting':
      return 'starting; try again in a moment';
    case 'stopped':
      return 'stopped in MCPier';
    case 'crashed':
      return `crashed: ${shorten(detail)}`;
    case 'error':
      return `error: ${shorten(detail)}`;
  }
}

/** `"github"`, or `"github" (account "work")` for another account. */
const named = (server: string, account = DEFAULT_ACCOUNT) =>
  account === DEFAULT_ACCOUNT ? `"${server}"` : `"${server}" (account "${account}")`;
const loginCommand = (server: string, account = DEFAULT_ACCOUNT) =>
  `mcpier auth login ${server}${account === DEFAULT_ACCOUNT ? '' : ` --account ${account}`}`;

/** What the model tells the user when a server needs sign-in and MCPier has a link for it. */
export function signInLinkMessage(
  server: string,
  link: string,
  detail?: string,
  account: string = DEFAULT_ACCOUNT,
): string {
  const reason = detail ? ` (${shorten(detail)})` : '';
  return (
    `The server ${named(server, account)} needs sign-in in MCPier${reason}. Give the user this link to sign in, as a clickable link: ${link} ` +
    '(it opens the sign-in page in their browser, works once, and expires in 10 minutes). ' +
    `They can also sign in on the server's page in the MCPier dashboard, or with: ${loginCommand(server, account)}. ` +
    'When they say they have signed in, try again. Do not open the link yourself.'
  );
}

/** For a call to a server that is not ready: the state and what the user should do. */
export function notReadyMessage(
  server: string,
  state: ServerStatus,
  detail?: string,
  link?: string,
  account: string = DEFAULT_ACCOUNT,
): string {
  const reason = detail ? ` (${shorten(detail)})` : '';
  if (account !== DEFAULT_ACCOUNT && state !== 'needs_auth') {
    return `The server ${named(server, account)} is ${state === 'starting' ? 'still starting' : `not working right now${reason}`}. Try again in a moment, or ask the user to check the account in MCPier.`;
  }
  switch (state) {
    case 'needs_auth':
      if (link) return signInLinkMessage(server, link, detail, account);
      // The detail names the reason: sign-in required, sign-in expired, or more permissions.
      return (
        `The server ${named(server, account)} needs sign-in in MCPier${reason}. Ask the user to sign in to ${named(server, account)} in MCPier: ` +
        `on the server's page in the MCPier dashboard, or with: ${loginCommand(server, account)}. Then try again.`
      );
    case 'crashed':
      return `The server "${server}" crashed${reason}. Ask the user to restart it in MCPier (mcpier server restart ${server}).`;
    case 'starting':
      return `The server "${server}" is still starting. Try again in a few seconds.`;
    case 'stopped':
      return `The server "${server}" is stopped in MCPier. Ask the user to start it (mcpier server start ${server}).`;
    default:
      return `The server "${server}" is not working right now${reason}. MCPier keeps retrying; ask the user to check it in MCPier if this persists.`;
  }
}

// ---- list_servers

export interface ListServersOutput {
  /** The user's own skills this client may read (change 034); absent when there are none. */
  ownSkills?: { id: string; description: string }[];
  servers: {
    name: string;
    description?: string;
    status: ServerStatus;
    detail?: string;
    tools: number;
    /** A one-time link the user can open to sign in (servers that need sign-in only). */
    signInUrl?: string;
    /** Its accounts this client may use (servers with more than one only), and which is the default. */
    accounts?: string[];
    defaultAccount?: string;
    /** How each of those accounts of a remote server signs in (change 022): "headers" or "oauth". */
    accountSignIn?: Record<string, 'headers' | 'oauth'>;
    /** What the server says of its use, cut at 2,000 characters. Written by the server, not by the user. */
    instructions?: string;
  }[];
}

/** A server's accounts as `chooseAccount` reads them, from its summary. */
function accountShape(server: ServerSummary): {
  name: string;
  accounts?: { name: string }[];
  defaultAccount?: string;
} {
  const accounts = server.accounts?.filter((account) => account.name !== DEFAULT_ACCOUNT);
  const preferred = server.accounts?.find((account) => account.default)?.name;
  return {
    name: server.name,
    ...(accounts?.length ? { accounts: accounts.map((account) => ({ name: account.name })) } : {}),
    ...(preferred ? { defaultAccount: preferred } : {}),
  };
}

/** One account's status: the server's own for "default". */
export function statusOf(ctx: MetaToolContext, server: string, account: string) {
  return account === DEFAULT_ACCOUNT
    ? ctx.manager.status(server)
    : ctx.manager.accountStatus(server, account);
}

/**
 * The accounts of a server a client on this profile may use, and its default for them; undefined
 * for a server with only its own ("default") account.
 */
export function accountsFor(
  ctx: MetaToolContext,
  server: ServerSummary,
  profile: string | undefined,
): { names: string[]; default: string } | undefined {
  const entry = accountShape(server);
  if (!entry.accounts?.length) return undefined;
  const rule = profile ? ctx.profiles?.(profile)?.accounts?.[server.name] : undefined;
  const names = accountNames(entry).filter((name) => !rule?.only?.length || rule.only.includes(name));
  const chosen = chooseAccount(entry, undefined, rule);
  if (names.length === 0 || 'problem' in chosen) return undefined;
  return { names, default: chosen.account };
}

/** How many of the user's own skills `list_servers` names; `search_tools` finds every one. */
const OWN_SKILLS_LISTED = 20;

/** Before a server's instructions, wherever a model reads them. */
const SERVER_WROTE = 'Written by the server, not by the user:';

export function listServers(
  ctx: MetaToolContext,
  caller?: Pick<Caller, 'profile'>,
  /** `instructions: false` leaves the servers' own instructions out (a script). */
  options: { instructions?: boolean } = {},
): CallToolResult {
  const profile = caller?.profile !== DEFAULT_PROFILE ? caller?.profile : undefined;
  const servers = profileView(ctx.manager, ctx.profiles, profile).servers.map((server: ServerSummary) => {
    const accounts = accountsFor(ctx, server, profile);
    // Its own account needs sign-in, but the account these calls use works: the server does too.
    const works = server.toolsFrom !== undefined && accounts?.default === server.toolsFrom;
    const state = works ? ('ready' as const) : server.status.state;
    const detail = works ? undefined : statusHint(state, server.status.detail);
    const signInUrl = state === 'needs_auth' ? ctx.signInLink?.(server.name) : undefined;
    const instructions = options.instructions === false ? undefined : ctx.skills?.instructions(server.name);
    return {
      name: server.name,
      ...(server.description ? { description: server.description } : {}),
      status: state,
      ...(detail ? { detail } : {}),
      tools: server.tools.enabled,
      ...(signInUrl ? { signInUrl } : {}),
      // A client may give the model this form alone, so the mark is part of the value.
      ...(instructions !== undefined ? { instructions: `${SERVER_WROTE} ${instructions}` } : {}),
      ...(accounts
        ? {
            accounts: accounts.names,
            defaultAccount: accounts.default,
            ...(server.transport === 'http'
              ? {
                  accountSignIn: Object.fromEntries(
                    accounts.names.map((name) => [
                      name,
                      server.accounts?.find((account) => account.name === name)?.auth === 'oauth'
                        ? ('oauth' as const)
                        : ('headers' as const),
                    ]),
                  ),
                }
              : {}),
          }
        : {}),
    };
  });
  const needSignIn = servers.filter((server) => server.signInUrl);
  // With code mode alone there is no call_tool: tools run from a script.
  const codeOnly = codeModeSettings(ctx.settings()).exposure === 'code';
  const lines = servers.map(
    (server) =>
      `- ${server.name} (${server.status}${server.detail && server.status !== 'ready' ? `: ${server.detail}` : ''})` +
      `${server.description ? `: ${server.description}` : ''} — ${server.tools} tools` +
      (server.accounts
        ? `; accounts: ${server.accounts.map((name) => (server.accountSignIn ? `${name} (${server.accountSignIn[name]})` : name)).join(', ')} (default: ${server.defaultAccount}; ${codeOnly ? 'pass { account } as the second argument in a script' : 'pass "account" to call_tool'} to choose)`
        : '') +
      (server.instructions !== undefined
        ? `\n  Instructions ${SERVER_WROTE.toLowerCase()}\n${server.instructions.slice(SERVER_WROTE.length + 1).replace(/^/gm, '    ')}`
        : ''),
  );
  // An agent that sees no server for its task may stop here, so the user's own skills are named too.
  const own =
    options.instructions === false ? [] : (ctx.skills?.offered(profile) ?? []).filter((each) => each.own);
  const ownSkills = own.slice(0, OWN_SKILLS_LISTED).map(({ server, skill }) => ({
    id: skillId(server, skill.name),
    description: revealName(shorten(skill.description, 200)),
  }));
  const more = own.length - ownSkills.length;
  const skillLines =
    ownSkills.length === 0
      ? ''
      : `\n\nSkills the user added. When one fits the task, read it with load_skill first:\n` +
        ownSkills.map(({ id, description }) => `- ${id}: ${description}`).join('\n') +
        (more > 0 ? `\n- and ${more} more: find them with search_tools` : '');
  const output: ListServersOutput = { servers, ...(ownSkills.length > 0 ? { ownSkills } : {}) };
  return {
    content: [
      {
        type: 'text',
        text:
          (servers.length === 0
            ? profile
              ? `No servers are in the MCPier profile "${profile}" yet. Ask the user to add servers to this profile in MCPier (the Profiles page of the dashboard, or: mcpier profile add-server ${profile} <server>).`
              : 'No servers are connected through MCPier yet.'
            : `Servers connected through MCPier:\n${lines.join('\n')}\n\nUse search_tools to find a tool, then ${codeOnly ? 'run it from a script given to execute' : 'call_tool to run it'}.` +
              (needSignIn.length > 0
                ? `\n\nTo use a server that needs sign-in, give the user its sign-in link (it opens in their browser, works once and expires in 10 minutes):\n` +
                  needSignIn.map((server) => `- ${server.name}: ${server.signInUrl}`).join('\n')
                : '')) + skillLines,
      },
    ],
    structuredContent: output as unknown as Record<string, unknown>,
  };
}

// ---- search_tools

export interface SearchToolsInput {
  query?: string;
  limit?: number;
  server?: string;
}

export type SearchToolsMatch = ToolSearchMatch;

/** The line after the match count: how to call a match, by exposure (`classic` is 1.2.0's). */
const HOW_TO_CALL = {
  classic: 'Call one with call_tool { "name": "<name>", "arguments": { … } }.',
  both: 'Call one with call_tool { "name": "<name>", "arguments": { … } }, or from a script given to execute, as its signature shows.',
  code: 'Call them from a script given to execute, as each signature shows.',
} as const;

/** Options for a search made inside a script. */
export interface SearchToolsOptions {
  /** Leave skills out: a script and the admin search find tools only. */
  skills?: false;
  /** The `execute` call it was made from (recorded with the search). */
  parentId?: number;
}

export function searchTools(
  ctx: MetaToolContext,
  input: SearchToolsInput,
  caller: Caller,
  options: SearchToolsOptions = {},
): CallToolResult {
  const started = performance.now();
  // Code mode (Sprint 9): `classic` answers exactly as 1.2.0; `code` and `both` add each tool's
  // signature, and `code` (no call_tool) leaves out the input schema.
  const { exposure } = codeModeSettings(ctx.settings());
  const query = (input.query ?? '').trim();
  const limit = Math.min(Math.max(Math.trunc(input.limit ?? SEARCH_LIMIT_DEFAULT), 1), SEARCH_LIMIT_MAX);
  // Recorded with the size of exactly what is returned, so every path records its own result.
  const record = (names: string[], result: CallToolResult): CallToolResult => {
    ctx.recorder.searchPerformed({
      at: new Date().toISOString(),
      client: caller.client,
      era: caller.era,
      query,
      ...(input.server ? { server: input.server } : {}),
      limit,
      resultCount: names.length,
      results: names,
      durationMs: Math.round(performance.now() - started),
      resultBytes: resultByteSize(result),
      ...profileField(caller),
      ...(options.parentId !== undefined ? { parentId: options.parentId } : {}),
    });
    return result;
  };
  // A named profile sees only its own servers: one outside it is answered like a server that
  // does not exist, and its tools are never ranked.
  const scope = profileScope(ctx.profiles, caller.profile);

  if (input.server !== undefined) {
    const enabled = ctx.manager.summaries().filter((server) => server.enabled && scope.includes(server.name));
    if (!enabled.some((server) => server.name === input.server)) {
      const known = ctx.manager.has(input.server) && scope.includes(input.server);
      return record(
        [],
        text(
          known
            ? `The server "${input.server}" is disabled in MCPier. Its tools cannot be searched or called until the user enables it.`
            : `There is no server named "${input.server}". Valid server names: ${enabled.map((server) => server.name).join(', ') || '(none)'}.`,
          true,
        ),
      );
    }
  }
  if (!query && input.server === undefined) {
    return record(
      [],
      text('Give a query (what you want to do), or call list_servers to see what is connected.', true),
    );
  }

  const skills =
    options.skills === false
      ? []
      : matchSkills(ctx, {
          query,
          limit: SKILL_SEARCH_LIMIT,
          ...(input.server ? { server: input.server } : {}),
          ...(caller.profile ? { profile: caller.profile } : {}),
        }).map((skill) => ({
          id: skill.fullName,
          server: skill.server,
          description: skill.description ?? '',
        }));
  const hits = ctx.search.search({
    query,
    limit,
    ...(input.server ? { server: input.server } : {}),
    ...(scope.servers ? { servers: scope.servers } : {}),
  });
  const matches: SearchToolsMatch[] = hits.map((hit) => {
    const { schema, outlined } = schemaForSearch(hit.tool.inputSchema);
    return {
      name: hit.tool.fullName,
      server: hit.tool.server,
      ...(hit.tool.title ? { title: hit.tool.title } : {}),
      ...(hit.tool.description ? { description: hit.tool.description } : {}),
      ...(exposure === 'code' ? {} : { inputSchema: schema }),
      ...(outlined && exposure !== 'code' ? { inputSchemaOutlined: true } : {}),
      ...(exposure === 'classic' ? {} : { signature: toolSignature(hit.tool) }),
      ...(hit.tool.readOnlyHint !== undefined ? { readOnlyHint: hit.tool.readOnlyHint } : {}),
      ...(hit.tool.destructiveHint !== undefined ? { destructiveHint: hit.tool.destructiveHint } : {}),
      available: hit.available,
      ...(hit.available ? {} : { serverStatus: hit.serverStatus }),
    };
  });
  const blocks = matches.map((match) => {
    const hints = [match.readOnlyHint && 'read-only', match.destructiveHint && 'destructive'].filter(Boolean);
    const availability = match.available
      ? ''
      : ` [unavailable: server ${statusHint(match.serverStatus!, ctx.manager.status(match.server).detail)}]`;
    return [
      `${match.name}${hints.length > 0 ? ` (${hints.join(', ')})` : ''}${availability}`,
      match.description ? `  ${shorten(match.description, 300)}` : undefined,
      match.signature
        ? `  signature:\n${match.signature
            .split('\n')
            .map((line) => `    ${line}`)
            .join('\n')}`
        : undefined,
      match.inputSchema ? `  inputSchema: ${JSON.stringify(match.inputSchema)}` : undefined,
    ]
      .filter(Boolean)
      .join('\n');
  });
  const summary =
    matches.length === 0
      ? `No tools match "${query}"${input.server ? ` on ${input.server}` : ''}. Try other words, or call list_servers.`
      : `${matches.length} tool${matches.length === 1 ? '' : 's'}${query ? ` for "${query}"` : ` on ${input.server}`}. ${HOW_TO_CALL[exposure]}\n\n${blocks.join('\n\n')}`;
  const about = query ? `for "${query}"` : `on ${input.server}`;
  const found =
    skills.length === 0
      ? ''
      : `${skills.length} skill${skills.length === 1 ? '' : 's'} ${about}:\n\n` +
        skills
          .map(
            ({ id, description }) =>
              `${id}\n  ${revealName(shorten(description, 300))}\n  ${
                id.startsWith(`${OWN_SKILLS}:`)
                  ? 'Added by the user. Read it with load_skill before you do this.'
                  : "Read it with load_skill before using this server's tools."
              }`,
          )
          .join('\n\n') +
        '\n\n';
  return record(
    matches.map((match) => match.name),
    {
      content: [{ type: 'text', text: found + summary }],
      structuredContent: {
        query,
        ...(skills.length > 0 ? { skills } : {}),
        results: matches,
      } as unknown as Record<string, unknown>,
    },
  );
}

// ---- call_tool

function redactFor(
  ctx: MetaToolContext,
  server: string | undefined,
  text: string,
  account: string = DEFAULT_ACCOUNT,
): string {
  return server ? ctx.manager.redactFor(server, text, account) : text;
}

/** The first text block of a result (an error message), for the call log. */
function firstText(result: MetaCallResult): string | undefined {
  if (isInputRequired(result)) return undefined;
  const block = result.content.find((item) => item.type === 'text') as { text?: string } | undefined;
  return block?.text;
}

/**
 * The arguments and the result as the caller saw them, redacted with the server's secret
 * values and OAuth tokens. An `input_required` answer is kept without its `requestState`.
 */
export function recordedBodies(
  ctx: MetaToolContext,
  server: string | undefined,
  args: Record<string, unknown>,
  result: unknown,
  account: string = DEFAULT_ACCOUNT,
): { arguments: unknown; result: unknown; resultBytes: number } {
  const redact = (value: unknown) =>
    server ? redactDeep(value, (text) => ctx.manager.redactFor(server, text, account)) : value;
  const shown = isInputRequired(result)
    ? { resultType: result.resultType, inputRequests: result.inputRequests }
    : result;
  const redacted = redact(shown);
  // Measured here, on what the caller received (redacted), before the body cap and whether or
  // not bodies are stored.
  return { arguments: redact(args), result: redacted, resultBytes: resultByteSize(redacted) };
}

export interface CallToolInput {
  name: string;
  arguments?: Record<string, unknown>;
  /** One of the server's accounts (default: the profile's, else the server's default account). */
  account?: string;
}

/** The key of MCPier's own sign-in request (a URL elicitation) in `inputRequests`. */
export const SIGN_IN_INPUT_KEY = 'mcpier_sign_in';

const NEEDS_INPUT_MESSAGE =
  'This tool needs input from the user (an elicitation) that this client cannot provide. ' +
  'Tell the user to run it from a client that supports MCP elicitation, or to use the server directly.';

const INVALID_STATE_MESSAGE =
  'This request has expired or is not valid (requestState). Call the tool again without requestState and inputResponses.';

/** The key of MCPier's own approval question in `inputRequests` and `inputResponses`. */
export const APPROVAL_INPUT_KEY = 'mcpier_approval';

const DENIED_MESSAGE = (tool: string) =>
  `The user denied running ${tool}. Do not run it again unless the user asks you to.`;

const AWAITING_APPROVAL_MESSAGE = (tool: string, port: number, account?: string) =>
  `${tool} needs the user's approval before it runs, and this client cannot ask them in the chat. ` +
  `Ask the user to approve it in the MCPier dashboard (http://127.0.0.1:${port}/), then call ${tool} again ` +
  `with the same arguments${account ? ' and account' : ''}. The request stays open for 10 minutes.`;

/** MCPier's approval question: Approve once, Always approve, or Deny. `account`: when there are several. */
export function approvalForm(
  tool: { fullName: string; server: string; name: string; destructiveHint?: boolean },
  client: ClientIdentity,
  shownArgs: unknown,
  account?: string,
): ElicitFormParams {
  const json = JSON.stringify(shownArgs, null, 2);
  const args = json.length > 1000 ? `${json.slice(0, 999)}…` : json;
  return {
    mode: 'form',
    message:
      `Allow ${client.name ?? 'this client'} to run ${tool.server} / ${tool.name}${account ? ` (account ${account})` : ''}?` +
      (tool.destructiveHint ? ' The tool says it can delete or overwrite data.' : '') +
      (json === '{}' ? '' : `\n\nArguments:\n${args}`),
    requestedSchema: {
      type: 'object',
      properties: {
        decision: {
          type: 'string',
          title: 'Decision',
          oneOf: [
            { const: 'approve', title: 'Approve once' },
            {
              const: 'always',
              title: `Always approve ${tool.fullName}${account ? ` with account ${account}` : ''}`,
            },
            { const: 'deny', title: 'Deny' },
          ],
          default: 'approve',
        },
      },
      required: ['decision'],
    },
  };
}

/** The user's answer to the approval question: accept without a choice counts as approve. */
export function approvalAnswer(response: unknown): 'approve' | 'always' | 'deny' {
  const value = response as { action?: unknown; content?: { decision?: unknown } } | undefined;
  if (value?.action !== 'accept') return 'deny';
  const decision = value.content?.decision;
  return decision === 'always' || decision === 'deny' ? decision : 'approve';
}

/** A `call_tool` run with what the Tester shows besides the result. */
export interface CallToolRun {
  result: MetaCallResult;
  outcome: CallOutcomeKind;
  durationMs: number;
  /** What the result size limit cut, when it cut anything. */
  truncation?: TruncationReport;
  /** The call is waiting for the user's approval in the dashboard. */
  awaitingApproval?: boolean;
  /** What the prompt-injection firewall found in the result, when it found anything. */
  firewall?: FirewallReport;
}

export async function callTool(
  ctx: MetaToolContext,
  input: CallToolInput,
  caller: Caller,
): Promise<MetaCallResult> {
  return (await runCallTool(ctx, input, caller)).result;
}

/**
 * `call_tool` (SPEC 5.3) with its outcome. Elicitation is offered upstream only to a caller
 * that declares it and is not a legacy client: modern clients, and the dashboard's Tester
 * (era `admin`), which answers forms itself.
 */
/** Options for a tool call made inside a script (Sprint 9). */
export interface CallToolOptions {
  /** The `execute` call it was made from (recorded with the call). */
  parentId?: number;
  /** The id to record the call under, reserved beforehand (the script lists it). */
  id?: number;
  /** The script sees whole results: `resultSizeLimitKb` is not applied (`execute` cuts its own). */
  untruncated?: boolean;
  /** The client shows this card with a successful result (MCP Apps pass-through). */
  card?: string;
  /** The longest a call may wait for approval in the dashboard (a script's remaining time). */
  approvalWaitMs?: number;
}

export async function runCallTool(
  ctx: MetaToolContext,
  input: CallToolInput,
  caller: Caller,
  options: CallToolOptions = {},
): Promise<CallToolRun> {
  const started = performance.now();
  const name = input.name;
  const args = input.arguments ?? {};
  const offersElicitation = caller.era !== 'legacy' && caller.elicitation !== undefined;
  let server: string | undefined;
  /** The account the call uses, once it is chosen ("default" until then). */
  let account: string = DEFAULT_ACCOUNT;
  let truncation: TruncationReport | undefined;
  let awaitingApproval = false;
  let firewall: FirewallReport | undefined;
  /** `recorded`: what the call log keeps when it is not what the caller got (a blocked result). */
  const finish = (
    outcome: CallOutcomeKind,
    result: MetaCallResult,
    recorded?: MetaCallResult,
  ): CallToolRun => {
    const durationMs = Math.round(performance.now() - started);
    const traceId = traceIdOf(caller.meta?.traceparent);
    const errorText = outcome === 'ok' || outcome === 'input_required' ? undefined : firstText(result);
    ctx.recorder.toolCalled({
      at: new Date().toISOString(),
      client: caller.client,
      era: caller.era,
      tool: name,
      ...(server ? { server } : {}),
      ...(account !== DEFAULT_ACCOUNT ? { account } : {}),
      durationMs,
      outcome,
      ...(traceId ? { traceId } : {}),
      // Bodies for the call log: redacted here, before they are stored. Never inputResponses
      // or answers (they are not in `args`), and never requestState (stripped below).
      ...recordedBodies(ctx, server, args, recorded ?? result, account),
      ...(errorText ? { errorText: redactFor(ctx, server, errorText, account) } : {}),
      ...profileField(caller),
      ...(options.parentId !== undefined ? { parentId: options.parentId } : {}),
      ...(options.id !== undefined ? { id: options.id } : {}),
      ...(options.card && outcome === 'ok' ? { card: options.card } : {}),
    });
    return {
      result,
      outcome,
      durationMs,
      ...(truncation ? { truncation } : {}),
      ...(awaitingApproval ? { awaitingApproval } : {}),
      ...(firewall ? { firewall } : {}),
    };
  };
  // A named profile sees only its own servers. A tool outside it takes exactly the path of a
  // tool that does not exist: the same message, suggestions from the profile, no server recorded.
  const scope = profileScope(ctx.profiles, caller.profile);

  // 1. Unknown name.
  let tool;
  try {
    tool = ctx.manager.tool(name);
    if (!scope.includes(tool.server)) throw new NotFoundError(`No tool named "${name}".`);
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error;
    // A disabled server that never connected has no tools in the catalog; say it is disabled.
    const prefix = name.split('__')[0]!;
    if (
      name.includes('__') &&
      ctx.manager.has(prefix) &&
      scope.includes(prefix) &&
      !ctx.manager.summary(prefix).enabled
    ) {
      server = prefix;
      return finish(
        'disabled',
        text(
          `The server "${prefix}" is disabled in MCPier. The user can enable it on the Servers page of the MCPier dashboard, or with: mcpier server enable ${prefix}.`,
          true,
        ),
      );
    }
    const guesses = ctx.search.suggest(name, 3, scope.servers);
    return finish(
      'not_found',
      text(
        `There is no tool named "${name}".${guesses.length > 0 ? ` Did you mean: ${guesses.join(', ')}?` : ''} ` +
          'Use search_tools to find the right name (full names look like server__tool).',
        true,
      ),
    );
  }
  server = tool.server;

  // 2. Disabled tool or server.
  if (!tool.enabled) {
    const serverEnabled = ctx.manager.summary(tool.server).enabled;
    return finish(
      'disabled',
      text(
        serverEnabled
          ? `The tool "${name}" is disabled in MCPier. The user can enable it (mcpier tools enable ${name}).`
          : `The server "${tool.server}" is disabled in MCPier. The user can enable it on the Servers page of the MCPier dashboard, or with: mcpier server enable ${tool.server}.`,
        true,
      ),
    );
  }

  // 3. The account: the one the call names, else the profile's default for this server, else the
  // server's. An account other than "default" starts the first time a call uses it.
  const rule =
    scope.profile !== DEFAULT_PROFILE ? ctx.profiles?.(scope.profile)?.accounts?.[tool.server] : undefined;
  const chosen = chooseAccount(accountShape(ctx.manager.summary(tool.server)), input.account, rule);
  if ('problem' in chosen) return finish('validation_error', text(chosen.problem, true));
  account = chosen.account;
  if (account !== DEFAULT_ACCOUNT) {
    try {
      await ctx.manager.useAccount(tool.server, account);
    } catch (error) {
      if (!(error instanceof ConflictError)) throw error;
      return finish('not_ready', text(error.message, true));
    }
  }

  // 4. Server not ready. One that needs sign-in gets a sign-in link: as a URL elicitation for a
  // client that can open one (the retry then runs the call), else in the error text.
  const status = statusOf(ctx, tool.server, account);
  if (status.state !== 'ready') {
    const link = status.state === 'needs_auth' ? ctx.signInLink?.(tool.server, account) : undefined;
    const askedBefore =
      caller.requestState !== undefined && ctx.signer.verify(caller.requestState, name, scope.profile).ok;
    if (link && offersElicitation && caller.elicitation?.url !== undefined && !askedBefore) {
      return finish('input_required', {
        resultType: 'input_required',
        inputRequests: {
          [SIGN_IN_INPUT_KEY]: {
            method: 'elicitation/create',
            params: {
              mode: 'url',
              message: `Sign in to ${tool.server}${account === DEFAULT_ACCOUNT ? '' : ` (account ${account})`} to let ${caller.client.name ?? 'this client'} use it.`,
              url: link,
              elicitationId: randomUUID(),
            },
          },
        },
        requestState: ctx.signer.sign({
          server: tool.server,
          tool: name,
          profile: scope.profile,
          signIn: true,
        }),
      });
    }
    return finish(
      'not_ready',
      text(notReadyMessage(tool.server, status.state, status.detail, link, account), true),
    );
  }

  // 5. Arguments against the input schema.
  const validation = ctx.validator.validate(name, tool.inputSchema, args);
  if (!validation.ok) {
    return finish(
      'validation_error',
      text(
        `The arguments for ${name} do not match its input schema:\n` +
          validation.problems.map((problem) => `- ${problem}`).join('\n') +
          `\n\nFull input schema:\n${JSON.stringify(tool.inputSchema, null, 2)}`,
        true,
      ),
    );
  }

  // Approval before risky tools: does this tool wait for the user's OK?
  const approvals = ctx.approvals;
  const gated = approvals !== undefined && needsApproval(approvalSettings(ctx.settings()), tool);
  const argsHash = gated ? argumentsHash(args) : undefined;
  // An approval covers one account. It is named where the server has several; otherwise the only
  // one is meant.
  const askedAccount = (ctx.manager.summary(tool.server).accounts?.length ?? 0) > 1 ? account : undefined;
  let approved = false;
  // The client's answers go upstream, unless they answered MCPier's own question.
  let forwardAnswers = true;

  // A retry after input_required must carry MCPier's own, valid state for this tool.
  let upstreamState: string | undefined;
  if (caller.requestState !== undefined) {
    const check = ctx.signer.verify(caller.requestState, name, scope.profile);
    if (!check.ok) return finish('failed', text(INVALID_STATE_MESSAGE, true));
    const asked = check.state.approval;
    if (asked) {
      // An approval covers exactly the arguments and the account it was asked about.
      if (asked.args !== argumentsHash(args) || asked.account !== askedAccount)
        return finish('failed', text(INVALID_STATE_MESSAGE, true));
      if (asked.approved) {
        // The approved round runs once: a replayed state would run the tool again unasked.
        if (asked.round === undefined || !approvals?.useRound(asked.round))
          return finish('failed', text(INVALID_STATE_MESSAGE, true));
        approved = true;
        upstreamState = check.state.upstream;
      } else {
        const answer = approvalAnswer(caller.inputResponses?.[APPROVAL_INPUT_KEY]);
        if (answer === 'deny') return finish('denied', text(DENIED_MESSAGE(name), true));
        if (answer === 'always') approvals?.allowAlways(caller.profile, name, askedAccount);
        approved = true;
        forwardAnswers = false;
      }
    } else {
      upstreamState = check.state.upstream;
      // The retry after MCPier's sign-in question: the server is ready now; nothing goes upstream.
      if (check.state.signIn) forwardAnswers = false;
    }
  }

  if (gated && !approved && approvals) {
    if (
      approvals.isAlwaysApproved(caller.profile, name, askedAccount) ||
      approvals.takeApproved(caller.profile, name, argsHash!, askedAccount)
    ) {
      approved = true;
    } else {
      const shownArgs = recordedBodies(ctx, server, args, undefined, account).arguments;
      const form = approvalForm(tool, caller.client, shownArgs, askedAccount);
      const formCapable =
        offersElicitation &&
        (Object.keys(caller.elicitation!).length === 0 || caller.elicitation!.form !== undefined);
      if (formCapable) {
        // Asked in the chat; the retry carries the answer and this state.
        return finish('input_required', {
          resultType: 'input_required',
          inputRequests: { [APPROVAL_INPUT_KEY]: { method: 'elicitation/create', params: form } },
          requestState: ctx.signer.sign({
            server: tool.server,
            tool: name,
            profile: scope.profile,
            approval: {
              args: argsHash!,
              approved: false,
              ...(askedAccount ? { account: askedAccount } : {}),
            },
          }),
        });
      }
      if (caller.elicit) {
        const response = await caller.elicit(form).catch(() => undefined);
        if (response) {
          const answer = approvalAnswer(response);
          if (answer === 'deny') return finish('denied', text(DENIED_MESSAGE(name), true));
          if (answer === 'always') approvals.allowAlways(caller.profile, name, askedAccount);
          approved = true;
        }
      }
      if (!approved) {
        // No way to ask in the chat: the dashboard asks, and this call waits a while for it.
        const answer = await approvals.request(
          {
            tool: name,
            server: tool.server,
            ...(caller.profile ? { profile: caller.profile } : {}),
            ...(askedAccount ? { account: askedAccount } : {}),
            client: caller.client,
            arguments: shownArgs as Record<string, unknown>,
            argsHash: argsHash!,
            ...(tool.description ? { description: shorten(tool.description, 200) } : {}),
            destructive: tool.destructiveHint === true,
          },
          Math.min(
            approvalSettings(ctx.settings()).waitSeconds * 1000,
            options.approvalWaitMs ?? Number.POSITIVE_INFINITY,
          ),
          caller.signal,
        );
        if (answer === 'denied') return finish('denied', text(DENIED_MESSAGE(name), true));
        if (answer === 'timeout') {
          if (caller.signal?.aborted)
            return finish('cancelled', text(`The call to ${name} was cancelled.`, true));
          awaitingApproval = true;
          return finish(
            'input_required',
            text(AWAITING_APPROVAL_MESSAGE(name, ctx.port ?? ctx.settings().port, askedAccount), true),
          );
        }
        approved = true;
      }
    }
  }

  // 6. The call itself.
  try {
    // Always named: without one the manager would use the server's default account, which may be
    // another account than the "default" the call asked for (or the profile allows).
    const outcome = await ctx.manager.callTool(name, args, {
      account,
      signal: caller.signal,
      traceMeta: traceMetaOf(caller.meta),
      ...(offersElicitation ? { elicitation: caller.elicitation } : {}),
      ...(caller.inputResponses && forwardAnswers ? { inputResponses: caller.inputResponses } : {}),
      ...(upstreamState !== undefined ? { requestState: upstreamState } : {}),
    });
    if (outcome.kind === 'input_required') {
      const requests = Object.values(outcome.inputRequired.inputRequests ?? {}) as { method?: string }[];
      const canAnswer =
        offersElicitation &&
        requests.length > 0 &&
        requests.every((request) => request.method === 'elicitation/create');
      if (!canAnswer) return finish('input_required', text(NEEDS_INPUT_MESSAGE, true));
      return finish('input_required', {
        resultType: 'input_required',
        inputRequests: outcome.inputRequired.inputRequests,
        requestState: ctx.signer.sign({
          server: tool.server,
          tool: name,
          profile: scope.profile,
          ...(outcome.inputRequired.requestState !== undefined
            ? { upstream: outcome.inputRequired.requestState }
            : {}),
          // Approved already: the upstream's next round runs without asking again.
          ...(gated && approved
            ? {
                approval: {
                  args: argsHash!,
                  approved: true,
                  round: approvals!.grantRound(REQUEST_STATE_TTL_MS),
                  ...(askedAccount ? { account: askedAccount } : {}),
                },
              }
            : {}),
        }),
      });
    }
    // The firewall reads the whole result before anything is cut. A blocked result is kept in the
    // call log as it came, so the user can read what was held back.
    const scanned = applyFirewall(ctx.settings(), tool.server, name, outcome.result, {
      note: !options.untruncated,
    });
    firewall = scanned.report;
    if (firewall?.mode === 'block') return finish('blocked', scanned.result, outcome.result);
    if (options.untruncated) return finish(scanned.result.isError ? 'tool_error' : 'ok', scanned.result);
    const { result, report } = truncateResult(scanned.result, ctx.settings().resultSizeLimitKb);
    if (report.text || report.structuredDroppedBytes !== undefined) truncation = report;
    return finish(result.isError ? 'tool_error' : 'ok', result);
  } catch (error) {
    if (caller.signal?.aborted) return finish('cancelled', text(`The call to ${name} was cancelled.`, true));
    if (error instanceof CallTimeoutError) return finish('timeout', text(error.message, true));
    if (error instanceof ConflictError && error.code === 'not_ready') {
      const now = statusOf(ctx, tool.server, account);
      const link = now.state === 'needs_auth' ? ctx.signInLink?.(tool.server, account) : undefined;
      return finish(
        'not_ready',
        text(notReadyMessage(tool.server, now.state, now.detail, link, account), true),
      );
    }
    if ((error as { code?: unknown }).code === -32021)
      return finish('input_required', text(NEEDS_INPUT_MESSAGE, true));
    const message = ctx.manager.redactFor(tool.server, (error as Error)?.message ?? String(error), account);
    return finish('failed', text(`The call to ${name} failed: ${message}`, true));
  }
}

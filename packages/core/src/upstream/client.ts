import {
  CLIENT_CAPABILITIES_META_KEY,
  Client,
  ProtocolError,
  SdkError,
  SdkErrorCode,
  SdkHttpError,
  UnsupportedProtocolVersionError,
  type VersionNegotiationMode,
} from '@modelcontextprotocol/client';
import {
  SkillsClient,
  type Skill,
  type SkillFile,
  type SkillListing,
} from '@modelcontextprotocol/client/ext/skills';
import { MCP_APP_MIME_TYPE, MCP_APPS_EXTENSION, type ProtocolMode } from '@mcpier/shared';
import { projectVersion } from '../version.js';
import type { ServerLog } from './server-log.js';
import type { CallOptions, UpstreamCallResult } from './types.js';

export const MODERN_PROTOCOL_VERSION = '2026-07-28';

/** The SDK negotiation mode for a server's `protocol` setting (HTTP; stdio maps `auto` itself). */
export function negotiationMode(protocol: ProtocolMode): VersionNegotiationMode {
  if (protocol === 'legacy') return 'legacy';
  if (protocol === 'modern') return { pin: MODERN_PROTOCOL_VERSION };
  return 'auto';
}

export interface UpstreamClientHooks {
  onToolsChanged: () => void;
  onSkillsChanged: () => void;
  log: ServerLog;
  /** Whether cards are on (the `apps.enabled` setting), read when the client is made. */
  cards: () => boolean;
}

/**
 * What MCPier tells a server it can do. With cards on: show cards (MCP Apps), which it passes
 * through to clients that can; servers check this before offering card tools, and some (GitHub's
 * write tools) answer with a form instead of acting. With cards off: nothing, so servers act
 * directly (TR-040).
 */
export function upstreamCapabilities(cards: boolean): Record<string, unknown> {
  return cards ? { extensions: { [MCP_APPS_EXTENSION]: { mimeTypes: [MCP_APP_MIME_TYPE] } } } : {};
}

/**
 * The one SDK client for a server. It advertises no roots, sampling or elicitation (only the
 * MCP Apps extension while cards are on, `upstreamCapabilities`) and registers no handlers for server-to-client
 * requests, so the SDK answers any such request with an error. Tool-list changes and protocol log messages
 * are the only notifications MCPier acts on; log messages go to the server log only.
 */
export function createUpstreamClient(mode: VersionNegotiationMode, hooks: UpstreamClientHooks): Client {
  const client = new Client(
    { name: 'mcpier', version: projectVersion() },
    {
      capabilities: upstreamCapabilities(hooks.cards()) as never,
      versionNegotiation: { mode },
    },
  );
  client.setNotificationHandler('notifications/tools/list_changed', () => hooks.onToolsChanged());
  client.setNotificationHandler('notifications/resources/list_changed', () => hooks.onSkillsChanged());
  client.setNotificationHandler('notifications/message', (notification) => {
    const { level, logger, data } = notification.params;
    const text = typeof data === 'string' ? data : JSON.stringify(data);
    hooks.log.write('server', `${level}${logger ? ` ${logger}` : ''}: ${text}`);
  });
  return client;
}

/** How long connecting waits for the subscription, so that no change falls between it and the first listing. */
const SUBSCRIBE_WAIT_MS = 1000;
/** How long a server gets to answer the subscription at all. */
const SUBSCRIBE_TIMEOUT_MS = 10_000;
/** The wait before subscribing again; doubles each time, and starts over after a subscription that lasted. */
const RESUBSCRIBE_BASE_MS = 1000;
const RESUBSCRIBE_MAX_MS = 60_000;

/** The server answered that it has no subscriptions, or not for MCPier: asking again cannot help. */
function refusesSubscription(error: unknown): boolean {
  if (error instanceof ProtocolError) return error.code === -32601 || error.code === -32602;
  const status = httpStatus(error);
  return isAuthFailure(error) || (status !== undefined && status >= 400 && status < 500 && status !== 429);
}

/**
 * On 2026-07-28 a server tells only clients that subscribed when its tools or its skills change (TR-081);
 * older ones tell every client. Subscribes when the server says it announces changes, and again when the
 * subscription ends, until the client is closed; whatever changed meanwhile is found by one more
 * listing. Resolves once subscribed, or after a moment. Never throws: without notices the list is still
 * read at every connection, on Refresh and when its `ttlMs` passes.
 */
export async function subscribeToChanges(
  client: Client,
  hooks: Pick<UpstreamClientHooks, 'log' | 'onToolsChanged' | 'onSkillsChanged'>,
): Promise<void> {
  if (client.getNegotiatedProtocolVersion() !== MODERN_PROTOCOL_VERSION) return;
  const announces = client.getServerCapabilities();
  const tools = announces?.tools?.listChanged === true;
  // Skills are resources; MCPier has no use for news of any other resource.
  const skills = announces?.resources?.listChanged === true && new SkillsClient(client).supported;
  if (!tools && !skills) return;
  const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms).unref());
  const off = (why: string) =>
    hooks.log.write('mcpier', `The server's change notices are not available: ${why}`);
  /** Something may have changed while nothing was subscribed. */
  let missed = false;

  const watch = async (subscribed: () => void) => {
    let wait = RESUBSCRIBE_BASE_MS;
    let failedBefore = false;
    while (client.transport) {
      let openedAt: number | undefined;
      try {
        const subscription = await client.listen(
          { ...(tools ? { toolsListChanged: true } : {}), ...(skills ? { resourcesListChanged: true } : {}) },
          { timeout: SUBSCRIBE_TIMEOUT_MS },
        );
        const { toolsListChanged, resourcesListChanged } = subscription.honoredFilter;
        if (!toolsListChanged && !resourcesListChanged) {
          await subscription.close();
          off('it offers none of those it announced');
          return;
        }
        openedAt = Date.now();
        if (failedBefore) hooks.log.write('mcpier', "The server's change notices work again");
        failedBefore = false;
        subscribed();
        if (missed && tools) hooks.onToolsChanged();
        if (missed && skills) hooks.onSkillsChanged();
        if ((await subscription.closed) === 'local') return;
      } catch (error) {
        if (!client.transport) return;
        const refused = refusesSubscription(error);
        if (refused) return off(rootMessage(error));
        if (!failedBefore)
          hooks.log.write('mcpier', `No change notices for now, trying again: ${rootMessage(error)}`);
        failedBefore = true;
      }
      missed = true;
      if (openedAt !== undefined && Date.now() - openedAt >= RESUBSCRIBE_MAX_MS) wait = RESUBSCRIBE_BASE_MS;
      await pause(wait);
      wait = Math.min(wait * 2, RESUBSCRIBE_MAX_MS);
    }
  };

  let settled = false;
  await Promise.race([
    new Promise<void>((resolve) => {
      watch(resolve)
        .catch((error: unknown) => off(rootMessage(error)))
        .finally(resolve);
    }).then(() => {
      settled = true;
    }),
    pause(SUBSCRIBE_WAIT_MS),
  ]);
  if (!settled) missed = true;
}

export function isUnsupportedVersion(error: unknown): boolean {
  if (error instanceof UnsupportedProtocolVersionError) return true;
  return (
    error instanceof SdkHttpError &&
    /-32022|Unsupported protocol version/.test(String(error.data?.text ?? ''))
  );
}

export function isTimeout(error: unknown): boolean {
  return error instanceof SdkError && error.code === SdkErrorCode.RequestTimeout;
}

/** Status code of an HTTP failure, if the error carries one. */
export function httpStatus(error: unknown): number | undefined {
  if (error instanceof SdkHttpError) return error.status;
  return undefined;
}

export function isAuthFailure(error: unknown): boolean {
  if (error instanceof SdkError) {
    if (
      error.code === SdkErrorCode.ClientHttpAuthentication ||
      error.code === SdkErrorCode.ClientHttpForbidden
    ) {
      return true;
    }
  }
  const status = httpStatus(error);
  return status === 401 || status === 403;
}

/** A network-level failure (nothing listening, DNS, reset), as opposed to an answer. */
export function isNetworkError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; current && depth < 5; depth++) {
    const message = String((current as Error).message ?? '');
    const code = (current as NodeJS.ErrnoException).code;
    if (/fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|socket hang up/i.test(message))
      return true;
    if (code && /^(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|UND_ERR_)/.test(code)) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** The deepest useful message of an error chain, for "cannot reach" explanations. */
export function rootMessage(error: unknown): string {
  let current: unknown = error;
  let message = String((error as Error)?.message ?? error);
  for (let depth = 0; current && depth < 5; depth++) {
    const next = (current as { cause?: unknown }).cause;
    if (!next) break;
    const nextMessage = (next as Error).message;
    if (nextMessage) message = nextMessage;
    current = next;
  }
  return message;
}

/**
 * Liveness check on an open connection. 2025-era servers get `ping`; `ping` does not exist in
 * the 2026-07-28 era (the SDK refuses it locally), so modern servers, and older ones that do
 * not implement ping, get an uncached tool listing instead.
 */
export async function checkAlive(client: Client, timeoutMs: number): Promise<void> {
  const listing = () => client.listTools(undefined, { cacheMode: 'bypass', timeout: timeoutMs });
  if (client.getNegotiatedProtocolVersion() === MODERN_PROTOCOL_VERSION) {
    await listing();
    return;
  }
  try {
    await client.ping({ timeout: timeoutMs });
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (code !== -32601 && code !== SdkErrorCode.MethodNotSupportedByProtocolVersion) throw error;
    await listing();
  }
}

/** `_meta` keys MCPier forwards upstream: W3C trace context only. */
export const TRACE_META_KEYS = ['traceparent', 'tracestate', 'baggage'] as const;

/** The trace-context keys of a request's `_meta` (strings only). */
export function traceMetaOf(meta: Record<string, unknown> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of TRACE_META_KEYS) {
    const value = meta?.[key];
    if (typeof value === 'string') out[key] = value;
  }
  return out;
}

/**
 * One upstream `tools/call`. `input_required` comes back as a result (never auto-fulfilled:
 * MCPier has no elicitation handler of its own). On 2026-07-28 connections the downstream
 * client's elicitation capability rides in the per-request `_meta` envelope, and a retry
 * carries `inputResponses` and the upstream `requestState`; legacy connections get the
 * trace keys only.
 */
export async function callUpstreamTool(
  client: Client,
  name: string,
  args: Record<string, unknown>,
  options: CallOptions,
  cards: boolean,
): Promise<UpstreamCallResult> {
  const modern = client.getNegotiatedProtocolVersion() === MODERN_PROTOCOL_VERSION;
  const meta: Record<string, unknown> = { ...options.traceMeta };
  // Always stated per request on 2026-07-28 connections, so a change of the cards setting reaches
  // the next call without a reconnect (TR-040). It replaces the SDK's own envelope, which still
  // holds the capabilities the client was made with.
  if (modern)
    meta[CLIENT_CAPABILITIES_META_KEY] = {
      ...upstreamCapabilities(cards),
      ...(options.elicitation ? { elicitation: options.elicitation } : {}),
    };
  const params: Record<string, unknown> = { name, arguments: args };
  if (Object.keys(meta).length > 0) params._meta = meta;
  if (modern && options.inputResponses) params.inputResponses = options.inputResponses;
  if (modern && options.requestState !== undefined) params.requestState = options.requestState;
  return (await client.callTool(params as Parameters<Client['callTool']>[0], {
    timeout: options.timeoutMs,
    signal: options.signal,
    allowInputRequired: true,
  })) as UpstreamCallResult;
}

/** A `resources/read` result, as MCPier passes it on (a card's HTML, for MCP Apps). */
export interface ResourceContents {
  contents: Record<string, unknown>[];
  _meta?: Record<string, unknown>;
}

/** One upstream `resources/read`, never cached by the SDK (MCPier asks only for cards). */
export async function readUpstreamResource(
  client: Client,
  uri: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<ResourceContents> {
  const result = await client.readResource({ uri }, {
    timeout: timeoutMs,
    signal,
    cacheMode: 'bypass',
  } as never);
  return result as unknown as ResourceContents;
}

/** The skills a server publishes, with the entries that break the rules apart; none without the extension. */
export async function listUpstreamSkills(client: Client, timeoutMs: number): Promise<SkillListing> {
  const skills = new SkillsClient(client, { skipInvalid: true });
  // Asked here: the SDK writes a line to the console for a server without it.
  return skills.supported ? skills.list({}, { timeout: timeoutMs }) : { skills: [], invalid: [] };
}

/** One file of a skill, never from the SDK's cache; it throws when size, digest or frontmatter differ. */
export const readUpstreamSkill = (
  client: Client,
  skill: Skill,
  uri: string,
  options: { timeoutMs: number; signal?: AbortSignal },
): Promise<SkillFile> =>
  new SkillsClient(client).read(skill, uri, {
    timeout: options.timeoutMs,
    cacheMode: 'bypass',
    ...(options.signal ? { signal: options.signal } : {}),
  });

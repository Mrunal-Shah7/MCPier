// Cards in the chat (MCP Apps, extension `io.modelcontextprotocol/ui`). MCPier normally hides
// every upstream tool behind its meta-tools, but a card only works when the chat app sees the
// tool that names it, reads its `ui://` resource from MCPier, and lets the card call its own
// server's tools by their own names. So, for clients that can show cards, each server that has a
// card tool is passed through:
//
// - its card tools are listed under their own names, with the card's URI rewritten to
//   `ui://mcpier/<server>/…` so two servers' cards never clash;
// - its other tools a card may call are listed under their own names with visibility `app`, so the
//   chat app lets the card call them but does not show them to the model (the model still finds
//   them with search_tools, as before);
// - tools only a card may call (visibility `app`) are left out of search_tools.
//
// Every call still goes through call_tool's path: approvals, the firewall, the call log and the
// result size limit apply. A name taken by a meta-tool or an earlier server is skipped.
import {
  appsEnabled,
  MCP_APP_MIME_TYPE,
  proxiedUiUri,
  unproxyUiUri,
  visibleToApp,
  type ToolInfo,
  type ToolVisibility,
} from '@mcpier/shared';
import type { ResourceContents } from '../upstream/types.js';
import type { MetaToolContext } from './meta-tools.js';
import { profileView } from './profiles.js';

/** One upstream tool offered under its own name. */
export interface PassThroughTool {
  /** The name the client sees: the tool's name on its server. */
  name: string;
  /** `server__tool`, what call_tool runs. */
  fullName: string;
  server: string;
  /** The `tools/list` entry. */
  definition: Record<string, unknown>;
  /** The card's URI as MCPier offers it (card tools only). */
  resourceUri?: string;
}

/** What a profile passes through now. */
export interface PassThrough {
  tools: PassThroughTool[];
  /** Servers with at least one card tool. */
  servers: Set<string>;
}

const EMPTY: PassThrough = { tools: [], servers: new Set() };

function definitionOf(tool: ToolInfo, visibility: ToolVisibility[] | undefined, resourceUri?: string) {
  const annotations: Record<string, unknown> = {};
  if (tool.title) annotations.title = tool.title;
  if (tool.readOnlyHint !== undefined) annotations.readOnlyHint = tool.readOnlyHint;
  if (tool.destructiveHint !== undefined) annotations.destructiveHint = tool.destructiveHint;
  const ui: Record<string, unknown> = {
    ...(resourceUri ? { resourceUri } : {}),
    ...(visibility ? { visibility } : {}),
  };
  return {
    name: tool.name,
    ...(tool.title ? { title: tool.title } : {}),
    ...(tool.description ? { description: tool.description } : {}),
    inputSchema: tool.inputSchema,
    ...(Object.keys(annotations).length > 0 ? { annotations } : {}),
    // The flat key is deprecated but still read by older chat apps.
    _meta: { ui, ...(resourceUri ? { 'ui/resourceUri': resourceUri } : {}) },
  };
}

/**
 * The tools a profile passes through right now, sorted by server, then name. `reserved` names
 * (the meta-tools) are never taken. Nothing when cards are turned off in settings.
 */
export function passThroughTools(
  ctx: MetaToolContext,
  profile: string | undefined,
  reserved: ReadonlySet<string>,
): PassThrough {
  if (!appsEnabled(ctx.settings())) return EMPTY;
  const { tools } = profileView(ctx.manager, ctx.profiles, profile);
  const servers = new Set(tools.filter((tool) => tool.ui?.resourceUri).map((tool) => tool.server));
  if (servers.size === 0) return EMPTY;
  const taken = new Set(reserved);
  const out: PassThroughTool[] = [];
  const candidates = tools
    .filter((tool) => servers.has(tool.server))
    .sort((a, b) => a.server.localeCompare(b.server) || a.name.localeCompare(b.name));
  for (const tool of candidates) {
    const card = tool.ui?.resourceUri;
    if (!card && !visibleToApp(tool.ui)) continue;
    if (taken.has(tool.name)) continue;
    taken.add(tool.name);
    const resourceUri = card ? proxiedUiUri(tool.server, card) : undefined;
    // A card tool keeps its own visibility; any other tool is for the card only (the model keeps
    // reaching it through search_tools and call_tool).
    const visibility: ToolVisibility[] | undefined = card ? tool.ui?.visibility : ['app'];
    out.push({
      name: tool.name,
      fullName: tool.fullName,
      server: tool.server,
      definition: definitionOf(tool, visibility, resourceUri),
      ...(resourceUri ? { resourceUri } : {}),
    });
  }
  return { tools: out, servers };
}

/** `resources/list`: the cards a profile passes through. */
export function cardResources(passThrough: PassThrough): { uri: string; name: string; mimeType: string }[] {
  const seen = new Map<string, { uri: string; name: string; mimeType: string }>();
  for (const tool of passThrough.tools) {
    if (!tool.resourceUri || seen.has(tool.resourceUri)) continue;
    seen.set(tool.resourceUri, {
      uri: tool.resourceUri,
      name: `${tool.server}: ${tool.resourceUri.slice(tool.resourceUri.indexOf('/', 'ui://mcpier/'.length) + 1)}`,
      mimeType: MCP_APP_MIME_TYPE,
    });
  }
  return [...seen.values()];
}

/** A `resources/read` MCPier refuses, with a message for the chat app. */
export class CardReadError extends Error {
  constructor(
    message: string,
    readonly kind: 'not_found' | 'failed',
  ) {
    super(message);
    this.name = 'CardReadError';
  }
}

/**
 * `resources/read` for a card: only `ui://mcpier/<server>/…` URIs of servers this profile passes
 * through. The server's `ui://` URIs in the answer are rewritten to MCPier's.
 */
export async function readCard(
  ctx: MetaToolContext,
  passThrough: PassThrough,
  uri: string,
  signal?: AbortSignal,
): Promise<ResourceContents> {
  const target = unproxyUiUri(uri);
  if (!target || !passThrough.servers.has(target.server)) {
    throw new CardReadError(`MCPier has no card at ${uri}.`, 'not_found');
  }
  let result: ResourceContents;
  try {
    result = await ctx.manager.readResource(target.server, target.uri, signal);
  } catch (error) {
    const message = ctx.manager.redactFor(target.server, (error as Error)?.message ?? String(error));
    throw new CardReadError(`The server "${target.server}" could not send its card: ${message}`, 'failed');
  }
  const contents = Array.isArray(result.contents) ? result.contents : [];
  return {
    ...result,
    contents: contents.map((item) =>
      typeof item.uri === 'string' && item.uri.startsWith('ui://')
        ? { ...item, uri: proxiedUiUri(target.server, item.uri) }
        : item,
    ),
  };
}

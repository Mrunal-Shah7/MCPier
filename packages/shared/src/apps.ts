// MCP Apps (extension `io.modelcontextprotocol/ui`, spec 2026-01-26): a tool can name a `ui://`
// resource, an HTML card the chat app shows in a sandboxed frame with the tool's result. MCPier
// passes cards through: the card tools of each server, and the tools those cards may call, are
// offered under their own names to clients that can show cards, and their `ui://` resources are
// read through MCPier.
import { z } from 'zod';

/** The extension id, in `capabilities.extensions` of both sides. */
export const MCP_APPS_EXTENSION = 'io.modelcontextprotocol/ui';
/** The MIME type of a card's HTML. */
export const MCP_APP_MIME_TYPE = 'text/html;profile=mcp-app';

/** Who may call a tool: the model (`model`), a card of the same server (`app`), or both. */
export const TOOL_VISIBILITIES = ['model', 'app'] as const;
export type ToolVisibility = (typeof TOOL_VISIBILITIES)[number];

/** What a tool says about cards, from its `_meta.ui`. */
export interface ToolUi {
  /** The `ui://` resource the chat app shows with the tool's result. */
  resourceUri?: string;
  /** Absent means both. */
  visibility?: ToolVisibility[];
}

export const AppsSettingsSchema = z.looseObject({
  /** Pass other servers' cards through to clients that can show them. Absent means on. */
  enabled: z.boolean({ error: 'must be true or false' }).optional(),
});
export type AppsSettings = z.infer<typeof AppsSettingsSchema>;

/** Whether cards pass through (on unless turned off). */
export function appsEnabled(settings: { apps?: { enabled?: boolean } }): boolean {
  return settings.apps?.enabled !== false;
}

/**
 * A tool's card settings, from `_meta.ui` (and the deprecated flat `_meta["ui/resourceUri"]`).
 * Only a `ui://` URI counts; unknown visibility values are dropped. Undefined when the tool says
 * nothing about cards.
 */
export function toolUiOf(tool: { _meta?: unknown }): ToolUi | undefined {
  const meta = tool._meta;
  if (typeof meta !== 'object' || meta === null) return undefined;
  const record = meta as Record<string, unknown>;
  const ui =
    typeof record.ui === 'object' && record.ui !== null ? (record.ui as Record<string, unknown>) : {};
  const uri = typeof ui.resourceUri === 'string' ? ui.resourceUri : record['ui/resourceUri'];
  const resourceUri = typeof uri === 'string' && uri.startsWith('ui://') ? uri : undefined;
  const visibility = Array.isArray(ui.visibility)
    ? ui.visibility.filter((value): value is ToolVisibility =>
        (TOOL_VISIBILITIES as readonly unknown[]).includes(value),
      )
    : undefined;
  if (resourceUri === undefined && visibility === undefined) return undefined;
  return {
    ...(resourceUri !== undefined ? { resourceUri } : {}),
    ...(visibility !== undefined ? { visibility: [...new Set(visibility)] } : {}),
  };
}

/** Whether the model may see and call a tool (visibility includes `model`, or is unset). */
export function visibleToModel(ui: ToolUi | undefined): boolean {
  return ui?.visibility === undefined || ui.visibility.includes('model');
}

/** Whether a card may call a tool (visibility includes `app`, or is unset). */
export function visibleToApp(ui: ToolUi | undefined): boolean {
  return ui?.visibility === undefined || ui.visibility.includes('app');
}

/** Whether a client's capabilities say it can show cards. */
export function clientShowsApps(capabilities: unknown): boolean {
  if (typeof capabilities !== 'object' || capabilities === null) return false;
  const extensions = (capabilities as { extensions?: unknown }).extensions;
  if (typeof extensions !== 'object' || extensions === null) return false;
  const ui = (extensions as Record<string, unknown>)[MCP_APPS_EXTENSION];
  if (typeof ui !== 'object' || ui === null) return false;
  const mimeTypes = (ui as { mimeTypes?: unknown }).mimeTypes;
  // A client that lists types must list the card type; one that lists none is taken at its word.
  return !Array.isArray(mimeTypes) || mimeTypes.includes(MCP_APP_MIME_TYPE);
}

const PROXY_PREFIX = 'ui://mcpier/';

/**
 * A server's `ui://` URI as MCPier offers it: `ui://mcpier/<server>/<rest>`, so two servers'
 * cards never clash. Server names are slugs, so the first segment is always the server.
 */
export function proxiedUiUri(server: string, uri: string): string {
  return `${PROXY_PREFIX}${server}/${uri.slice('ui://'.length)}`;
}

/** The server and its own URI for a URI from `proxiedUiUri`, or undefined. */
export function unproxyUiUri(uri: string): { server: string; uri: string } | undefined {
  if (!uri.startsWith(PROXY_PREFIX)) return undefined;
  const rest = uri.slice(PROXY_PREFIX.length);
  const slash = rest.indexOf('/');
  if (slash <= 0 || slash === rest.length - 1) return undefined;
  return { server: rest.slice(0, slash), uri: `ui://${rest.slice(slash + 1)}` };
}

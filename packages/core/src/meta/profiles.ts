// Profiles (decision record D-084): what a client on a profile path sees. The default profile
// sees every enabled server; a named profile only the servers it lists. Every meta-tool, the
// Tester and the endpoint go through `profileScope`/`profileView`, so a profile's limits are
// decided in one place.
import { DEFAULT_PROFILE, type ProfileAccountRule, type ServerSummary, type ToolInfo } from '@mcpier/shared';
import type { ServerManager } from '../manager/manager.js';

/** Finds a named profile's servers in the config in use (undefined: no such profile). */
export type ProfileLookup = (
  name: string,
) => { servers: readonly string[]; accounts?: Record<string, ProfileAccountRule> } | undefined;

/** Which servers one profile reaches. */
export interface ProfileScope {
  /** The profile name (`default` for `/mcp`). */
  readonly profile: string;
  /** The server names of a named profile; undefined for the default profile (every server). */
  readonly servers: ReadonlySet<string> | undefined;
  includes(server: string): boolean;
}

/**
 * The servers a profile reaches, read from the config at this moment, so a profile edit applies
 * to the next request. A named profile that no longer exists reaches nothing.
 */
export function profileScope(
  lookup: ProfileLookup | undefined,
  profile: string = DEFAULT_PROFILE,
): ProfileScope {
  if (profile === DEFAULT_PROFILE) {
    return { profile, servers: undefined, includes: () => true };
  }
  const servers = new Set(lookup?.(profile)?.servers ?? []);
  return { profile, servers, includes: (server) => servers.has(server) };
}

/** What a client on one profile sees right now. */
export interface ProfileView {
  scope: ProfileScope;
  /** Enabled servers in the profile, in the manager's order. */
  servers: ServerSummary[];
  /** Searchable tools in the profile: enabled tools on enabled servers, available or not. */
  tools: ToolInfo[];
}

/** One answer to "which servers and tools does this profile see", from the config and the manager. */
export function profileView(
  manager: Pick<ServerManager, 'summaries' | 'tools'>,
  lookup: ProfileLookup | undefined,
  profile: string = DEFAULT_PROFILE,
): ProfileView {
  const scope = profileScope(lookup, profile);
  const servers = manager.summaries().filter((server) => server.enabled && scope.includes(server.name));
  const enabled = new Set(servers.map((server) => server.name));
  const tools = manager.tools().filter((tool) => tool.enabled && enabled.has(tool.server));
  return { scope, servers, tools };
}

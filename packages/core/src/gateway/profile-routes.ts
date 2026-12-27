// Profiles in the admin API (Sprint 8, decision record D-084). Everything here is under /api,
// so the Host/Origin and token checks run first. Profile changes are config writes: the
// `profiles_changed` event, ending a deleted profile's sessions and the warnings all follow from
// the config being applied, whether the change came from here or from a hand edit.
import type { Context, Hono } from 'hono';
import {
  accountNames,
  DEFAULT_PROFILE,
  profileEndpointUrl,
  PROFILE_PATHS,
  ProfileCreateRequestSchema,
  ProfileReplaceRequestSchema,
  formatConfigPath,
  type McpierConfig,
  type ProfileEntry,
  type ProfileInfo,
  type ProfileListResponse,
  type ProfileRemovedResponse,
  type ProfileResponse,
} from '@mcpier/shared';
import { OwnSkills } from '../skills/own.js';
import type { z } from 'zod';
import type { Logger } from '../logger.js';
import { ConflictError, InvalidRequestError, NotFoundError } from '../manager/errors.js';
import { profileView } from '../meta/profiles.js';
import type { AppServices } from './app.js';

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new InvalidRequestError('The request body must be JSON.');
  }
}

/** zod problems as `path: message` lines, like config problems. */
function problemsOf(error: z.ZodError): string[] {
  return error.issues.map((issue) =>
    issue.path.length > 0 ? `${formatConfigPath(issue.path)}: ${issue.message}` : issue.message,
  );
}

/** The servers a request names, each checked against the config; duplicates count once. */
function checkServers(servers: readonly string[], config: McpierConfig): string[] {
  const known = new Set(config.servers.map((server) => server.name));
  const problems = servers.flatMap((server, index) =>
    known.has(server) ? [] : [`servers[${index}]: there is no server named "${server}"`],
  );
  if (problems.length > 0) throw new InvalidRequestError('The profile is invalid.', problems);
  return [...new Set(servers)];
}

/** The profile entries as written (MCPier only ever writes valid ones). */
function rawProfiles(draft: McpierConfig): unknown[] {
  if (draft.profiles === undefined) draft.profiles = [];
  if (!Array.isArray(draft.profiles)) {
    throw new ConflictError(
      'The "profiles" value in config.json is not a list. Fix the file before changing profiles through MCPier.',
      'config_invalid',
    );
  }
  return draft.profiles as unknown[];
}

const named = (entry: unknown, name: string) =>
  typeof entry === 'object' && entry !== null && (entry as { name?: unknown }).name === name;

/** The stored form of a profile: no empty description; account rules only for its servers. */
function stored(profile: ProfileEntry): ProfileEntry {
  const accounts = Object.fromEntries(
    Object.entries(profile.accounts ?? {}).filter(
      ([server, rule]) =>
        profile.servers.includes(server) && (rule.default !== undefined || rule.only?.length),
    ),
  );
  return {
    name: profile.name,
    ...(profile.description ? { description: profile.description } : {}),
    servers: profile.servers,
    ...(Object.keys(accounts).length > 0 ? { accounts } : {}),
  };
}

/** The rule objects of a profile as written, or undefined when it has none MCPier can read. */
function rawRules(entry: unknown): Record<string, unknown> | undefined {
  const rules = (entry as { accounts?: unknown } | null)?.accounts;
  return typeof rules === 'object' && rules !== null && !Array.isArray(rules)
    ? (rules as Record<string, unknown>)
    : undefined;
}

/** Takes a removed server out of every profile: its place in the list and its account rule. */
export function removeServerFromProfiles(draft: McpierConfig, server: string): void {
  if (!Array.isArray(draft.profiles)) return;
  for (const entry of draft.profiles as unknown[]) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue;
    const profile = entry as Record<string, unknown>;
    if (Array.isArray(profile.servers)) profile.servers = profile.servers.filter((name) => name !== server);
    const rules = rawRules(profile);
    if (!rules || !(server in rules)) continue;
    delete rules[server];
    if (Object.keys(rules).length === 0) delete profile.accounts;
  }
}

/**
 * Takes a removed account out of the profiles' rules for its server. A profile that may use only
 * that account is never opened to the others by this: the removal is refused, naming it.
 */
export function removeAccountFromProfiles(draft: McpierConfig, server: string, account: string): void {
  if (!Array.isArray(draft.profiles)) return;
  const blocked: string[] = [];
  for (const entry of draft.profiles as unknown[]) {
    const rules = rawRules(entry);
    const rule = rules?.[server] as { default?: unknown; only?: unknown } | null | undefined;
    if (!rules || typeof rule !== 'object' || rule === null) continue;
    if (Array.isArray(rule.only) && rule.only.includes(account)) {
      const rest = rule.only.filter((name) => name !== account);
      if (rest.length === 0) {
        blocked.push(String((entry as { name?: unknown }).name));
        continue;
      }
      rule.only = rest;
    }
    if (rule.default === account) delete rule.default;
    if (rule.default === undefined && rule.only === undefined) delete rules[server];
    if (Object.keys(rules).length === 0) delete (entry as { accounts?: unknown }).accounts;
  }
  if (blocked.length > 0) {
    const names = blocked.map((name) => `"${name}"`).join(', ');
    throw new ConflictError(
      `The account "${account}" is the only one of "${server}" that ${blocked.length === 1 ? `the profile ${names} may use` : `the profiles ${names} may use`}. ` +
        'Choose another account there first (Profiles, Edit), or take the server out of the profile.',
      'conflict',
    );
  }
}

/** Account rules a request gives: each server listed in the profile, each account one it has. */
function checkAccountRules(
  rules: Record<string, { default?: string; only?: string[] }> | undefined,
  servers: readonly string[],
  config: McpierConfig,
): Record<string, { default?: string; only?: string[] }> | undefined {
  if (rules === undefined) return undefined;
  const problems: string[] = [];
  for (const [server, rule] of Object.entries(rules)) {
    const entry = config.servers.find((candidate) => candidate.name === server);
    if (!entry || !servers.includes(server)) {
      problems.push(`accounts.${server}: the profile does not list "${server}"`);
      continue;
    }
    const names = accountNames(entry);
    for (const account of [...(rule.default ? [rule.default] : []), ...(rule.only ?? [])]) {
      if (!names.includes(account))
        problems.push(`accounts.${server}: "${server}" has no account named "${account}"`);
    }
    if (rule.default && rule.only?.length && !rule.only.includes(rule.default)) {
      problems.push(`accounts.${server}: the default account "${rule.default}" must be one of "only"`);
    }
  }
  if (problems.length > 0) throw new InvalidRequestError('The profile is invalid.', problems);
  return rules;
}

/** Each server's named profiles, for the server list and detail. */
export function profilesByServer(profiles: readonly ProfileEntry[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const profile of profiles) {
    for (const server of profile.servers) map.set(server, [...(map.get(server) ?? []), profile.name]);
  }
  return map;
}

export function registerProfileRoutes(app: Hono, services: AppServices, _logger: Logger): void {
  const { config, manager } = services;

  const info = (profile: ProfileEntry | undefined, lastCalls?: Map<string, number>): ProfileInfo => {
    const name = profile?.name ?? DEFAULT_PROFILE;
    const view = profileView(manager, (wanted) => config.profile(wanted), name);
    const last = (lastCalls ?? services.callLog?.lastCallByProfile())?.get(name);
    return {
      name,
      ...(profile?.description ? { description: profile.description } : {}),
      builtIn: profile === undefined,
      servers: profile ? [...profile.servers] : config.config.servers.map((server) => server.name),
      enabledTools: view.tools.length,
      endpoint: profileEndpointUrl(services.port, name),
      ...(last !== undefined ? { lastCallAt: new Date(last).toISOString() } : {}),
      ...(profile?.accounts ? { accounts: profile.accounts } : {}),
    };
  };

  const find = (name: string): ProfileEntry | undefined => {
    if (name === DEFAULT_PROFILE) return undefined;
    const profile = config.profile(name);
    if (!profile) throw new NotFoundError(`No profile named "${name}".`);
    return profile;
  };

  const refuseDefault = (name: string, action: string) => {
    if (name === DEFAULT_PROFILE) {
      throw new InvalidRequestError(
        `The default profile is built in (every enabled server) and cannot be ${action}.`,
      );
    }
  };

  app.get(PROFILE_PATHS.list, (c) => {
    const lastCalls = services.callLog?.lastCallByProfile();
    const body: ProfileListResponse = {
      profiles: [info(undefined, lastCalls), ...config.profiles.map((profile) => info(profile, lastCalls))],
    };
    return c.json(body);
  });

  app.post(PROFILE_PATHS.list, async (c) => {
    const request = ProfileCreateRequestSchema.safeParse(await readJson(c));
    if (!request.success) throw new InvalidRequestError('The profile is invalid.', problemsOf(request.error));
    const { name, description, servers, accounts } = request.data;
    if (config.profile(name)) throw new ConflictError(`A profile named "${name}" already exists.`, 'exists');
    await config.update((draft) => {
      const checked = checkServers(servers, draft);
      const rules = checkAccountRules(accounts, checked, draft);
      const profile = stored({
        name,
        ...(description ? { description } : {}),
        servers: checked,
        ...(rules ? { accounts: rules } : {}),
      });
      rawProfiles(draft).push(profile);
    });
    return c.json({ profile: info(find(name)) } satisfies ProfileResponse, 201);
  });

  app.get(PROFILE_PATHS.one(':name'), (c) => {
    const name = c.req.param('name') ?? '';
    return c.json({ profile: info(find(name)) } satisfies ProfileResponse);
  });

  app.put(PROFILE_PATHS.one(':name'), async (c) => {
    const name = c.req.param('name') ?? '';
    refuseDefault(name, 'changed');
    find(name);
    const request = ProfileReplaceRequestSchema.safeParse(await readJson(c));
    if (!request.success) throw new InvalidRequestError('The profile is invalid.', problemsOf(request.error));
    const { name: newName, description, servers, accounts } = request.data;
    if (newName !== undefined && newName !== name) {
      // The name is part of the URL clients are configured with.
      throw new InvalidRequestError('The profile is invalid.', [
        `name: must stay "${name}"; a profile cannot be renamed (create a new profile and delete this one)`,
      ]);
    }
    await config.update((draft) => {
      const checked = checkServers(servers, draft);
      // Left out: the profile keeps the account rules it has (for the servers it still lists).
      const rules = checkAccountRules(accounts, checked, draft) ?? config.profile(name)?.accounts;
      const profile = stored({
        name,
        ...(description ? { description } : {}),
        servers: checked,
        ...(rules ? { accounts: rules } : {}),
      });
      const list = rawProfiles(draft);
      // Every entry of that name is replaced by this one, where the first one was.
      const at = list.findIndex((entry) => named(entry, name));
      const rest = list.filter((entry) => !named(entry, name));
      rest.splice(at, 0, profile);
      draft.profiles = rest;
    });
    return c.json({ profile: info(find(name)) } satisfies ProfileResponse);
  });

  app.delete(PROFILE_PATHS.one(':name'), async (c) => {
    const name = c.req.param('name') ?? '';
    refuseDefault(name, 'deleted');
    find(name);
    // Its legacy sessions end and its path answers 404 once the change is applied (gateway.ts).
    await config.update((draft) => {
      draft.profiles = rawProfiles(draft).filter((entry) => !named(entry, name));
      OwnSkills.withoutProfile(draft, name);
    });
    return c.json({ removed: name } satisfies ProfileRemovedResponse);
  });
}

/**
 * Adds a new server to named profiles in the same config write that adds it (`POST /api/servers`
 * with `profiles`). Unknown profiles are refused before anything is written.
 */
export function addToProfiles(draft: McpierConfig, server: string, profiles: readonly string[]): void {
  if (profiles.length === 0) return;
  const list = rawProfiles(draft);
  for (const name of profiles) {
    const entry = list.find((candidate) => named(candidate, name)) as { servers?: unknown } | undefined;
    if (!entry) continue;
    const servers = Array.isArray(entry.servers) ? (entry.servers as unknown[]) : [];
    if (!servers.includes(server)) entry.servers = [...servers, server];
  }
}

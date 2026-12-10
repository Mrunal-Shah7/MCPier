import { z } from 'zod';
import { formatConfigPath } from './config.js';
import { slugProblem } from './slug.js';
import type { ProfileAccountRule } from './accounts.js';

/** The built-in profile: every enabled server. Never stored in config. */
export const DEFAULT_PROFILE = 'default';

/** Where a named profile's clients connect: `/mcp/p/<name>`. */
export const PROFILE_PATH_PREFIX = '/mcp/p/';

/** The client endpoint path for a profile (`/mcp` for the default profile). */
export function profileEndpointPath(profile: string = DEFAULT_PROFILE): string {
  return profile === DEFAULT_PROFILE ? '/mcp' : `${PROFILE_PATH_PREFIX}${profile}`;
}

/** The full client endpoint URL of a profile on this machine. */
export function profileEndpointUrl(port: number, profile: string = DEFAULT_PROFILE): string {
  return `http://127.0.0.1:${port}${profileEndpointPath(profile)}`;
}

/** Why a profile name cannot be used, or undefined. The slug rule of server names, and not "default". */
export function profileNameProblem(name: string): string | undefined {
  const slug = slugProblem(name);
  if (slug) return slug;
  if (name === DEFAULT_PROFILE)
    return `"${DEFAULT_PROFILE}" is the built-in profile (every enabled server) and cannot be created or changed`;
  return undefined;
}

/** A named profile as stored in `config.json`. */
export interface ProfileEntry {
  name: string;
  description?: string;
  servers: string[];
  /** By server name: the account its calls use by default, and the only ones they may use. */
  accounts?: Record<string, ProfileAccountRule>;
}

const profileName = z.string({ error: 'is required' }).superRefine((value, ctx) => {
  const problem = profileNameProblem(value);
  if (problem) ctx.addIssue({ code: 'custom', message: problem });
});

const accountRules = z
  .record(
    z.string(),
    z.object({
      default: z.string({ error: 'must be an account name' }).optional(),
      only: z.array(z.string({ error: 'must be account names' })).optional(),
    }),
  )
  .optional();

/** A profile sent to the admin API (create). Unknown server names are checked by the route. */
export const ProfileCreateRequestSchema = z.object({
  name: profileName,
  description: z
    .string({ error: 'must be text' })
    .max(500, { error: 'must be at most 500 characters' })
    .optional(),
  servers: z.array(z.string({ error: 'must be server names' })).default([]),
  /** By server name: its default account in this profile, and the only accounts allowed. */
  accounts: accountRules,
});
export type ProfileCreateRequest = z.input<typeof ProfileCreateRequestSchema>;

/** `PUT /api/profiles/:name`: the whole profile except its name (a different name is refused). */
export const ProfileReplaceRequestSchema = z.object({
  name: z.string().optional(),
  description: z
    .string({ error: 'must be text' })
    .max(500, { error: 'must be at most 500 characters' })
    .optional(),
  servers: z.array(z.string({ error: 'must be server names' })),
  /** Left out: the profile keeps its account rules. */
  accounts: accountRules,
});
export type ProfileReplaceRequest = z.input<typeof ProfileReplaceRequestSchema>;

/** The profiles a config really has, and what was wrong with the rest. */
export interface ResolvedProfiles {
  /** Valid named profiles in file order; each lists only servers that exist. */
  profiles: ProfileEntry[];
  /** Plain-words problems with their JSON path; none of them stops the gateway. */
  problems: string[];
}

/**
 * Reads the `profiles` list of a config as written (by hand or by MCPier). A problem in one
 * profile never invalidates the servers or the other profiles:
 *
 * - a profile with a bad or reserved name, a duplicate name, or fields of the wrong type is
 *   ignored as a whole;
 * - a server name that does not exist is ignored (the rest of the profile stays);
 * - a server listed twice counts once.
 */
export function resolveProfiles(raw: unknown, serverNames: readonly string[]): ResolvedProfiles {
  const problems: string[] = [];
  const profiles: ProfileEntry[] = [];
  if (raw === undefined) return { profiles, problems };
  if (!Array.isArray(raw)) {
    return { profiles, problems: ['profiles: must be a list of profiles; every profile is ignored'] };
  }
  const known = new Set(serverNames);
  const seen = new Map<string, number>();
  raw.forEach((value: unknown, index) => {
    const at = (...path: (string | number)[]) => formatConfigPath(['profiles', index, ...path]);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      problems.push(`${at()}: must be an object with "name" and "servers"; this profile is ignored`);
      return;
    }
    const entry = value as Record<string, unknown>;
    if (typeof entry.name !== 'string') {
      problems.push(`${at('name')}: is required (text); this profile is ignored`);
      return;
    }
    const nameProblem = profileNameProblem(entry.name);
    if (nameProblem) {
      problems.push(`${at('name')}: ${nameProblem}; this profile is ignored`);
      return;
    }
    const earlier = seen.get(entry.name);
    if (earlier !== undefined) {
      problems.push(
        `${at('name')}: duplicates the name of profiles[${earlier}] ("${entry.name}"); profile names must be unique, so this one is ignored`,
      );
      return;
    }
    if (entry.description !== undefined && typeof entry.description !== 'string') {
      problems.push(`${at('description')}: must be text; this profile is ignored`);
      return;
    }
    const servers = entry.servers ?? [];
    if (!Array.isArray(servers) || servers.some((server) => typeof server !== 'string')) {
      problems.push(`${at('servers')}: must be a list of server names; this profile is ignored`);
      return;
    }
    seen.set(entry.name, index);
    const kept: string[] = [];
    (servers as string[]).forEach((server, position) => {
      if (!known.has(server)) {
        problems.push(
          `${at('servers', position)}: there is no server named "${server}"; this name is ignored`,
        );
      } else if (!kept.includes(server)) kept.push(server);
    });
    const accounts = profileAccounts(entry.accounts, kept, (...path) => at('accounts', ...path), problems);
    profiles.push({
      name: entry.name,
      ...(typeof entry.description === 'string' && entry.description !== ''
        ? { description: entry.description }
        : {}),
      servers: kept,
      ...(accounts ? { accounts } : {}),
    });
  });
  return { profiles, problems };
}

/**
 * A profile's account rules, kept for servers it lists. A rule in the wrong shape is ignored with
 * a problem (the rest of the profile stays); account names are checked when a call uses them.
 */
function profileAccounts(
  raw: unknown,
  servers: readonly string[],
  at: (...path: (string | number)[]) => string,
  problems: string[],
): Record<string, ProfileAccountRule> | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    problems.push(`${at()}: must be an object of rules by server name; the rules are ignored`);
    return undefined;
  }
  const rules: Record<string, ProfileAccountRule> = {};
  for (const [server, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!servers.includes(server)) {
      problems.push(`${at(server)}: the profile does not list "${server}"; this rule is ignored`);
      continue;
    }
    const rule = value as { default?: unknown; only?: unknown } | null;
    const okDefault = rule?.default === undefined || typeof rule.default === 'string';
    const okOnly =
      rule?.only === undefined ||
      (Array.isArray(rule.only) && rule.only.every((name) => typeof name === 'string'));
    if (typeof rule !== 'object' || rule === null || Array.isArray(rule) || !okDefault || !okOnly) {
      problems.push(
        `${at(server)}: must be { "default": "<account>", "only": ["<account>", …] }; this rule is ignored`,
      );
      continue;
    }
    rules[server] = {
      ...(typeof rule.default === 'string' ? { default: rule.default } : {}),
      ...(Array.isArray(rule.only) && rule.only.length > 0 ? { only: [...(rule.only as string[])] } : {}),
    };
  }
  return Object.keys(rules).length > 0 ? rules : undefined;
}

/**
 * The profile name in a client endpoint path, or why there is none. `/mcp` is the default
 * profile; `/mcp/p/<name>` a named one (`/mcp/p/default` is the default profile too). The path
 * must be exactly that: no trailing slash, no further segment, no encoded character. Whether
 * the profile exists is the caller's question.
 */
export function profileFromPath(pathname: string): { profile: string } | { problem: string } {
  if (pathname === '/mcp') return { profile: DEFAULT_PROFILE };
  if (!pathname.startsWith(PROFILE_PATH_PREFIX)) return { problem: 'not a profile path' };
  const name = pathname.slice(PROFILE_PATH_PREFIX.length);
  if (name === DEFAULT_PROFILE) return { profile: DEFAULT_PROFILE };
  if (slugProblem(name)) return { problem: 'not a profile name' };
  return { profile: name };
}

// ---- The admin API (all under /api, token or cookie)

/** Profile routes. `:name` may be `default` for reading only. */
export const PROFILE_PATHS = {
  /** `GET` the list (default first), `POST` a new profile. */
  list: '/api/profiles',
  /** `GET` one, `PUT` its description and servers, `DELETE` it. */
  one: (name: string) => `/api/profiles/${name.startsWith(':') ? name : encodeURIComponent(name)}`,
} as const;

/** One profile as the admin API shows it. */
export interface ProfileInfo {
  name: string;
  description?: string;
  /** The default profile: every enabled server, built in, never stored or changed. */
  builtIn: boolean;
  /** Server names in the profile (for the default profile: every server). */
  servers: string[];
  /** Enabled tools on the profile's enabled servers: what its clients can search and call. */
  enabledTools: number;
  /** The client endpoint URL for this profile. */
  endpoint: string;
  /** The last call recorded through this profile (ISO 8601), if the call log has one. */
  lastCallAt?: string;
  /** Its account rules, by server name. */
  accounts?: Record<string, ProfileAccountRule>;
}

/** `GET /api/profiles` */
export interface ProfileListResponse {
  profiles: ProfileInfo[];
}

/** `GET`, `POST` and `PUT /api/profiles/:name` */
export interface ProfileResponse {
  profile: ProfileInfo;
}

/** `DELETE /api/profiles/:name` */
export interface ProfileRemovedResponse {
  removed: string;
}

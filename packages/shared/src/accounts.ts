// Several accounts per server. The server entry's own credentials are its "default" account;
// `accounts` adds more, each with its own values for some env variables (stdio) or headers
// (http) and its own way of signing in (http: headers, or its own OAuth sign-in; change 022). Each account in use runs its own connection;
// one other than the default starts the first time a call uses it. A call names the account,
// or gets the default: the profile's for that server, else the server's `defaultAccount`, else
// "default". A profile can also limit which accounts its clients may use.
import { DEFAULT_ACCOUNT, type OAuthClientConfig, type ServerAccount, type ServerEntry } from './config.js';
import { isSecretRef } from './secrets.js';
import type { ServerStatusInfo } from './servers.js';
import { isSlug } from './slug.js';

export { DEFAULT_ACCOUNT };

/** Every account of a server: "default" first, then the entry's `accounts` in order. */
export function accountNames(entry: Pick<ServerEntry, 'accounts'>): string[] {
  return [DEFAULT_ACCOUNT, ...(entry.accounts ?? []).map((account) => account.name)];
}

/** The account a server uses when a call names none (without a profile's choice). */
export function serverDefaultAccount(entry: Pick<ServerEntry, 'accounts' | 'defaultAccount'>): string {
  const wanted = entry.defaultAccount;
  return wanted && accountNames(entry).includes(wanted) ? wanted : DEFAULT_ACCOUNT;
}

/** One account's settings, or undefined for "default" (the entry itself) or an unknown name. */
export function findAccount(entry: Pick<ServerEntry, 'accounts'>, name: string): ServerAccount | undefined {
  return (entry.accounts ?? []).find((account) => account.name === name);
}

/** How one account signs in: stdio never uses OAuth; "default" is the server's; another its own, else the server's. */
export function accountAuth(server: ServerEntry, account: string): 'none' | 'oauth' {
  if (server.transport !== 'http') return 'none';
  const own = account === DEFAULT_ACCOUNT ? undefined : findAccount(server, account)?.auth;
  return own ?? server.auth;
}

/** Whether a server has anything a second account could set: an env variable (stdio), a header or OAuth (http). */
export function canAddAccount(server: ServerEntry): boolean {
  if (server.transport === 'stdio') return Object.keys(server.env ?? {}).length > 0;
  return Object.keys(server.headers ?? {}).length > 0 || server.auth === 'oauth';
}

/**
 * The server's headers an OAuth account of a header server does not send: `Authorization` (any
 * case) and every header holding a secret reference. The server's credentials never travel with
 * another login's token.
 */
function withoutCredentials(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).filter(
      ([key, value]) => key.toLowerCase() !== 'authorization' && !isSecretRef(value, 'header'),
    ),
  );
}

/** Two spellings of one header (`Authorization`, `authorization`) in the same list, if there are. */
export function headerTwice(headers: Record<string, string> | undefined): string | undefined {
  const seen = new Set<string>();
  for (const key of Object.keys(headers ?? {})) {
    if (seen.has(key.toLowerCase())) return key;
    seen.add(key.toLowerCase());
  }
  return undefined;
}

/** The account's headers over the server's. Header names ignore case, so `authorization` replaces `Authorization`. */
function mergeHeaders(
  base: Record<string, string>,
  own: Record<string, string> | undefined,
): Record<string, string> {
  const replaced = new Set(Object.keys(own ?? {}).map((key) => key.toLowerCase()));
  return {
    ...Object.fromEntries(Object.entries(base).filter(([key]) => !replaced.has(key.toLowerCase()))),
    ...own,
  };
}

/** An OAuth account's client settings, field by field: its own, else an OAuth server's. */
function accountOAuth(server: ServerEntry & { transport: 'http' }, own: OAuthClientConfig | undefined) {
  const base = server.auth === 'oauth' ? server.oauth : undefined;
  const client = own?.clientId !== undefined ? own : base;
  const scopes = own?.scopes ?? base?.scopes;
  const oauth: OAuthClientConfig = {
    ...(client?.clientId !== undefined ? { clientId: client.clientId } : {}),
    ...(client?.clientId !== undefined && client.clientSecret !== undefined
      ? { clientSecret: client.clientSecret }
      : {}),
    ...(scopes !== undefined ? { scopes } : {}),
  };
  return Object.keys(oauth).length > 0 ? oauth : undefined;
}

/**
 * The entry one account runs with: the server's, with the account's env or header values over
 * it, and its own way of signing in. Its name is the account's connection name
 * (`server@account`), which also names its log and its OAuth sign-in.
 */
export function accountEntry(entry: ServerEntry, account: string): ServerEntry {
  if (account === DEFAULT_ACCOUNT) return entry;
  const settings = findAccount(entry, account);
  if (!settings) return entry;
  const name = accountConnectionName(entry.name, account);
  if (entry.transport === 'stdio') return { ...entry, name, env: { ...entry.env, ...settings.env } };
  const auth = accountAuth(entry, account);
  if (settings.auth === undefined) {
    // It follows its server, with its own OAuth client when it has one and the server uses OAuth.
    const own = entry.auth === 'oauth' && settings.oauth ? accountOAuth(entry, settings.oauth) : undefined;
    return {
      ...entry,
      name,
      headers: mergeHeaders(entry.headers, settings.headers),
      ...(own ? { oauth: own } : {}),
    };
  }
  const inherited =
    auth === 'oauth' && entry.auth !== 'oauth' ? withoutCredentials(entry.headers) : entry.headers;
  const { oauth: _serverOAuth, ...rest } = entry;
  const oauth = auth === 'oauth' ? accountOAuth(entry, settings.oauth) : undefined;
  return {
    ...rest,
    name,
    auth,
    headers: mergeHeaders(inherited, settings.headers),
    ...(oauth ? { oauth } : {}),
  };
}

/** The name of one account's connection: the server name for "default", else `server@account`. */
export function accountConnectionName(server: string, account: string = DEFAULT_ACCOUNT): string {
  return account === DEFAULT_ACCOUNT ? server : `${server}@${account}`;
}

/** The server and account of a connection name (`server@account`, or a plain server name). */
export function parseConnectionName(name: string): { server: string; account: string } {
  const at = name.indexOf('@');
  return at === -1
    ? { server: name, account: DEFAULT_ACCOUNT }
    : { server: name.slice(0, at), account: name.slice(at + 1) };
}

/** A server name, or `server@account` with both parts server-name slugs (a connection name). */
export function isConnectionName(name: string): boolean {
  const { server, account } = parseConnectionName(name);
  return isSlug(server) && isSlug(account) && (name.includes('@') ? account !== DEFAULT_ACCOUNT : true);
}

/** What the dashboard and CLI see of one account. */
export interface AccountSummary {
  name: string;
  label?: string;
  /** The account calls use when they name none (and no profile chooses another). */
  default: boolean;
  /** Its connection's status; `stopped` until a call first uses it. */
  status: ServerStatusInfo;
  /** How it signs in: "none" is its headers (change 022). */
  auth: 'none' | 'oauth';
  /** It signs in with OAuth (`auth === "oauth"`). */
  oauth: boolean;
  /** The env variables (stdio) or headers (http) it sets itself. */
  overrides: string[];
}

/** `POST /api/servers/:name/accounts` */
export interface AccountCreateRequest {
  name: string;
  label?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  auth?: 'none' | 'oauth';
  oauth?: OAuthClientConfig;
}

/**
 * `PATCH /api/servers/:name/accounts/:account`: each field given replaces the stored one; `null`
 * removes it (`auth: null` makes the account follow its server).
 */
export interface AccountUpdateRequest {
  label?: string | null;
  env?: Record<string, string> | null;
  headers?: Record<string, string> | null;
  auth?: 'none' | 'oauth' | null;
  oauth?: OAuthClientConfig | null;
}

export interface AccountListResponse {
  server: string;
  defaultAccount: string;
  accounts: AccountSummary[];
  /** Whether Add account applies: the server has an env variable, a header or OAuth. */
  canAdd: boolean;
  /** The server's transport: only a remote server's accounts choose how they sign in. */
  transport: 'stdio' | 'http';
}

export const ACCOUNT_API_PATHS = {
  list: (server: string) => `/api/servers/${encodeURIComponent(server)}/accounts`,
  account: (server: string, account: string) =>
    `/api/servers/${encodeURIComponent(server)}/accounts/${encodeURIComponent(account)}`,
  start: (server: string, account: string) =>
    `/api/servers/${encodeURIComponent(server)}/accounts/${encodeURIComponent(account)}/start`,
  defaultAccount: (server: string) => `/api/servers/${encodeURIComponent(server)}/accounts/default`,
} as const;

/** A profile's rule for one server's accounts. */
export interface ProfileAccountRule {
  /** The account this profile's calls use when they name none. */
  default?: string;
  /** Only these accounts may be used through this profile. */
  only?: string[];
}

/**
 * Which account a call uses, or why it cannot: the account it names (which must exist, and be
 * allowed by the profile), else the profile's default for that server, else the server's.
 */
export function chooseAccount(
  entry: Pick<ServerEntry, 'name' | 'accounts' | 'defaultAccount'>,
  requested: string | undefined,
  rule?: ProfileAccountRule,
): { account: string } | { problem: string } {
  const names = accountNames(entry);
  const allowed = rule?.only?.length ? names.filter((name) => rule.only!.includes(name)) : names;
  const listed = (list: string[]) => list.map((name) => `"${name}"`).join(', ');
  if (requested !== undefined) {
    if (!names.includes(requested)) {
      return {
        problem: `The server "${entry.name}" has no account named "${requested}". Its accounts: ${listed(allowed)}.`,
      };
    }
    if (!allowed.includes(requested)) {
      return {
        problem: `The account "${requested}" of "${entry.name}" is not available through this profile. Use: ${listed(allowed)}.`,
      };
    }
    return { account: requested };
  }
  const preferred = [rule?.default, serverDefaultAccount(entry), DEFAULT_ACCOUNT];
  const chosen = preferred.find((name): name is string => name !== undefined && allowed.includes(name));
  if (chosen) return { account: chosen };
  if (allowed.length > 0) return { account: allowed[0]! };
  return { problem: `No account of "${entry.name}" is available through this profile.` };
}

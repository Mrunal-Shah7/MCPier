// A server's accounts over the admin API: list them with their status, add one (its own values
// for some env variables or headers, and its own way of signing in; secrets as `secret:<name>`
// references), replace, change or remove one, choose the default, and connect one now instead of
// on its first call. Accounts live in the server's entry, so every change is a config change
// (validated, then applied). A change that takes an account out of OAuth revokes and forgets its
// sign-in once written (change 022).
import type { Context, Hono } from 'hono';
import {
  canAddAccount,
  DEFAULT_ACCOUNT,
  findAccount,
  OAuthClientSchema,
  serverDefaultAccount,
  unknownEntryKeys,
  type AccountListResponse,
  type McpierConfig,
  type OAuthClientConfig,
  type ServerAccount,
  type ServerEntry,
} from '@mcpier/shared';
import { ConflictError, InvalidRequestError, NotFoundError } from '../manager/errors.js';
import type { AppServices } from './app.js';
import { removeAccountFromProfiles } from './profile-routes.js';
import { refuseHeaderTwice } from './routes.js';

async function body(c: Context): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = JSON.parse((await c.req.text()) || '{}');
  } catch {
    throw new InvalidRequestError('The request body must be a JSON object.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new InvalidRequestError('The request body must be a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

function stringMap(value: unknown, field: string): Record<string, string> | undefined {
  if (value === undefined) return undefined;
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.values(value).some((item) => typeof item !== 'string')
  ) {
    throw new InvalidRequestError(`"${field}" must be an object of text values.`);
  }
  return value as Record<string, string>;
}

function authOf(value: unknown): 'none' | 'oauth' | undefined {
  if (value === undefined) return undefined;
  if (value !== 'none' && value !== 'oauth')
    throw new InvalidRequestError('"auth" must be "none" or "oauth".');
  return value;
}

/** An account's own OAuth client settings; a client secret only as a `secret:<name>` reference. */
function oauthOf(value: unknown): OAuthClientConfig | undefined {
  if (value === undefined) return undefined;
  const parsed = OAuthClientSchema.safeParse(value);
  if (!parsed.success) {
    throw new InvalidRequestError(
      'The OAuth settings are invalid.',
      parsed.error.issues.map((issue) => `oauth.${issue.path.join('.')}: ${issue.message}`),
    );
  }
  return parsed.data;
}

/** The account as stored: no empty label or empty value maps; `oauth` only while it signs in with OAuth. */
function accountOf(name: string, request: Record<string, unknown>): ServerAccount {
  if (request.label !== undefined && typeof request.label !== 'string') {
    throw new InvalidRequestError('"label" must be text.');
  }
  const env = stringMap(request.env, 'env');
  const headers = stringMap(request.headers, 'headers');
  const auth = authOf(request.auth);
  const oauth = auth === 'none' ? undefined : oauthOf(request.oauth);
  return {
    name,
    ...(typeof request.label === 'string' && request.label.trim() ? { label: request.label.trim() } : {}),
    ...(env && Object.keys(env).length > 0 ? { env } : {}),
    ...(headers && Object.keys(headers).length > 0 ? { headers } : {}),
    ...(auth ? { auth } : {}),
    ...(oauth && Object.keys(oauth).length > 0 ? { oauth } : {}),
  };
}

/** The refusal when a server has nothing a second account could set. */
function noCredentialsMessage(entry: ServerEntry): string {
  return entry.transport === 'stdio'
    ? `${entry.name} uses no credentials, so a second account has nothing of its own to set. Add an environment variable first.`
    : `${entry.name} uses no credentials, so a second account has nothing of its own to set. Add a header or switch it to OAuth first.`;
}

/** The route patterns (ACCOUNT_API_PATHS encodes its parts, so they are written out here). */
const ROUTES = {
  list: '/api/servers/:name/accounts',
  defaultAccount: '/api/servers/:name/accounts/default',
  account: '/api/servers/:name/accounts/:account',
  start: '/api/servers/:name/accounts/:account/start',
} as const;

export function registerAccountRoutes(app: Hono, services: AppServices): void {
  const { manager, config, oauth } = services;

  const list = (server: string): AccountListResponse => ({
    server,
    defaultAccount: serverDefaultAccount(manager.entry(server)),
    accounts: manager.accounts(server),
    canAdd: canAddAccount(manager.entry(server)),
    transport: manager.entry(server).transport,
  });

  /** The "not used by MCPier" warnings of the server's entry, after a change. */
  const warnings = (server: string) =>
    unknownEntryKeys(manager.entry(server) as unknown as Record<string, unknown>).map(
      (key) => `${key}: not used by MCPier`,
    );

  const serverOf = (c: Context) => {
    const name = c.req.param('name') ?? '';
    if (!manager.has(name)) throw new NotFoundError(`No server named "${name}".`);
    return name;
  };

  // Every account change: the sign-ins it takes out of OAuth are revoked and forgotten once it is written.
  const edit = async (
    server: string,
    change: (accounts: ServerAccount[], entry: McpierConfig['servers'][number], draft: McpierConfig) => void,
  ) => {
    const release = await oauth.beforeChange(manager.entry(server));
    await write(server, change);
    await release(manager.entry(server));
  };

  const write = (
    server: string,
    change: (accounts: ServerAccount[], entry: McpierConfig['servers'][number], draft: McpierConfig) => void,
  ) =>
    config.update((draft) => {
      const entry = draft.servers.find((candidate) => candidate.name === server);
      if (!entry) throw new NotFoundError(`No server named "${server}".`);
      const accounts = [...(entry.accounts ?? [])];
      change(accounts, entry, draft);
      if (accounts.length > 0) entry.accounts = accounts;
      else delete entry.accounts;
      refuseHeaderTwice(entry);
      if (
        entry.defaultAccount !== undefined &&
        !accounts.some((account) => account.name === entry.defaultAccount)
      ) {
        delete entry.defaultAccount;
      }
    });

  app.get(ROUTES.list, (c) => c.json(list(serverOf(c))));

  app.post(ROUTES.list, async (c) => {
    const server = serverOf(c);
    const request = await body(c);
    if (typeof request.name !== 'string' || !request.name)
      throw new InvalidRequestError('"name" is required.');
    const name = request.name;
    if (name === DEFAULT_ACCOUNT || findAccount(manager.entry(server), name)) {
      throw new ConflictError(`"${server}" already has an account named "${name}".`, 'exists');
    }
    if (!canAddAccount(manager.entry(server))) {
      throw new ConflictError(noCredentialsMessage(manager.entry(server)), 'no_credentials');
    }
    await edit(server, (accounts) => accounts.push(accountOf(name, request)));
    return c.json({ ...list(server), warnings: warnings(server) }, 201);
  });

  app.put(ROUTES.defaultAccount, async (c) => {
    const server = serverOf(c);
    const request = await body(c);
    const account = request.account;
    if (typeof account !== 'string') throw new InvalidRequestError('"account" is required.');
    if (account !== DEFAULT_ACCOUNT && !findAccount(manager.entry(server), account)) {
      throw new NotFoundError(`"${server}" has no account named "${account}".`);
    }
    await edit(server, (_accounts, entry) => {
      if (account === DEFAULT_ACCOUNT) delete entry.defaultAccount;
      else entry.defaultAccount = account;
    });
    return c.json(list(server));
  });

  const accountOfRoute = (c: Context) => {
    const server = serverOf(c);
    const account = c.req.param('account') ?? '';
    if (account === DEFAULT_ACCOUNT) {
      throw new InvalidRequestError(
        `"${DEFAULT_ACCOUNT}" is the server's own account: edit the server instead.`,
      );
    }
    if (!findAccount(manager.entry(server), account)) {
      throw new NotFoundError(`"${server}" has no account named "${account}".`);
    }
    return { server, account };
  };

  app.put(ROUTES.account, async (c) => {
    const { server, account } = accountOfRoute(c);
    const request = await body(c);
    await edit(server, (accounts) => {
      const index = accounts.findIndex((entry) => entry.name === account);
      accounts[index] = accountOf(account, request);
    });
    return c.json({ ...list(server), warnings: warnings(server) });
  });

  // Change some fields: each one given replaces the stored one; null removes it.
  app.patch(ROUTES.account, async (c) => {
    const { server, account } = accountOfRoute(c);
    const request = await body(c);
    const transport = manager.entry(server).transport;
    if (transport === 'stdio' && request.headers != null) {
      throw new InvalidRequestError('"headers" is for remote servers; a stdio account sets "env".');
    }
    if (transport === 'http' && request.env != null) {
      throw new InvalidRequestError('"env" is for stdio servers; a remote account sets "headers".');
    }
    const known = ['label', 'env', 'headers', 'auth', 'oauth'];
    const unknown = Object.keys(request).filter((key) => !known.includes(key));
    if (unknown.length > 0) {
      throw new InvalidRequestError(`Unknown fields: ${unknown.map((key) => `"${key}"`).join(', ')}.`);
    }
    await edit(server, (accounts) => {
      const index = accounts.findIndex((entry) => entry.name === account);
      const merged: Record<string, unknown> = { ...accounts[index] };
      for (const [key, value] of Object.entries(request)) {
        if (value === null) delete merged[key];
        else merged[key] = value;
      }
      // Signing in with headers keeps no OAuth settings of its own.
      if (merged.auth === 'none') delete merged.oauth;
      accounts[index] = accountOf(account, merged);
    });
    return c.json({ ...list(server), warnings: warnings(server) });
  });

  app.delete(ROUTES.account, async (c) => {
    const { server, account } = accountOfRoute(c);
    await edit(server, (accounts, _entry, draft) => {
      removeAccountFromProfiles(draft, server, account);
      accounts.splice(
        accounts.findIndex((entry) => entry.name === account),
        1,
      );
    });
    return c.json(list(server));
  });

  // Connect now (it would otherwise connect on its first call), e.g. to sign in or check it.
  app.post(ROUTES.start, async (c) => {
    const server = serverOf(c);
    const account = c.req.param('account') ?? '';
    await manager.useAccount(server, account);
    return c.json(list(server));
  });
}

// A server's accounts over the admin API: list them with their status, add one (its own values
// for some env variables or headers; secrets as `secret:<name>` references), replace or remove
// one, choose the default, and connect one now instead of on its first call. Accounts live in
// the server's entry, so every change is a config change (validated, then applied).
import type { Context, Hono } from 'hono';
import {
  DEFAULT_ACCOUNT,
  findAccount,
  serverDefaultAccount,
  type AccountListResponse,
  type McpierConfig,
  type ServerAccount,
} from '@mcpier/shared';
import { ConflictError, InvalidRequestError, NotFoundError } from '../manager/errors.js';
import type { AppServices } from './app.js';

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

/** The account as stored: no empty label or empty value maps. */
function accountOf(name: string, request: Record<string, unknown>): ServerAccount {
  if (request.label !== undefined && typeof request.label !== 'string') {
    throw new InvalidRequestError('"label" must be text.');
  }
  const env = stringMap(request.env, 'env');
  const headers = stringMap(request.headers, 'headers');
  return {
    name,
    ...(typeof request.label === 'string' && request.label.trim() ? { label: request.label.trim() } : {}),
    ...(env && Object.keys(env).length > 0 ? { env } : {}),
    ...(headers && Object.keys(headers).length > 0 ? { headers } : {}),
  };
}

/** The route patterns (ACCOUNT_API_PATHS encodes its parts, so they are written out here). */
const ROUTES = {
  list: '/api/servers/:name/accounts',
  defaultAccount: '/api/servers/:name/accounts/default',
  account: '/api/servers/:name/accounts/:account',
  start: '/api/servers/:name/accounts/:account/start',
} as const;

export function registerAccountRoutes(app: Hono, services: AppServices): void {
  const { manager, config } = services;

  const list = (server: string): AccountListResponse => ({
    server,
    defaultAccount: serverDefaultAccount(manager.entry(server)),
    accounts: manager.accounts(server),
  });

  const serverOf = (c: Context) => {
    const name = c.req.param('name') ?? '';
    if (!manager.has(name)) throw new NotFoundError(`No server named "${name}".`);
    return name;
  };

  const edit = (
    server: string,
    change: (accounts: ServerAccount[], entry: McpierConfig['servers'][number]) => void,
  ) =>
    config.update((draft) => {
      const entry = draft.servers.find((candidate) => candidate.name === server);
      if (!entry) throw new NotFoundError(`No server named "${server}".`);
      const accounts = [...(entry.accounts ?? [])];
      change(accounts, entry);
      if (accounts.length > 0) entry.accounts = accounts;
      else delete entry.accounts;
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
    await edit(server, (accounts) => accounts.push(accountOf(name, request)));
    return c.json(list(server), 201);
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
    return c.json(list(server));
  });

  app.delete(ROUTES.account, async (c) => {
    const { server, account } = accountOfRoute(c);
    await edit(server, (accounts) => {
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

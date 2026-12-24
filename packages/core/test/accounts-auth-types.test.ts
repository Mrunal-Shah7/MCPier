// Change 022: accounts with their own way of signing in, against the OAuth fixture. A server that
// takes an API key header (the fixture's `apiKey`) gets an OAuth account, and an OAuth server a
// header account; an account may use its own client; leaving OAuth revokes and forgets the
// sign-in; the chat's sign-in link and list_servers follow each account's own way.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeSecretStore } from '@mcpier/core';
import { waitForStatus } from '../../../test/helpers/gateway.js';
import {
  ACCOUNT_API_PATHS,
  AUTH_API_PATHS,
  type AccountListResponse,
  type AuthListResponse,
  type AuthStatusResponse,
} from '@mcpier/shared';
import {
  mcpRequest,
  OAUTH_SERVER,
  resultText,
  startOAuthWorld,
  type OAuthWorld,
} from '../../../test/helpers/oauth.js';

let world: OAuthWorld | undefined;
afterEach(async () => {
  await world?.close();
  world = undefined;
});

const API_KEY = { header: 'X-Api-Key', value: 'mcpiertest-key-0123456789' };
const withAccount = (path: string, account: string) => `${path}?${new URLSearchParams({ account })}`;

async function waitFor(check: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/** A header server (its API key as a secret) with an OAuth account "work". */
async function headerServerWithOAuthAccount(extra: Record<string, unknown> = {}) {
  const secrets = new FakeSecretStore();
  await secrets.set('mcpiertest-api-key', API_KEY.value);
  const w = await startOAuthWorld({
    fixture: { apiKey: API_KEY },
    secrets,
    server: {
      auth: 'none',
      headers: { [API_KEY.header]: 'secret:mcpiertest-api-key', 'X-Region': 'eu' },
      // Its own header marks the work account's requests in the fixture's log.
      accounts: [{ name: 'work', auth: 'oauth', headers: { 'X-Who': 'work' }, ...extra }],
    },
  });
  // The default account (the API key) connects at once; its tools are the server's.
  await waitForStatus(w.t.gateway, OAUTH_SERVER, 'ready');
  return w;
}

const callAs = (w: OAuthWorld, account: string, text: string) =>
  mcpRequest(`${w.t.gateway.url}/mcp`, 'tools/call', 'call_tool', {
    name: 'call_tool',
    arguments: { name: 'notion__echo', arguments: { text }, account },
  });

/** Signs one account in through the admin API and the fixture. */
async function signInAccount(w: OAuthWorld, account: string): Promise<void> {
  const login = await w.api<{ authorizationUrl: string }>(
    'POST',
    withAccount(AUTH_API_PATHS.login(OAUTH_SERVER), account),
  );
  expect(login.status).toBe(200);
  const page = await w.finish(login.body.authorizationUrl);
  expect(page.status).toBe(200);
}

describe('accounts with their own way of signing in', () => {
  it("an OAuth account on a header server sends its token and none of the server's secret headers", async () => {
    world = await headerServerWithOAuthAccount();
    const w = world;
    const changes: string[] = [];
    w.t.gateway.oauth.on('changed', (name, change) => changes.push(`${name} ${change}`));

    // The default account uses the API key.
    expect(resultText(await w.callTool('notion__echo', { text: 'key' }))).toBe('key');
    expect(w.fixture.log.mcp.headers.at(-1)).toMatchObject({ 'x-api-key': '<apiKey>', 'x-region': 'eu' });

    // The OAuth account is listed in the sign-ins, and signs in on its own.
    const before = await w.api<AuthListResponse>('GET', AUTH_API_PATHS.list);
    expect(before.status).toBe(200);
    expect(before.body.servers.map((status) => `${status.server}@${status.account ?? 'default'}`)).toEqual([
      'notion@work',
    ]);
    await signInAccount(w, 'work');
    await waitFor(() => changes.includes('notion@work signed_in'));

    expect(resultText(await callAs(w, 'work', 'token'))).toBe('token');
    const workHeaders = w.fixture.log.mcp.headers.filter((headers) => headers['x-who'] === 'work');
    expect(workHeaders.length).toBeGreaterThan(0);
    // Every request of the work account (an attempt before its token too) lacks the server's key.
    expect(workHeaders.some((headers) => headers.authorization === 'Bearer <token>')).toBe(true);
    for (const headers of workHeaders) {
      expect(headers).not.toHaveProperty('x-api-key');
      expect(headers['x-region']).toBe('eu');
    }
    const accounts = await w.api<AccountListResponse>('GET', ACCOUNT_API_PATHS.list(OAUTH_SERVER));
    expect(accounts.body.accounts.map((account) => [account.name, account.auth])).toEqual([
      ['default', 'none'],
      ['work', 'oauth'],
    ]);
    expect(accounts.body.canAdd).toBe(true);
  });

  it('a header account on an OAuth server sends its headers and never asks to sign in', async () => {
    const secrets = new FakeSecretStore();
    await secrets.set('mcpiertest-key-account', API_KEY.value);
    world = await startOAuthWorld({
      fixture: { apiKey: API_KEY },
      secrets,
      server: {
        accounts: [
          { name: 'key', auth: 'none', headers: { [API_KEY.header]: 'secret:mcpiertest-key-account' } },
        ],
      },
    });
    const w = world;
    // The tools come from the server's own (OAuth) connection.
    await w.signIn();
    // GET /api/auth answers without it (it has no OAuth sign-in).
    const list = await w.api<AuthListResponse>('GET', AUTH_API_PATHS.list);
    expect(list.status).toBe(200);
    expect(list.body.servers.map((status) => status.account ?? 'default')).toEqual(['default']);
    const sent = w.fixture.log.mcp.headers.length;
    expect(resultText(await callAs(w, 'key', 'by key'))).toBe('by key');
    for (const headers of w.fixture.log.mcp.headers.slice(sent)) {
      expect(headers['x-api-key']).toBe('<apiKey>');
      expect(headers).not.toHaveProperty('authorization');
    }
    const status = await w.api('GET', withAccount(AUTH_API_PATHS.status(OAUTH_SERVER), 'key'));
    expect(status.status).toBe(409);
  });

  it("an account's own client ID is used for its sign-in only", async () => {
    world = await startOAuthWorld({
      fixture: { manualClients: [{ clientId: 'mcpiertest-own-client' }] },
      server: { accounts: [{ name: 'own', auth: 'oauth', oauth: { clientId: 'mcpiertest-own-client' } }] },
    });
    const w = world;
    await w.signIn();
    const serverClient = w.fixture.log.authorizations.at(-1)?.client_id;
    expect(serverClient).not.toBe('mcpiertest-own-client');
    await signInAccount(w, 'own');
    expect(w.fixture.log.authorizations.at(-1)?.client_id).toBe('mcpiertest-own-client');
    const own = await w.api<AuthStatusResponse>(
      'GET',
      withAccount(AUTH_API_PATHS.status(OAUTH_SERVER), 'own'),
    );
    expect(own.body.status.registration).toMatchObject({
      method: 'manual',
      clientId: 'mcpiertest-own-client',
    });
    const mine = await w.api<AuthStatusResponse>('GET', AUTH_API_PATHS.status(OAUTH_SERVER));
    expect(mine.body.status.registration?.clientId).toBe(serverClient);
  });

  it('leaving OAuth revokes and forgets the sign-in', async () => {
    world = await headerServerWithOAuthAccount();
    const w = world;
    await signInAccount(w, 'work');
    const record = join(w.t.home.paths.oauthDir, 'notion@work.json');
    await waitFor(() => existsSync(record));
    const revocations = w.fixture.log.revocations.length;
    const changed = await w.api<AccountListResponse>(
      'PATCH',
      ACCOUNT_API_PATHS.account(OAUTH_SERVER, 'work'),
      {
        auth: 'none',
      },
    );
    expect(changed.status).toBe(200);
    expect(changed.body.accounts.find((account) => account.name === 'work')?.auth).toBe('none');
    expect(existsSync(record)).toBe(false);
    expect(w.fixture.log.revocations.length).toBeGreaterThan(revocations);
  });

  it('changing the server from OAuth to none signs out the accounts that follow it', async () => {
    world = await startOAuthWorld({
      fixture: { apiKey: API_KEY },
      server: { accounts: [{ name: 'work' }] },
    });
    const w = world;
    await w.signIn();
    await signInAccount(w, 'work');
    const dir = w.t.home.paths.oauthDir;
    await waitFor(() => existsSync(join(dir, 'notion@work.json')) && existsSync(join(dir, 'notion.json')));
    const revocations = w.fixture.log.revocations.length;
    const patched = await w.api('PATCH', `/api/servers/${OAUTH_SERVER}`, { auth: 'none' });
    expect(patched.status).toBe(200);
    expect(existsSync(join(dir, 'notion.json'))).toBe(false);
    expect(existsSync(join(dir, 'notion@work.json'))).toBe(false);
    expect(w.fixture.log.revocations.length).toBeGreaterThanOrEqual(revocations + 2);
  });

  it("an account's own client ID change forgets its sign-in", async () => {
    world = await startOAuthWorld({
      fixture: { manualClients: [{ clientId: 'mcpiertest-client-a' }, { clientId: 'mcpiertest-client-b' }] },
      server: { accounts: [{ name: 'own', auth: 'oauth', oauth: { clientId: 'mcpiertest-client-a' } }] },
    });
    const w = world;
    await signInAccount(w, 'own');
    const record = join(w.t.home.paths.oauthDir, 'notion@own.json');
    await waitFor(() => existsSync(record));
    const changed = await w.api('PATCH', ACCOUNT_API_PATHS.account(OAUTH_SERVER, 'own'), {
      oauth: { clientId: 'mcpiertest-client-b' },
    });
    expect(changed.status).toBe(200);
    await waitFor(() => !existsSync(record));
  });

  it('call_tool with an OAuth account of a header server that is not signed in returns its sign-in link', async () => {
    world = await headerServerWithOAuthAccount();
    const result = await callAs(world, 'work', 'hi');
    expect(resultText(result)).toContain(`http://127.0.0.1:${world.t.port}/auth/connect?code=`);
  });

  it("list_servers names each account's sign-in type", async () => {
    world = await headerServerWithOAuthAccount();
    const result = await mcpRequest(`${world.t.gateway.url}/mcp`, 'tools/call', 'list_servers', {
      name: 'list_servers',
      arguments: {},
    });
    expect(resultText(result)).toContain('accounts: default (headers), work (oauth)');
    const structured = (result as { structuredContent?: { servers: { accountSignIn?: object }[] } })
      .structuredContent;
    expect(structured?.servers[0]?.accountSignIn).toEqual({ default: 'headers', work: 'oauth' });
  });

  it('Add account is refused while a server uses no credentials; the reason says what to add', async () => {
    world = await startOAuthWorld({
      server: { auth: 'none' },
      servers: [{ name: 'local', transport: 'stdio', command: 'node', args: ['-e', ''] }],
    });
    const w = world;
    const list = await w.api<AccountListResponse>('GET', ACCOUNT_API_PATHS.list(OAUTH_SERVER));
    expect(list.body.canAdd).toBe(false);
    const http = await w.api<{ error: { code: string; message: string } }>(
      'POST',
      ACCOUNT_API_PATHS.list(OAUTH_SERVER),
      { name: 'work' },
    );
    expect(http.status).toBe(409);
    expect(http.body.error.code).toBe('no_credentials');
    expect(http.body.error.message).toBe(
      'notion uses no credentials, so a second account has nothing of its own to set. Add a header or switch it to OAuth first.',
    );
    const stdio = await w.api<{ error: { message: string } }>('POST', ACCOUNT_API_PATHS.list('local'), {
      name: 'work',
    });
    expect(stdio.status).toBe(409);
    expect(stdio.body.error.message).toBe(
      'local uses no credentials, so a second account has nothing of its own to set. Add an environment variable first.',
    );
  });

  it('PATCH changes only the fields given and refuses what does not apply', async () => {
    world = await headerServerWithOAuthAccount({ label: 'Work', oauth: { scopes: ['read'] } });
    const w = world;
    const path = ACCOUNT_API_PATHS.account(OAUTH_SERVER, 'work');
    expect(
      (await w.api('PATCH', ACCOUNT_API_PATHS.account(OAUTH_SERVER, 'default'), { auth: 'none' })).status,
    ).toBe(400);
    expect((await w.api('PATCH', path, { env: { A: 'b' } })).status).toBe(400);
    expect((await w.api('PATCH', path, { colour: 'red' })).status).toBe(400);
    expect((await w.api('PATCH', path, { oauth: { clientSecret: 'plain-secret-value' } })).status).toBe(400);
    const label = await w.api<AccountListResponse>('PATCH', path, { label: 'Office' });
    expect(label.status).toBe(200);
    const stored = () =>
      (w.t.gateway.config.config.servers[0] as { accounts?: Record<string, unknown>[] }).accounts?.[0];
    expect(stored()).toMatchObject({
      name: 'work',
      label: 'Office',
      auth: 'oauth',
      oauth: { scopes: ['read'] },
    });
    // Headers drop the account's own OAuth settings; null makes it follow its server.
    await w.api('PATCH', path, { auth: 'none' });
    expect(stored()).not.toHaveProperty('oauth');
    await w.api('PATCH', path, { auth: null, label: null });
    expect(stored()).toEqual({ name: 'work', headers: { 'X-Who': 'work' } });
  });

  it('removing an OAuth account revokes its token, then deletes its sign-in', async () => {
    world = await headerServerWithOAuthAccount();
    const w = world;
    await signInAccount(w, 'work');
    const record = join(w.t.home.paths.oauthDir, 'notion@work.json');
    await waitFor(() => existsSync(record));
    const revocations = w.fixture.log.revocations.length;
    expect((await w.api('DELETE', ACCOUNT_API_PATHS.account(OAUTH_SERVER, 'work'))).status).toBe(200);
    expect(w.fixture.log.revocations.length).toBeGreaterThan(revocations);
    expect(existsSync(record)).toBe(false);
  });

  it('a change the config refuses signs no one out', async () => {
    world = await headerServerWithOAuthAccount();
    const w = world;
    await signInAccount(w, 'work');
    const record = join(w.t.home.paths.oauthDir, 'notion@work.json');
    await waitFor(() => existsSync(record));
    const refused = await w.api('PATCH', `/api/servers/${OAUTH_SERVER}`, { url: 'not a url' });
    expect(refused.status).toBe(400);
    expect(existsSync(record)).toBe(true);
  });
});

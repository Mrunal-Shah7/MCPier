// Accounts of an OAuth server: each signs in on its own (`?account=` on the auth routes; its record
// is `<server>@<account>`), a call with an account that is not signed in names the account and the
// command for it, signing one out leaves the others signed in, and removing the account deletes its
// sign-in. Against the OAuth fixture.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ACCOUNT_API_PATHS,
  AUTH_API_PATHS,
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

const withAccount = (path: string, account: string) => `${path}?${new URLSearchParams({ account })}`;

async function waitFor(check: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describe('accounts of an OAuth server', () => {
  it('sign in, call, sign out and remove, each account on its own', async () => {
    world = await startOAuthWorld({ server: { accounts: [{ name: 'work', label: 'Work' }] } });
    const w = world;
    await w.signIn();
    const manager = w.t.gateway.manager;

    // The work account has not signed in: the call says so, with the command for that account.
    const first = await w.callTool('notion__echo', { text: 'hi' });
    expect(first.isError).toBeFalsy();
    const work = await w.api<AuthStatusResponse>(
      'GET',
      withAccount(AUTH_API_PATHS.status(OAUTH_SERVER), 'work'),
    );
    expect(work.body.status).toMatchObject({ server: OAUTH_SERVER, account: 'work', signedIn: false });
    expect(work.body.status.message).toContain('mcpier auth login notion --account work');

    const list = await w.api<AuthListResponse>('GET', AUTH_API_PATHS.list);
    expect(
      list.body.servers.map((status) => [status.server, status.account ?? 'default', status.signedIn]),
    ).toEqual([
      [OAUTH_SERVER, 'default', true],
      [OAUTH_SERVER, 'work', false],
    ]);

    // Its own sign-in.
    const login = await w.api<{ authorizationUrl: string }>(
      'POST',
      withAccount(AUTH_API_PATHS.login(OAUTH_SERVER), 'work'),
    );
    expect(login.status).toBe(200);
    // The account connects on its first use; starting it now shows it needs sign-in until then.
    await w.api('POST', ACCOUNT_API_PATHS.start(OAUTH_SERVER, 'work'));
    expect(manager.accountStatus(OAUTH_SERVER, 'work').state).toBe('needs_auth');
    const page = await w.finish(login.body.authorizationUrl);
    expect(page.status).toBe(200);
    await waitFor(() => manager.accountStatus(OAUTH_SERVER, 'work').state === 'ready');
    const oauthDir = w.t.home.paths.oauthDir;
    expect(existsSync(join(oauthDir, 'notion@work.json'))).toBe(true);

    // Signing the work account out leaves the server's own sign-in alone.
    const out = await w.api<AuthStatusResponse>(
      'POST',
      withAccount(AUTH_API_PATHS.logout(OAUTH_SERVER), 'work'),
    );
    expect(out.body.status).toMatchObject({ account: 'work', signedIn: false });
    await waitFor(() => manager.accountStatus(OAUTH_SERVER, 'work').state === 'needs_auth');
    const own = await w.api<AuthStatusResponse>('GET', AUTH_API_PATHS.status(OAUTH_SERVER));
    expect(own.body.status).toMatchObject({ signedIn: true });
    expect(own.body.status.account).toBeUndefined();

    // Removing the account deletes its sign-in record.
    await w.api('POST', withAccount(AUTH_API_PATHS.login(OAUTH_SERVER), 'work')).then(async (again) => {
      await w.finish((again.body as { authorizationUrl: string }).authorizationUrl);
    });
    await waitFor(() => existsSync(join(oauthDir, 'notion@work.json')));
    const removed = await w.api('DELETE', ACCOUNT_API_PATHS.account(OAUTH_SERVER, 'work'));
    expect(removed.status).toBe(200);
    await waitFor(() => !existsSync(join(oauthDir, 'notion@work.json')));
    expect(existsSync(join(oauthDir, 'notion.json'))).toBe(true);
    const unknown = await w.api('GET', withAccount(AUTH_API_PATHS.status(OAUTH_SERVER), 'work'));
    expect(unknown.status).toBe(409);
  });

  it('a call with an account that is not signed in names the account and how to sign it in', async () => {
    world = await startOAuthWorld({ server: { accounts: [{ name: 'work' }] } });
    const w = world;
    await w.signIn();
    const result = await mcpRequest(`${w.t.gateway.url}/mcp`, 'tools/call', 'call_tool', {
      name: 'call_tool',
      arguments: { name: 'notion__echo', arguments: { text: 'hi' }, account: 'work' },
    });
    expect(result.isError).toBe(true);
    expect(resultText(result)).toContain('The server "notion" (account "work") needs sign-in in MCPier');
    expect(resultText(result)).toContain('mcpier auth login notion --account work');
  });
});

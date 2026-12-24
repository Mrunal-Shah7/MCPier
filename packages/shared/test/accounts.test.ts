// Change 022: accounts with their own way of signing in. `accountEntry` is the entry each account
// runs with; `accountAuth` says how it signs in; `canAddAccount` whether a second account has
// anything to set. Also the config rules and the secret references of an account's OAuth block.
import { describe, expect, it } from 'vitest';
import {
  accountAuth,
  accountEntry,
  canAddAccount,
  referencedSecretNames,
  unknownEntryKeys,
  validateConfig,
  type ServerEntry,
} from '../src/index.js';

const http = (over: Record<string, unknown> = {}) =>
  ({
    name: 'api',
    transport: 'http',
    url: 'https://example.test/mcp',
    headers: {},
    auth: 'none',
    enabled: true,
    ...over,
  }) as unknown as ServerEntry;

const stdio = (over: Record<string, unknown> = {}) =>
  ({
    name: 'local',
    transport: 'stdio',
    command: 'node',
    args: [],
    env: {},
    enabled: true,
    ...over,
  }) as unknown as ServerEntry;

describe('accountAuth', () => {
  it('default follows the server; another account its own, else the server; stdio never OAuth', () => {
    const server = http({
      auth: 'oauth',
      accounts: [{ name: 'key', auth: 'none' }, { name: 'plain' }],
    });
    expect(accountAuth(server, 'default')).toBe('oauth');
    expect(accountAuth(server, 'key')).toBe('none');
    expect(accountAuth(server, 'plain')).toBe('oauth');
    expect(accountAuth(stdio({ accounts: [{ name: 'a' }] }), 'a')).toBe('none');
  });
});

describe('accountEntry', () => {
  it('an OAuth account of a header server leaves out the server credentials and keeps plain headers', () => {
    const server = http({
      headers: {
        Authorization: 'Bearer secret:api-token',
        'X-Api-Key': 'secret:api-key',
        'X-Region': 'eu',
        'x-signed': 'Token secret:other',
      },
      accounts: [{ name: 'work', auth: 'oauth', headers: { 'X-Region': 'us' } }],
    });
    const entry = accountEntry(server, 'work') as ServerEntry & { transport: 'http' };
    expect(entry.name).toBe('api@work');
    expect(entry.auth).toBe('oauth');
    expect(entry.headers).toEqual({ 'X-Region': 'us' });
    expect(entry.oauth).toBeUndefined();
  });

  it('drops an authorization header in any case', () => {
    const server = http({
      headers: { authorization: 'plain-token-value' },
      accounts: [{ name: 'work', auth: 'oauth' }],
    });
    expect((accountEntry(server, 'work') as { headers: object }).headers).toEqual({});
  });

  it('a header account of an OAuth server sends its headers and has no OAuth', () => {
    const server = http({
      auth: 'oauth',
      oauth: { clientId: 'server-client' },
      headers: { 'X-Region': 'eu' },
      accounts: [{ name: 'key', auth: 'none', headers: { 'X-Api-Key': 'secret:key-one' } }],
    });
    const entry = accountEntry(server, 'key') as ServerEntry & { transport: 'http' };
    expect(entry.auth).toBe('none');
    expect(entry.oauth).toBeUndefined();
    expect(entry.headers).toEqual({ 'X-Region': 'eu', 'X-Api-Key': 'secret:key-one' });
  });

  it('OAuth settings come field by field: its own client, else the server’s; its own scopes, else the server’s', () => {
    const server = http({
      auth: 'oauth',
      oauth: { clientId: 'server-client', clientSecret: 'secret:server-cs', scopes: ['read'] },
      accounts: [
        { name: 'own', auth: 'oauth', oauth: { clientId: 'mine', clientSecret: 'secret:mine-cs' } },
        { name: 'scopes', auth: 'oauth', oauth: { scopes: ['write'] } },
      ],
    });
    expect((accountEntry(server, 'own') as { oauth: object }).oauth).toEqual({
      clientId: 'mine',
      clientSecret: 'secret:mine-cs',
      scopes: ['read'],
    });
    expect((accountEntry(server, 'scopes') as { oauth: object }).oauth).toEqual({
      clientId: 'server-client',
      clientSecret: 'secret:server-cs',
      scopes: ['write'],
    });
    // A header server lends no OAuth settings.
    const headerServer = http({ accounts: [{ name: 'o', auth: 'oauth' }] });
    expect((accountEntry(headerServer, 'o') as { oauth?: object }).oauth).toBeUndefined();
  });

  it('an account without auth gives the same entry as before change 022', () => {
    const server = http({
      auth: 'oauth',
      oauth: { clientId: 'c' },
      headers: { Authorization: 'Bearer secret:t', 'X-A': '1' },
      accounts: [{ name: 'b', headers: { 'X-A': '2' } }],
    });
    expect(accountEntry(server, 'b')).toEqual({
      ...server,
      name: 'api@b',
      headers: { Authorization: 'Bearer secret:t', 'X-A': '2' },
    });
  });
});

describe('canAddAccount', () => {
  it('needs an env variable (stdio), or a header or OAuth (http)', () => {
    expect(canAddAccount(stdio())).toBe(false);
    expect(canAddAccount(stdio({ env: { TOKEN: 'secret:t' } }))).toBe(true);
    expect(canAddAccount(http())).toBe(false);
    expect(canAddAccount(http({ headers: { 'X-Api-Key': 'secret:k' } }))).toBe(true);
    expect(canAddAccount(http({ auth: 'oauth' }))).toBe(true);
  });
});

describe('the config rules for an account’s sign-in', () => {
  const config = (server: Record<string, unknown>) => ({ servers: [server] });

  it('accepts auth and oauth on an http account, refuses them on a stdio one', () => {
    expect(
      validateConfig(
        config({
          name: 'api',
          transport: 'http',
          url: 'https://example.test/mcp',
          accounts: [{ name: 'w', auth: 'oauth', oauth: { clientId: 'x', scopes: ['a'] } }],
        }),
      ).ok,
    ).toBe(true);
    const refused = validateConfig(
      config({
        name: 'local',
        transport: 'stdio',
        command: 'node',
        accounts: [{ name: 'w', auth: 'oauth' }],
      }),
    );
    expect(refused.ok).toBe(false);
    expect(JSON.stringify(refused)).toContain('\\"auth\\" and \\"oauth\\" are for remote servers');
  });

  it('lists an account’s unknown oauth keys, and its oauth block while it signs in with headers', () => {
    expect(
      unknownEntryKeys({
        transport: 'http',
        auth: 'none',
        accounts: [
          { name: 'a', auth: 'oauth', oauth: { clientId: 'x', extra: 1 } },
          { name: 'b', oauth: { clientId: 'y' } },
        ],
      }),
    ).toEqual(['accounts[0].oauth.extra', 'accounts[1].oauth']);
  });

  it('referencedSecretNames includes an account’s client secret', () => {
    expect(
      referencedSecretNames({
        oauth: { clientSecret: 'secret:server-cs' },
        accounts: [{ oauth: { clientSecret: 'secret:account-cs' } }],
      }),
    ).toEqual(['account-cs', 'server-cs']);
  });
});

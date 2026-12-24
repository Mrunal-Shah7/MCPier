// `mcpier server account list | add | auth | remove | default`, `mcpier tools call --account` and
// `mcpier profile accounts`: the built CLI against an in-process gateway with the stdio fixture,
// whose env_echo tool shows which account's values a call ran with.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fixtureScripts } from '@mcpier/test-fixtures';
import { runCli, type CliResult } from '../../../test/helpers/cli.js';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  type TestGateway,
} from '../../../test/helpers/gateway.js';

let t: TestGateway;

beforeAll(async () => {
  t = await startTestGateway({
    timing: FAST_TIMING,
    config: {
      servers: [
        {
          name: 'files',
          transport: 'stdio',
          command: process.execPath,
          args: [fixtureScripts.stdio],
          env: { WHO: 'personal' },
        },
        // Change 022: remote servers whose accounts choose how they sign in (never reached here).
        {
          name: 'api',
          transport: 'http',
          url: 'http://127.0.0.1:9/mcp',
          headers: { 'X-Region': 'eu' },
          enabled: false,
        },
        { name: 'bare', transport: 'http', url: 'http://127.0.0.1:9/mcp', enabled: false },
      ],
      profiles: [{ name: 'office', servers: ['files'] }],
    },
  });
  await waitForStatus(t.gateway, 'files', 'ready');
});
afterAll(async () => {
  await t.cleanup();
});

const cli = (args: string[]): Promise<CliResult> => runCli(args, t.home.env(t.port));
const who = async (...extra: string[]) =>
  (await cli(['tools', 'call', 'files__env_echo', '--args', '{"name":"WHO"}', ...extra])).stdout.trim();

// About twenty CLI calls each, 1.5 seconds a call on a busy computer (TR-016).
describe('mcpier server account', { timeout: 120_000 }, () => {
  it('add, list, call with --account, make default, profile rule, remove', async () => {
    const added = await cli([
      'server',
      'account',
      'add',
      'files',
      'work',
      '--label',
      'Work',
      '--env',
      'WHO=work',
    ]);
    expect(added.code, added.stderr).toBe(0);
    expect(added.stdout).toContain('Added the account work to files.');
    expect((await cli(['server', 'account', 'add', 'files', 'bad', '--env', 'novalue'])).stderr).toContain(
      '--env needs KEY=value',
    );

    const list = await cli(['server', 'account', 'list', 'files']);
    expect(list.code, list.stderr).toBe(0);
    expect(list.stdout).toMatch(/default \(default\)\s+-\s+-\s+ready\s+the server's own/);
    expect(list.stdout).toMatch(/work\s+Work\s+-\s+starts on first use\s+WHO/);

    expect(await who()).toBe('personal');
    expect(await who('--account', 'work')).toBe('work');
    const json = JSON.parse((await cli(['server', 'account', 'list', 'files', '--json'])).stdout) as {
      accounts: { name: string; status: { state: string } }[];
    };
    expect(json.accounts.find((account) => account.name === 'work')?.status.state).toBe('ready');

    const preferred = await cli(['server', 'account', 'default', 'files', 'work']);
    expect(preferred.stdout).toContain('Calls to files that name no account now use work.');
    expect(await who()).toBe('work');
    expect((await cli(['server', 'account', 'default', 'files', 'default'])).code).toBe(0);
    expect(await who()).toBe('personal');

    const rule = await cli(['profile', 'accounts', 'office', 'files', '--default', 'work', '--only', 'work']);
    expect(rule.code, rule.stderr).toBe(0);
    expect(rule.stdout).toContain(
      'Through the profile office, files uses work by default and may use only work.',
    );
    expect(t.gateway.config.profile('office')?.accounts).toEqual({
      files: { default: 'work', only: ['work'] },
    });
    const bad = await cli(['profile', 'accounts', 'office', 'files', '--default', 'nope']);
    expect(bad.code).toBe(1);
    expect(bad.stderr).toContain('"files" has no account named "nope"');
    expect((await cli(['profile', 'accounts', 'office', 'files', '--clear'])).code).toBe(0);
    expect(t.gateway.config.profile('office')?.accounts).toBeUndefined();

    const removed = await cli(['server', 'account', 'remove', 'files', 'work']);
    expect(removed.code, removed.stderr).toBe(0);
    const gone = await cli([
      'tools',
      'call',
      'files__env_echo',
      '--args',
      '{"name":"WHO"}',
      '--account',
      'work',
    ]);
    expect(gone.code).toBe(1);
    expect(gone.stderr).toContain('has no account named "work"');
  });

  it('add --oauth with its own client, auth --headers, the SIGN-IN column and the no-credentials refusal', async () => {
    const added = await cli([
      'server',
      'account',
      'add',
      'api',
      'work',
      '--oauth',
      '--client-id',
      'mcpiertest-client',
      '--scope',
      'read',
      '--scope',
      'write',
    ]);
    expect(added.code, added.stderr).toBe(0);
    expect(added.stdout).toContain('Sign it in with: mcpier auth login api --account work');
    const stored = () =>
      (
        t.gateway.config.config.servers.find((server) => server.name === 'api') as {
          accounts?: Record<string, unknown>[];
        }
      ).accounts?.[0];
    expect(stored()).toEqual({
      name: 'work',
      auth: 'oauth',
      oauth: { clientId: 'mcpiertest-client', scopes: ['read', 'write'] },
    });
    const listed = await cli(['server', 'account', 'list', 'api']);
    expect(listed.stdout).toMatch(/SIGN-IN/);
    expect(listed.stdout).toMatch(/work\s+-\s+OAuth/);
    expect(listed.stdout).toMatch(/default \(default\)\s+-\s+headers/);

    const plain = await cli([
      'server',
      'account',
      'add',
      'api',
      'x',
      '--oauth',
      '--client-id',
      'c',
      '--client-secret',
      'plain',
    ]);
    expect(plain.code).toBe(1);
    expect(plain.stderr).toContain('--client-secret takes a reference, secret:<name>');
    expect((await cli(['server', 'account', 'add', 'api', 'x', '--client-id', 'c'])).stderr).toContain(
      'need --oauth',
    );

    const switched = await cli(['server', 'account', 'auth', 'api', 'work', '--headers']);
    expect(switched.code, switched.stderr).toBe(0);
    expect(stored()).toEqual({ name: 'work', auth: 'none' });
    expect((await cli(['server', 'account', 'auth', 'api', 'work'])).stderr).toContain(
      'Give --oauth or --headers',
    );

    // The default account's sign-in is the server's own setting.
    expect((await cli(['server', 'account', 'auth', 'api', 'default', '--oauth'])).code).toBe(0);
    expect(
      (t.gateway.config.config.servers.find((server) => server.name === 'api') as { auth?: string }).auth,
    ).toBe('oauth');

    const refused = await cli(['server', 'account', 'add', 'bare', 'work']);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain(
      'bare uses no credentials, so a second account has nothing of its own to set. Add a header or switch it to OAuth first.',
    );
  });
});

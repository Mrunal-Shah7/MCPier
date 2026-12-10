// `mcpier server account list | add | remove | default`, `mcpier tools call --account` and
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

describe('mcpier server account', () => {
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
    expect(list.stdout).toMatch(/default \(default\)\s+-\s+ready\s+the server's own/);
    expect(list.stdout).toMatch(/work\s+Work\s+starts on first use\s+WHO/);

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
});

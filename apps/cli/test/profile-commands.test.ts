// Sprint 8: `mcpier profile …`, `server add --profile` and `connect --profile`, with the built
// CLI against an in-process gateway. Every command with --json, and the refusals: the reserved
// name, a rename, an unknown profile, an unknown server.
import { readFileSync } from 'node:fs';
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

const stdio = (name: string) => ({
  name,
  transport: 'stdio' as const,
  command: process.execPath,
  args: [fixtureScripts.stdio],
});

beforeAll(async () => {
  t = await startTestGateway({
    timing: FAST_TIMING,
    config: { servers: [stdio('alpha'), stdio('beta')] } as never,
  });
  for (const name of ['alpha', 'beta']) await waitForStatus(t.gateway, name, 'ready');
});

afterAll(async () => t.cleanup());

const cli = (args: string[]): Promise<CliResult> => runCli(args, t.home.env(t.port));
const profiles = () =>
  (JSON.parse(readFileSync(t.home.paths.config, 'utf8')) as { profiles?: unknown[] }).profiles;

describe('mcpier profile', () => {
  it('list shows the built-in default only, with a hint', async () => {
    const result = await cli(['profile', 'list']);
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(/^NAME\s+SERVERS\s+TOOLS/);
    expect(result.stdout).toMatch(/default \(built in\)\s+all/);
    expect(result.stdout).toContain(`http://127.0.0.1:${t.port}/mcp`);
    expect(result.stdout).toContain('No profiles yet. Create one with: mcpier profile add <name>');
    const json = JSON.parse((await cli(['profile', 'list', '--json'])).stdout) as {
      profiles: { name: string; builtIn: boolean }[];
    };
    expect(json.profiles.map((profile) => [profile.name, profile.builtIn])).toEqual([['default', true]]);
  });

  it('add creates a profile with servers and a description', async () => {
    const result = await cli(['profile', 'add', 'work', '--server', 'alpha', '--description', 'Day job']);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('Added profile work.');
    expect(result.stdout).toContain(`http://127.0.0.1:${t.port}/mcp/p/work`);
    expect(profiles()).toEqual([{ name: 'work', description: 'Day job', servers: ['alpha'] }]);
    const json = JSON.parse((await cli(['profile', 'add', 'empty', '--json'])).stdout) as {
      profile: { name: string; servers: string[] };
    };
    expect(json.profile).toMatchObject({ name: 'empty', servers: [] });
  });

  it('show prints one profile, default included, and --json', async () => {
    const work = await cli(['profile', 'show', 'work']);
    expect(work.stdout).toContain('work');
    expect(work.stdout).toContain('Day job');
    expect(work.stdout).toMatch(/Servers:\s+alpha/);
    expect(work.stdout).toContain(`/mcp/p/work`);
    expect((await cli(['profile', 'show', 'default'])).stdout).toContain('built in');
    const json = JSON.parse((await cli(['profile', 'show', 'work', '--json'])).stdout) as {
      profile: { servers: string[] };
    };
    expect(json.profile.servers).toEqual(['alpha']);
  });

  it('add-server and remove-server change the list, with --json', async () => {
    expect((await cli(['profile', 'add-server', 'work', 'beta'])).stdout).toContain(
      'Added beta to profile work.',
    );
    expect(profiles()).toEqual([
      { name: 'work', description: 'Day job', servers: ['alpha', 'beta'] },
      { name: 'empty', servers: [] },
    ]);
    const json = JSON.parse((await cli(['profile', 'remove-server', 'work', 'alpha', '--json'])).stdout) as {
      profile: { servers: string[]; description: string };
    };
    expect(json.profile).toMatchObject({ servers: ['beta'], description: 'Day job' });
    expect((await cli(['profile', 'remove-server', 'work', 'alpha'])).stdout).toContain('nothing changed');
  });

  it.each([
    [['profile', 'add', 'default'], /"default" is the built-in profile/],
    [['profile', 'add', 'work'], /A profile named "work" already exists/],
    [['profile', 'add', 'ghosts', '--server', 'nobody'], /there is no server named "nobody"/],
    [['profile', 'add', 'Bad Name'], /must be a lowercase slug/],
    [['profile', 'show', 'nope'], /No profile named "nope"/],
    [['profile', 'remove', 'default'], /default profile is built in/],
    [['profile', 'remove', 'nope'], /No profile named "nope"/],
    [['profile', 'add-server', 'default', 'alpha'], /default profile is built in/],
    [['profile', 'add-server', 'nope', 'alpha'], /No profile named "nope"/],
    [['profile', 'add-server', 'work', 'nobody'], /there is no server named "nobody"/],
  ])('%j is refused', async (args, message) => {
    const result = await cli(args);
    expect(result.code).not.toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(message);
  });

  it('there is no rename command, and the API refuses one', async () => {
    const help = await cli(['profile', '--help']);
    expect(help.stdout).not.toMatch(/rename/);
    const response = await fetch(`${t.gateway.url}/api/profiles/work`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${t.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'job', servers: [] }),
    });
    expect(response.status).toBe(400);
  });

  it('remove deletes a profile, with --json', async () => {
    expect((await cli(['profile', 'remove', 'empty', '--json'])).stdout).toContain('"removed": "empty"');
    expect((await cli(['profile', 'remove', 'work'])).stdout).toContain('Removed profile work.');
    expect(profiles()).toEqual([]);
  });
});

describe('server add --profile', () => {
  it('adds a server to profiles in the same write; an unknown profile refuses the add', async () => {
    await cli(['profile', 'add', 'one']);
    await cli(['profile', 'add', 'two']);
    const added = await cli([
      'server',
      'add',
      'gamma',
      '--profile',
      'one',
      '--profile',
      'two',
      '--disabled',
      '--',
      process.execPath,
      fixtureScripts.stdio,
    ]);
    expect(added.code).toBe(0);
    expect(added.stdout).toContain('Added gamma (profiles: one, two).');
    expect(profiles()).toEqual([
      { name: 'one', servers: ['gamma'] },
      { name: 'two', servers: ['gamma'] },
    ]);
    const refused = await cli(['server', 'add', 'delta', '--profile', 'nope', '--', process.execPath]);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('there is no profile named "nope"');
    expect(t.gateway.manager.has('delta')).toBe(false);
  });
});

describe('connect --profile', () => {
  it('prints the snippet for the profile; refuses an unknown or malformed one', async () => {
    const cursor = await cli(['connect', 'cursor', '--profile', 'one', '--json']);
    expect(cursor.code).toBe(0);
    expect(JSON.parse(JSON.parse(cursor.stdout).snippet)).toEqual({
      mcpServers: { 'mcpier-one': { url: `http://127.0.0.1:${t.port}/mcp/p/one` } },
    });
    const desktop = await cli(['connect', 'claude-desktop', '--profile', 'one']);
    expect(desktop.stdout).toContain('"--profile"');
    expect(desktop.stdout).toContain('This connects to the MCPier profile "one"');
    const list = await cli(['connect', '--profile', 'one']);
    expect(list.stdout).toContain(`for the profile "one": http://127.0.0.1:${t.port}/mcp/p/one`);
    const plain = await cli(['connect', 'cursor', '--profile', 'default', '--json']);
    expect(JSON.parse(JSON.parse(plain.stdout).snippet)).toEqual({
      mcpServers: { mcpier: { url: `http://127.0.0.1:${t.port}/mcp` } },
    });
    const unknown = await cli(['connect', 'cursor', '--profile', 'nope']);
    expect(unknown.code).toBe(1);
    expect(unknown.stderr).toContain('MCPier has no profile named "nope".');
    const malformed = await cli(['connect', 'cursor', '--profile', 'Bad']);
    expect(malformed.code).toBe(1);
    expect(malformed.stderr).toContain('"Bad" is not a profile name');
  });
});

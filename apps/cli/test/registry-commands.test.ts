// Sprint 10, Phase 4: `mcpier registry search / show / add` and `mcpier server update` (decision
// 18), the built CLI against an in-process gateway reading the fixture registry. A secret variable
// given a plain value is refused without echoing it; a missing required variable is named.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { echoEntry, fixtureScripts, startRegistryHost, type RegistryHost } from '@mcpier/test-fixtures';
import { runCli, type CliResult } from '../../../test/helpers/cli.js';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  type TestGateway,
} from '../../../test/helpers/gateway.js';

let host: RegistryHost;
let t: TestGateway;
const PLAIN = 'sk-CliPlainSecretNeverEchoed';

beforeAll(async () => {
  host = await startRegistryHost();
  t = await startTestGateway({
    timing: FAST_TIMING,
    extra: {
      registry: {
        url: host.base,
        commandFor: (_kind, _identifier, version) => ({
          command: process.execPath,
          spec: fixtureScripts.stdio,
          before: [],
          after: [`--fixture-version=${version}`],
        }),
      },
    },
  });
});
afterAll(async () => {
  await t.cleanup();
  await host.close();
});

const cli = (args: string[]): Promise<CliResult> => runCli(args, t.home.env(t.port));

describe('mcpier registry', () => {
  it('search lists runnable results and counts the hidden ones; --json', async () => {
    const result = await cli(['registry', 'search', 'ai.']);
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toMatch(/^NAME\s+VERSION\s+RUNS AS\s+DESCRIPTION/);
    expect(result.stdout).toMatch(/ai\.2kw\/mcp-server\s+8\.0\.3\s+npm/);
    expect(result.stdout).toContain('ai.agentplaybooks/agentplaybooks (deprecated)');
    expect(result.stdout).toMatch(/\d+ more results are hidden/);
    const hidden = await cli(['registry', 'search', 'ai.', '--hidden']);
    expect(hidden.stdout).toMatch(/ai\.aliengiraffe\/spotdb: Runs in Docker/);
    const json = JSON.parse((await cli(['registry', 'search', 'echo', '--json'])).stdout) as {
      results: { name: string }[];
    };
    expect(json.results.map((entry) => entry.name)).toEqual(['io.github.mcpier-fixture/echo']);
  });

  it("says which one is the maker's own, and puts it first (TR-098)", async () => {
    const names = ['io.github.someone/github', 'io.github.github/github-mcp-server'];
    for (const name of names) {
      const entry = echoEntry('1.0.0');
      host.publish({ ...entry, server: { ...entry.server, name } });
    }
    try {
      const { stdout } = await cli(['registry', 'search', 'github']);
      const rows = stdout.split('\n').filter((line) => line.includes('io.github.'));
      expect(rows[0]).toContain('io.github.github/github-mcp-server (official)');
      expect(rows.join('\n')).not.toContain('io.github.someone/github (official)');
      expect((await cli(['registry', 'show', names[1]!])).stdout).toContain(
        '(published by github.com/github, the maker of the product)',
      );
    } finally {
      for (const name of names) host.unpublish(name);
    }
  });

  it('show prints the ways to run it, the variables, links and versions; --version picks one', async () => {
    const result = await cli(['registry', 'show', 'ai.2kw/mcp-server']);
    expect(result.code, result.stderr).toBe(0);
    // The test gateway runs a local fixture for npm packages (its injected command resolver).
    expect(result.stdout).toMatch(/^npm: .*--fixture-version=8\.0\.3$/m);
    expect(result.stdout).toContain('--var AI_2KW_API_KEY=…  (env; required, secret)');
    expect(result.stdout).toContain('Versions: 8.0.3, 7.3.2, 6.3.0');
    const older = await cli(['registry', 'show', 'ai.2kw/mcp-server', '--version', '7.3.2', '--json']);
    expect(older.code, older.stderr).toBe(0);
    expect((JSON.parse(older.stdout) as { server: { version: string } }).server.version).toBe('7.3.2');
  });

  it('add refuses a plain secret without echoing it, names a missing variable, then adds with a reference', async () => {
    const plain = await cli([
      'registry',
      'add',
      'io.github.mcpier-fixture/echo',
      '--var',
      `ECHO_TOKEN=${PLAIN}`,
      '--yes',
    ]);
    expect(plain.code).toBe(1);
    expect(plain.stderr).toContain('ECHO_TOKEN=secret:<name>');
    expect(plain.stdout + plain.stderr).not.toContain(PLAIN);
    const missing = await cli(['registry', 'add', 'io.github.mcpier-fixture/echo', '--yes']);
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain('Missing required variable: ECHO_TOKEN');
    const noTerminal = await cli([
      'registry',
      'add',
      'io.github.mcpier-fixture/echo',
      '--var',
      'ECHO_TOKEN=secret:echo-token',
    ]);
    expect(noTerminal.code).toBe(1);
    expect(noTerminal.stderr).toContain('confirming needs a terminal');
    await t.secrets.set('echo-token', 'value');
    const added = await cli([
      'registry',
      'add',
      'io.github.mcpier-fixture/echo',
      '--var',
      'ECHO_TOKEN=secret:echo-token',
      '--as',
      'echo',
      '--yes',
    ]);
    expect(added.code, added.stderr).toBe(0);
    expect(added.stdout).toContain('This will run:');
    expect(added.stdout).toContain('Added echo (io.github.mcpier-fixture/echo 1.0.0, pinned).');
    await waitForStatus(t.gateway, 'echo', 'ready');
  });

  it('server update previews, needs the new required variable, then updates', async () => {
    host.publish(echoEntry('1.1.0'));
    const needs = await cli(['server', 'update', 'echo', '--to', '1.1.0', '--yes']);
    expect(needs.code).toBe(1);
    expect(needs.stdout).toContain('Update echo: 1.0.0 → 1.1.0');
    expect(needs.stdout).toContain('new variables: ECHO_REGION (required)');
    expect(needs.stdout).toContain('no longer used: ECHO_MODE');
    expect(needs.stderr).toContain('Version 1.1.0 needs: ECHO_REGION');
    const done = await cli(['server', 'update', 'echo', '--to', '1.1.0', '--var', 'ECHO_REGION=eu', '--yes']);
    expect(done.code, done.stderr).toBe(0);
    expect(done.stdout).toContain('Updated echo to 1.1.0');
    expect(t.gateway.config.config.servers.find((server) => server.name === 'echo')?.registry?.version).toBe(
      '1.1.0',
    );
  });
});

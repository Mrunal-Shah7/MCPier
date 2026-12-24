// Change 025, bugs 2, 27 and 28: after the port is changed, and before MCPier is restarted, the CLI
// still finds its gateway on the old port; `connect` names `apply`; `tools call` says so when a tool
// asks for input.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { probeHealth } from '@mcpier/core';
import { fixtureScripts } from '@mcpier/test-fixtures';
import { runCli } from '../../../test/helpers/cli.js';
import { getFreePort } from '../../../test/helpers/ports.js';
import { createTempHome, type TempHome } from '../../../test/helpers/temp-home.js';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

let home: TempHome;
let oldPort: number;
let newPort: number;
let env: NodeJS.ProcessEnv;

beforeAll(async () => {
  home = createTempHome();
  oldPort = await getFreePort();
  newPort = await getFreePort();
  // The port comes from the settings here, as it does for people.
  env = { ...home.env(oldPort) };
  delete env.MCPIER_PORT;
  mkdirSync(home.dir, { recursive: true });
  writeFileSync(
    home.paths.config,
    JSON.stringify({
      settings: { port: oldPort },
      servers: [
        { name: 'files', transport: 'stdio', command: process.execPath, args: [fixtureScripts.stdio] },
      ],
    }),
  );
  const started = await runCli(['start', '--no-open'], env);
  expect(started.code, started.stderr).toBe(0);
});
afterAll(async () => {
  await runCli(['stop'], env);
  await home.cleanup();
});

describe('the CLI after a port change', () => {
  it('connect points at apply', async () => {
    const shown = await runCli(['connect', 'cursor'], env);
    expect(shown.stdout).toContain('mcpier apply cursor');
    expect(shown.stdout).not.toContain('never edits');
  });

  it('status, list and stop find the gateway on the port it still uses', async () => {
    const config = JSON.parse(readFileSync(home.paths.config, 'utf8')) as { settings: { port: number } };
    config.settings.port = newPort;
    writeFileSync(home.paths.config, JSON.stringify(config));

    const status = await runCli(['status'], env);
    expect(status.code, status.stderr).toBe(0);
    expect(status.stdout).toContain(`The settings say port ${newPort}`);
    expect((await runCli(['server', 'list'], env)).stdout).toContain('files');
    const start = await runCli(['start', '--no-open'], env);
    expect(start.stdout).toContain(`To move it to port ${newPort}`);
    expect((await runCli(['stop'], env)).stdout).toContain('MCPier stopped.');
    expect((await probeHealth(oldPort)).kind).toBe('none');
  });
});

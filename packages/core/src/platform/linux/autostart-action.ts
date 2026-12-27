// What the systemd service runs, and how the status shows it.
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { posix } from 'node:path';
import type { AutostartStatus } from '@mcpier/shared';
import { FORBIDDEN_HOME_ENV } from '../test-guard.js';
import type { AutostartAction, AutostartLaunch } from '../types.js';
import { linuxDefaultDataDir } from './folders.js';
import { isInside } from './paths.js';

/** One word for a shell, for people who copy the command. */
export function quoteShellArg(value: string): string {
  return /^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
}

/**
 * PATH as the service keeps it: the running node's folder first, so `npx` is found, then today's
 * PATH without what would be gone later. Some version managers put a folder under `/run` there
 * for one terminal only.
 */
export function servicePath(env: NodeJS.ProcessEnv, nodePath: string): string {
  const lasting = (env.PATH ?? '')
    .split(':')
    .filter((dir) => posix.isAbsolute(dir) && !['/run', '/tmp', tmpdir()].some((bad) => isInside(dir, bad)));
  return [...new Set([posix.dirname(nodePath), ...lasting])].join(':');
}

/** `<node> <mcpier.js> run-gateway`, with the variables the user has set. */
export function autostartAction(launch: AutostartLaunch): AutostartAction {
  const env = launch.env ?? process.env;
  const dataDir = linuxDefaultDataDir(env);
  const args = [launch.cliEntry, 'run-gateway'];
  const port = env.MCPIER_PORT?.trim();
  const config = env.XDG_CONFIG_HOME?.trim();
  return {
    command: launch.nodePath,
    arguments: args.map(quoteShellArg).join(' '),
    args,
    env: {
      PATH: servicePath(env, launch.nodePath),
      ...(env.MCPIER_HOME?.trim() ? { MCPIER_HOME: dataDir } : {}),
      ...(port ? { MCPIER_PORT: port } : {}),
      ...(config && posix.isAbsolute(config) ? { XDG_CONFIG_HOME: config } : {}),
      // A service made by a test stays under the test guard.
      ...Object.fromEntries(
        env[FORBIDDEN_HOME_ENV]
          ? Object.entries(env).filter((entry): entry is [string, string] => /^MCPIER_TEST_/.test(entry[0]))
          : [],
      ),
    },
    workingDirectory: dataDir,
  };
}

export function describeAutostartAction(
  action: AutostartAction,
): Pick<AutostartStatus, 'command' | 'arguments' | 'paths'> {
  const cliEntry = action.args?.[1] === 'run-gateway' ? action.args[0] : undefined;
  return {
    command: action.command,
    arguments: action.arguments,
    paths: cliEntry
      ? [
          { role: 'node', path: action.command, exists: existsSync(action.command) },
          { role: 'cli', path: cliEntry, exists: existsSync(cliEntry) },
        ]
      : [],
  };
}

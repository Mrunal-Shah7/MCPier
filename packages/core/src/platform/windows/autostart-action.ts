// What the autostart logon task runs, and how it is read back (D-075).
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import type { AutostartStatus } from '@mcpier/shared';
import type { AutostartAction, AutostartLaunch } from '../types.js';
import { quoteWindowsArg, splitWindowsArgs } from './task-scheduler.js';

/** The console host, run headless: the task starts a console program without any window. */
export function headlessHost(env: NodeJS.ProcessEnv = process.env): string {
  return join(env.SystemRoot ?? env.windir ?? 'C:\\Windows', 'System32', 'conhost.exe');
}

/**
 * `conhost.exe --headless "<node.exe>" "<mcpier.js>" start --no-open [--home "<dir>"] [--port <n>]`.
 * A task cannot set environment variables, so MCPIER_HOME and MCPIER_PORT, when the user has
 * set them, become `start`'s own options. A relative MCPIER_HOME is made absolute here: the
 * task starts in the user's profile folder, not wherever `autostart enable` ran.
 */
export function autostartAction(launch: AutostartLaunch): AutostartAction {
  const env = launch.env ?? process.env;
  const home = env.MCPIER_HOME?.trim();
  const port = env.MCPIER_PORT?.trim();
  // --no-open: a start at logon never opens a browser (Sprint 9).
  const args = ['--headless', launch.nodePath, launch.cliEntry, 'start', '--no-open'];
  if (home) args.push('--home', isAbsolute(home) ? resolve(home) : resolve(process.cwd(), home));
  if (port) args.push('--port', port);
  return {
    command: headlessHost(env),
    arguments: args.map(quoteWindowsArg).join(' '),
    workingDirectory: homedir(),
  };
}

/** Reads an action back into the parts the status shows. */
export function describeAutostartAction(
  action: AutostartAction,
): Pick<AutostartStatus, 'command' | 'arguments' | 'paths'> {
  const args = splitWindowsArgs(action.arguments);
  const headless = args[0] === '--headless';
  const nodePath = headless ? args[1] : undefined;
  const cliEntry = headless ? args[2] : undefined;
  const paths: NonNullable<AutostartStatus['paths']> = [];
  if (nodePath) paths.push({ role: 'node', path: nodePath, exists: existsSync(nodePath) });
  if (cliEntry) paths.push({ role: 'cli', path: cliEntry, exists: existsSync(cliEntry) });
  return { command: action.command, arguments: action.arguments, paths };
}

// The unit file of the systemd user service that runs MCPier, and reading it back.
import type { AutostartAction } from '../types.js';

/** systemd refuses a unit whose program or folder has one of these in its path. */
const NOT_IN_A_PATH = /["'\\]/;

function checkPath(path: string): string {
  if (NOT_IN_A_PATH.test(path) || /[\r\n]/.test(path)) {
    throw new Error(
      `systemd cannot use the path ${path}. Move it to a folder without quotes or backslashes.`,
    );
  }
  return path;
}

const escapePercent = (value: string) => value.replaceAll('%', '%%');

function quote(value: string): string {
  if (/[\r\n]/.test(value)) throw new Error('systemd cannot use a value with a line break.');
  return `"${escapePercent(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}

function unquoteAll(text: string): string[] {
  return [...text.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(([, value]) =>
    value!.replace(/\\(.)/g, '$1').replaceAll('%%', '%'),
  );
}

/**
 * - `:` before the program keeps every `$` as it is.
 * - `KillMode=mixed`: MCPier is asked to end and ends its servers itself; what is left after that is
 *   killed, also a program that started a session of its own.
 * - `OOMPolicy=continue`: a server that runs out of memory does not end MCPier.
 * - `Restart=on-failure`: `mcpier stop` ends it with code 0, and it stays stopped.
 */
export function buildUnit(action: AutostartAction): string {
  const command = [checkPath(action.command), ...(action.args ?? [])].map(quote).join(' ');
  return [
    '[Unit]',
    'Description=MCPier',
    'StartLimitIntervalSec=60',
    'StartLimitBurst=5',
    '',
    '[Service]',
    'Type=exec',
    `ExecStart=:${command}`,
    `WorkingDirectory=${escapePercent(checkPath(action.workingDirectory!))}`,
    ...Object.entries(action.env ?? {}).map(([name, value]) => `Environment=${quote(`${name}=${value}`)}`),
    'KillMode=mixed',
    'TimeoutStopSec=20',
    'Restart=on-failure',
    'RestartSec=2',
    'OOMPolicy=continue',
    '',
    '[Install]',
    'WantedBy=default.target',
    '',
  ].join('\n');
}

/** What the unit runs; undefined for a file MCPier did not write. */
export function parseUnit(
  text: string,
): Required<Pick<AutostartAction, 'command' | 'args' | 'env' | 'workingDirectory'>> | undefined {
  const lines = text.split(/\r?\n/);
  const valueOf = (name: string) => lines.find((line) => line.startsWith(`${name}=`))?.slice(name.length + 1);
  const start = valueOf('ExecStart');
  const workingDirectory = valueOf('WorkingDirectory');
  const [command, ...args] = start?.startsWith(':"') ? unquoteAll(start) : [];
  if (!command || !workingDirectory) return undefined;
  const env = Object.fromEntries(
    lines
      .filter((line) => line.startsWith('Environment='))
      .flatMap(unquoteAll)
      .map((pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]),
  );
  return { command, args, env, workingDirectory: workingDirectory.replaceAll('%%', '%') };
}

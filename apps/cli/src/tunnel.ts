// What to tell someone on a computer without a browser (a server reached over SSH): MCPier listens
// on that computer only, so their own browser reaches it through an SSH tunnel.
import { hostname, userInfo } from 'node:os';

export interface NoBrowserLink {
  url: string;
  /** MCPier's port, which the tunnel carries. */
  port: number;
  /** "60 seconds" */
  lasts: string;
  /** The command that makes a new link. */
  again: string;
}

/** Some containers run as a user the system has no name for. */
function userName(): string {
  try {
    return userInfo().username;
  } catch {
    return '<user>';
  }
}

/** `ssh -L …` to this computer: the address and port of the present SSH connection, else its name. */
export function tunnelCommand(
  port: number,
  env: NodeJS.ProcessEnv = process.env,
  user = userName(),
  host = hostname(),
): string {
  // The client's address and port, then the server's.
  const [, , address, sshPort] = (env.SSH_CONNECTION ?? '').trim().split(/\s+/);
  const other = address && sshPort && sshPort !== '22' ? ` -p ${sshPort}` : '';
  return `ssh -L ${port}:127.0.0.1:${port}${other} ${user}@${address || host}`;
}

export function noBrowserLines(link: NoBrowserLink, env: NodeJS.ProcessEnv = process.env): string[] {
  return [
    'There is no browser here. On your own computer, open a tunnel first:',
    `  ${tunnelCommand(link.port, env)}`,
    '(Use the address you sign in to this server with, if it is another one.)',
    `Then open this link there within ${link.lasts} (for a new one: ${link.again}):`,
    `  ${link.url}`,
  ];
}

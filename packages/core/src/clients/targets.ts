// The five clients MCPier can write (Sprint 10, decision record D-108): where each keeps its
// user-level config file, its format, the member that holds servers, and what the user must do
// for it to pick a change up. One module for `doctor`, the gateway's API and the CLI. Project-level
// files are never read or written.
import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { CLIENT_IDS, CLIENT_LABELS, type ClientFileFormat, type ClientId } from '@mcpier/shared';
import { CLAUDE_STORE_PACKAGE, getPlatform } from '../platform/index.js';
import { CLIENT_ROOT_ENV } from '../platform/test-guard.js';
import type { ClientFolders, ClientLocation } from '../platform/types.js';

export { CLIENT_ROOT_ENV };
export type { ClientFolders, ClientLocation };

/** The user folders client files live in: the real ones, or the test stand-in. */
export function clientFolders(env: NodeJS.ProcessEnv): ClientFolders | undefined {
  return getPlatform().clientFolders(env);
}

/** Every location MCPier knows on this system (two for Claude Desktop on Windows; D-043), for `doctor`. */
export function clientLocations(folders: ClientFolders): ClientLocation[] {
  return getPlatform().clientLocations(folders);
}

/** The real user folders, from the real data directory the test setup forbids. */
export function realUserFolders(env: NodeJS.ProcessEnv): ClientFolders | undefined {
  return getPlatform().realClientFolders(env)[0];
}

export interface ClientTarget extends ClientLocation {
  format: ClientFileFormat;
  /** The member holding servers: `mcpServers`, `servers` or Codex's `mcp_servers` tables. */
  container: string;
  restart: string;
  /** Where else the client may keep its file. */
  otherFiles: string[];
}

const FORMATS: Record<ClientId, { format: ClientFileFormat; container: string; restart: string }> = {
  'claude-desktop': {
    format: 'json',
    container: 'mcpServers',
    restart: 'Quit Claude Desktop fully (also from the system tray), then start it again.',
  },
  cursor: {
    format: 'json',
    container: 'mcpServers',
    restart: 'Cursor usually picks this up by itself; if not, restart Cursor.',
  },
  vscode: {
    format: 'jsonc',
    container: 'servers',
    restart: 'VS Code picks this up by itself ("MCP: List Servers" shows it).',
  },
  codex: {
    format: 'toml',
    container: 'mcp_servers',
    restart: 'Start a new Codex session; it reads config.toml when it starts.',
  },
  'claude-code': {
    format: 'json',
    container: 'mcpServers',
    restart:
      'Close every Claude Code session before applying (it rewrites this file while it runs), then start it again.',
  },
};

export function targetFor(location: ClientLocation, otherFiles: string[] = []): ClientTarget {
  return { ...location, ...FORMATS[location.client], otherFiles };
}

/**
 * One target per client. Claude Desktop uses the Microsoft Store location when that install's
 * folder (or file) exists, else the usual one; the card names the other.
 */
export function clientTargets(
  folders: ClientFolders,
  options: { env?: NodeJS.ProcessEnv; exists?: (path: string) => boolean } = {},
): ClientTarget[] {
  const exists = options.exists ?? existsSync;
  const env = options.env ?? process.env;
  const locations = clientLocations(folders);
  return CLIENT_IDS.flatMap((client) => {
    const own = locations.filter((location) => location.client === client);
    // Claude Desktop does not exist on Linux.
    if (own.length <= 1) return own.map((location) => targetFor(location));
    const store = own.find((location) => location.id.endsWith('-store'))!;
    const usual = own.find((location) => !location.id.endsWith('-store'))!;
    // Under the test guard a real location is never even looked at.
    const look = (path: string) => !isForbiddenClientPath(path, env) && exists(path);
    const chosen = look(store.file) || look(store.folder) ? store : usual;
    return targetFor(
      { ...chosen, label: CLIENT_LABELS[client] },
      own.filter((location) => location !== chosen).map((location) => location.file),
    );
  });
}

/** Every real client location (folders and files) the test guard forbids. */
export function forbiddenClientPaths(env: NodeJS.ProcessEnv): string[] {
  return getPlatform()
    .realClientFolders(env)
    .flatMap((real) => [
      ...clientLocations(real).flatMap((location) => [location.folder, location.file]),
      join(real.appData, 'Claude'),
      join(real.appData, 'Code'),
      join(real.localAppData, 'Packages', CLAUDE_STORE_PACKAGE),
    ]);
}

/** Why MCPier refused to touch a client location. */
export class ClientGuardError extends Error {
  constructor(path: string) {
    super(`Refusing to touch the real client location ${path} under the test guard.`);
    this.name = 'ClientGuardError';
  }
}

/** Where a path really is, also for a file that does not exist yet in a folder that is a link. */
const linkedPath = (path: string): string => {
  try {
    return realpathSync(path);
  } catch {
    const parent = dirname(path);
    return parent === path ? path : join(linkedPath(parent), basename(path));
  }
};

/** Throws for a real client location under the test guard (critical rule: tests never touch them). */
export function assertClientPathAllowed(path: string, env: NodeJS.ProcessEnv = process.env): void {
  const forbidden = forbiddenClientPaths(env);
  const refuse = (at: string) => forbidden.some((real) => getPlatform().isInside(at, real));
  // The path first: a real location is not even looked at. Then where a link leads.
  if (forbidden.length > 0 && (refuse(path) || refuse(linkedPath(path)))) throw new ClientGuardError(path);
}

/** Whether a path is a real client location the test guard forbids. */
export function isForbiddenClientPath(path: string, env: NodeJS.ProcessEnv = process.env): boolean {
  try {
    assertClientPathAllowed(path, env);
    return false;
  } catch {
    return true;
  }
}

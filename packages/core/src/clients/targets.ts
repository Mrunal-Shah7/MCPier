// The five clients MCPier can write (Sprint 10, decision record D-108): where each keeps its
// user-level config file, its format, the member that holds servers, and what the user must do
// for it to pick a change up. One module for `doctor`, the gateway's API and the CLI. Project-level
// files are never read or written.
import { existsSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { CLIENT_IDS, CLIENT_LABELS, type ClientFileFormat, type ClientId } from '@mcpier/shared';
import { FORBIDDEN_HOME_ENV } from '../data-dir.js';

/**
 * Test-only: a folder standing in for the user's folders (`<root>\AppData\Roaming`,
 * `<root>\AppData\Local` and `<root>` itself). Honoured only under the test guard, so tests and
 * manual runs in `.dev-home` never reach a real client file.
 */
export const CLIENT_ROOT_ENV = 'MCPIER_TEST_CLIENT_ROOT';

/** The Microsoft Store (MSIX) install of Claude Desktop keeps its files under its package folder. */
const CLAUDE_STORE_PACKAGE = 'Claude_pzs8sxrjxfjjc';

export interface ClientFolders {
  appData: string;
  localAppData: string;
  profile: string;
}

export interface ClientLocation {
  client: ClientId;
  /** `doctor`'s check id. */
  id: string;
  label: string;
  file: string;
  /** The client's config folder: the client counts as found when it (or the file) exists. */
  folder: string;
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

/** The user folders client files live in: the real ones, or the test stand-in. */
export function clientFolders(env: NodeJS.ProcessEnv): ClientFolders | undefined {
  const root = env[CLIENT_ROOT_ENV]?.trim();
  if (root && env[FORBIDDEN_HOME_ENV]) {
    return {
      appData: join(root, 'AppData', 'Roaming'),
      localAppData: join(root, 'AppData', 'Local'),
      profile: root,
    };
  }
  const appData = env.APPDATA?.trim();
  const localAppData = env.LOCALAPPDATA?.trim();
  const profile = env.USERPROFILE?.trim();
  if (!appData || !localAppData || !profile) return undefined;
  return { appData, localAppData, profile };
}

function storeFolder(folders: ClientFolders): string {
  return join(folders.localAppData, 'Packages', CLAUDE_STORE_PACKAGE, 'LocalCache', 'Roaming', 'Claude');
}

/** Every location MCPier knows (two for Claude Desktop; D-043), for `doctor`. */
export function clientLocations(folders: ClientFolders): ClientLocation[] {
  return [
    {
      client: 'claude-desktop',
      id: 'client-claude-desktop',
      label: 'Claude Desktop',
      folder: join(folders.appData, 'Claude'),
      file: join(folders.appData, 'Claude', 'claude_desktop_config.json'),
    },
    {
      client: 'claude-desktop',
      id: 'client-claude-desktop-store',
      label: 'Claude Desktop (Microsoft Store)',
      folder: storeFolder(folders),
      file: join(storeFolder(folders), 'claude_desktop_config.json'),
    },
    {
      client: 'cursor',
      id: 'client-cursor',
      label: 'Cursor',
      folder: join(folders.profile, '.cursor'),
      file: join(folders.profile, '.cursor', 'mcp.json'),
    },
    {
      client: 'vscode',
      id: 'client-vscode',
      label: 'VS Code',
      folder: join(folders.appData, 'Code', 'User'),
      file: join(folders.appData, 'Code', 'User', 'mcp.json'),
    },
    {
      client: 'codex',
      id: 'client-codex',
      label: 'Codex',
      folder: join(folders.profile, '.codex'),
      file: join(folders.profile, '.codex', 'config.toml'),
    },
    {
      client: 'claude-code',
      id: 'client-claude-code',
      label: 'Claude Code',
      folder: join(folders.profile, '.claude'),
      file: join(folders.profile, '.claude.json'),
    },
  ];
}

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
  return CLIENT_IDS.map((client) => {
    const own = locations.filter((location) => location.client === client);
    if (own.length === 1) return targetFor(own[0]!);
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

function isSameOrInside(candidate: string, parent: string): boolean {
  const a = resolve(candidate).toLowerCase();
  const b = resolve(parent).toLowerCase();
  return a === b || a.startsWith(b.endsWith(sep) ? b : b + sep);
}

/** The real user folders, from the real data directory the test setup forbids. */
export function realUserFolders(env: NodeJS.ProcessEnv): ClientFolders | undefined {
  const forbidden = env[FORBIDDEN_HOME_ENV]?.trim();
  if (!forbidden) return undefined;
  const localAppData = dirname(forbidden);
  const appDataRoot = dirname(localAppData);
  return { localAppData, appData: join(appDataRoot, 'Roaming'), profile: dirname(appDataRoot) };
}

/** Every real client location (folders and files) the test guard forbids. */
export function forbiddenClientPaths(env: NodeJS.ProcessEnv): string[] {
  const real = realUserFolders(env);
  if (!real) return [];
  return [
    ...clientLocations(real).flatMap((location) => [location.folder, location.file]),
    join(real.appData, 'Claude'),
    join(real.appData, 'Code'),
    join(real.localAppData, 'Packages', CLAUDE_STORE_PACKAGE),
  ];
}

/** Why MCPier refused to touch a client location. */
export class ClientGuardError extends Error {
  constructor(path: string) {
    super(`Refusing to touch the real client location ${path} under the test guard.`);
    this.name = 'ClientGuardError';
  }
}

/** Throws for a real client location under the test guard (critical rule: tests never touch them). */
export function assertClientPathAllowed(path: string, env: NodeJS.ProcessEnv = process.env): void {
  if (forbiddenClientPaths(env).some((forbidden) => isSameOrInside(path, forbidden))) {
    throw new ClientGuardError(path);
  }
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

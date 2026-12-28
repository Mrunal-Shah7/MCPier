// Where the MCP clients keep their user-level config files on Windows.
import { dirname, join } from 'node:path';
import { CLIENT_ROOT_ENV, FORBIDDEN_HOME_ENV } from '../test-guard.js';
import type { ClientFolders, ClientLocation } from '../types.js';

/** The Microsoft Store (MSIX) install of Claude Desktop keeps its files under its package folder. */
export const CLAUDE_STORE_PACKAGE = 'Claude_pzs8sxrjxfjjc';

/**
 * The user folders client files live in: the real ones, or the test stand-in (`<root>\AppData\Roaming`,
 * `<root>\AppData\Local` and `<root>` itself).
 */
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

/** Every location MCPier knows (two for Claude Desktop, D-043, and two for OpenCode). */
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
      label: 'Grok Build (formerly Cursor)',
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
      client: 'copilot',
      id: 'client-copilot',
      label: 'GitHub Copilot (VS Code and CLI)',
      folder: join(folders.profile, '.copilot'),
      file: join(folders.profile, '.copilot', 'mcp-config.json'),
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
    {
      client: 'devin',
      id: 'client-devin',
      label: 'Devin (formerly Windsurf)',
      folder: join(folders.appData, 'devin'),
      file: join(folders.appData, 'devin', 'mcp_config.json'),
    },
    {
      client: 'cline',
      id: 'client-cline',
      label: 'Cline',
      folder: join(folders.profile, '.cline', 'data', 'settings'),
      file: join(folders.profile, '.cline', 'data', 'settings', 'cline_mcp_settings.json'),
    },
    {
      client: 'opencode',
      id: 'client-opencode',
      label: 'OpenCode',
      folder: join(folders.profile, '.config', 'opencode'),
      file: join(folders.profile, '.config', 'opencode', 'opencode.json'),
    },
    {
      client: 'opencode',
      id: 'client-opencode-jsonc',
      label: 'OpenCode',
      folder: join(folders.profile, '.config', 'opencode'),
      file: join(folders.profile, '.config', 'opencode', 'opencode.jsonc'),
    },
  ];
}

/** The real user folders, from the real data directory the test setup forbids. */
export function realClientFolders(env: NodeJS.ProcessEnv): ClientFolders[] {
  const forbidden = env[FORBIDDEN_HOME_ENV]?.trim();
  if (!forbidden) return [];
  const localAppData = dirname(forbidden);
  const appDataRoot = dirname(localAppData);
  return [{ localAppData, appData: join(appDataRoot, 'Roaming'), profile: dirname(appDataRoot) }];
}

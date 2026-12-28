// Where the MCP clients keep their user-level config files on Linux. Claude Desktop does not exist there.
import { posix } from 'node:path';
import { CLIENT_ROOT_ENV, FORBIDDEN_HOME_ENV } from '../test-guard.js';
import type { ClientFolders, ClientLocation } from '../types.js';
import { configFolder, homeFolder } from './folders.js';

const { dirname, join } = posix;

const foldersOf = (home: string, config = join(home, '.config')): ClientFolders => ({
  profile: home,
  appData: config,
  localAppData: join(home, '.local', 'share'),
});

/** The user folders client files live in: the real ones, or the test stand-in, laid out the same way. */
export function clientFolders(env: NodeJS.ProcessEnv): ClientFolders | undefined {
  const root = env[CLIENT_ROOT_ENV]?.trim();
  if (root && env[FORBIDDEN_HOME_ENV]) return foldersOf(root);
  return foldersOf(homeFolder(env), configFolder(env));
}

export function clientLocations(folders: ClientFolders): ClientLocation[] {
  const { profile, appData } = folders;
  return [
    {
      client: 'cursor',
      id: 'client-cursor',
      label: 'Grok Build (formerly Cursor)',
      folder: join(profile, '.cursor'),
      file: join(profile, '.cursor', 'mcp.json'),
    },
    {
      client: 'vscode',
      id: 'client-vscode',
      label: 'VS Code',
      folder: join(appData, 'Code', 'User'),
      file: join(appData, 'Code', 'User', 'mcp.json'),
    },
    {
      client: 'copilot',
      id: 'client-copilot',
      label: 'GitHub Copilot (VS Code and CLI)',
      folder: join(profile, '.copilot'),
      file: join(profile, '.copilot', 'mcp-config.json'),
    },
    {
      client: 'codex',
      id: 'client-codex',
      label: 'Codex',
      folder: join(profile, '.codex'),
      file: join(profile, '.codex', 'config.toml'),
    },
    {
      client: 'claude-code',
      id: 'client-claude-code',
      label: 'Claude Code',
      folder: join(profile, '.claude'),
      file: join(profile, '.claude.json'),
    },
    {
      client: 'devin',
      id: 'client-devin',
      label: 'Devin (formerly Windsurf)',
      folder: join(appData, 'devin'),
      file: join(appData, 'devin', 'mcp_config.json'),
    },
    {
      client: 'cline',
      id: 'client-cline',
      label: 'Cline',
      folder: join(profile, '.cline', 'data', 'settings'),
      file: join(profile, '.cline', 'data', 'settings', 'cline_mcp_settings.json'),
    },
    {
      client: 'opencode',
      id: 'client-opencode',
      label: 'OpenCode',
      folder: join(appData, 'opencode'),
      file: join(appData, 'opencode', 'opencode.json'),
    },
    {
      client: 'opencode',
      id: 'client-opencode-jsonc',
      label: 'OpenCode',
      folder: join(appData, 'opencode'),
      file: join(appData, 'opencode', 'opencode.jsonc'),
    },
  ];
}

/** The real folders, from the real data directory (`~/.local/share/mcpier`) the test setup forbids. */
export function realClientFolders(env: NodeJS.ProcessEnv): ClientFolders[] {
  const forbidden = env[FORBIDDEN_HOME_ENV]?.trim();
  if (!forbidden) return [];
  const home = dirname(dirname(dirname(forbidden)));
  const usual = foldersOf(home);
  const config = configFolder({ HOME: home, XDG_CONFIG_HOME: env.XDG_CONFIG_HOME });
  return config === usual.appData ? [usual] : [usual, foldersOf(home, config)];
}

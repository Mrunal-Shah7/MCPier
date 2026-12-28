// Setup snippets for MCP clients (SPEC 2). Pure functions of the paths and port, so the CLI's
// `mcpier connect` and the dashboard's Clients page show the same text. The same function gives
// the structured entry that "Apply to client" writes (Sprint 10, decision 2): there is no second
// way of building MCPier's entries.

import { SYSTEM_WORDS, type System } from './system.js';

export const CONNECT_CLIENTS = [
  'claude-desktop',
  'claude-code',
  'cursor',
  'vscode',
  'copilot',
  'codex',
  'devin',
  'cline',
  'opencode',
  'generic',
] as const;
export type ConnectClient = (typeof CONNECT_CLIENTS)[number];

export interface ConnectInputs {
  /** The system the client runs on (default Windows): where it keeps its file. */
  system?: System;
  /** Absolute path of node.exe (stdio clients launch it directly, never a .cmd shim). */
  nodePath: string;
  /** Absolute path of the CLI's built entry script. */
  cliEntry: string;
  /** The gateway's port. */
  port: number;
  /**
   * A named profile: HTTP clients get its URL (`/mcp/p/<name>`), bridge clients `--profile <name>`,
   * and the entry is called `mcpier-<name>` so it can sit next to a plain `mcpier` entry.
   */
  profile?: string;
  /**
   * What runs MCPier's CLI for the bridge, before "stdio" (`mcpierCommand`): `npx -y mcpier-gateway@<major>`
   * when MCPier runs through npx. Without it, `nodePath` and `cliEntry` (the repository and a
   * global install).
   */
  launcher?: { command: string; args: string[] };
  /**
   * A gateway started with `MCPIER_HOME` or `MCPIER_PORT` (TR-009): the bridge is told the same
   * data folder and port, since a client starts it without those variables.
   */
  bridge?: { home?: string; port?: number };
}

/** The bridge arguments a gateway started with `MCPIER_HOME` or `MCPIER_PORT` needs (TR-009). */
export function bridgeOverrides(
  env: Record<string, string | undefined>,
  dataDir: string,
  port: number,
): ConnectInputs['bridge'] | undefined {
  const home = env.MCPIER_HOME?.trim() ? dataDir : undefined;
  const fixedPort = env.MCPIER_PORT?.trim() ? port : undefined;
  if (home === undefined && fixedPort === undefined) return undefined;
  return { ...(home !== undefined ? { home } : {}), ...(fixedPort !== undefined ? { port: fixedPort } : {}) };
}

/** `{ bridge }` to spread into `ConnectInputs`, or nothing. */
export const withBridge = (bridge: ConnectInputs['bridge'] | undefined): Pick<ConnectInputs, 'bridge'> =>
  bridge ? { bridge } : {};

export interface ClientSnippet {
  client: ConnectClient;
  title: string;
  /** How the client reaches MCPier: the stdio bridge or the HTTP endpoint. */
  transport: 'stdio' | 'http';
  /** Where the snippet goes, most likely first. Empty when it is a command to run. */
  configLocations: string[];
  format: 'json' | 'toml' | 'shell' | 'text';
  snippet: string;
  /** What to do with it, one step per line. */
  steps: string[];
  /**
   * The entry itself, as Apply writes it: its name (`key`), the member of the config file that
   * holds servers (`container`), and its value. Absent for `generic`.
   */
  entry?: ClientEntrySpec;
}

export interface ClientEntrySpec {
  /** `mcpServers`, `servers` (VS Code), `mcp` (OpenCode) or `mcp_servers` (Codex's TOML tables). */
  container: string;
  key: string;
  value: Record<string, unknown>;
}

export function isConnectClient(value: string): value is ConnectClient {
  return (CONNECT_CLIENTS as readonly string[]).includes(value);
}

export function mcpEndpointUrl(port: number, profile?: string): string {
  return profile && profile !== 'default'
    ? `http://127.0.0.1:${port}/mcp/p/${profile}`
    : `http://127.0.0.1:${port}/mcp`;
}

/**
 * A TOML string for a value: a literal string ('...', backslashes kept as they are) when it
 * can be one, otherwise a basic string with escapes.
 */
export function tomlString(value: string): string {
  const isControl = (char: string) => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f;
  const chars = [...value];
  if (!chars.some((char) => char === "'" || isControl(char))) return `'${value}'`;
  const escaped = chars.map((char) => {
    if (char !== '\\' && char !== '"' && !isControl(char)) return char;
    switch (char) {
      case '\\':
        return '\\\\';
      case '"':
        return '\\"';
      case '\n':
        return '\\n';
      case '\r':
        return '\\r';
      case '\t':
        return '\\t';
      default:
        return `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`;
    }
  });
  return `"${escaped.join('')}"`;
}

/** A command line for display: each part quoted when it has spaces or quotes. */
function commandLine(parts: string[]): string {
  return parts.map((part) => (/[\s"]/.test(part) ? `"${part.replace(/"/g, '\\"')}"` : part)).join(' ');
}

const json = (value: unknown) => JSON.stringify(value, null, 2);

export function connectSnippet(client: ConnectClient, inputs: ConnectInputs): ClientSnippet {
  const profile = inputs.profile && inputs.profile !== 'default' ? inputs.profile : undefined;
  const url = mcpEndpointUrl(inputs.port, profile);
  const base = inputs.launcher ?? { command: inputs.nodePath, args: [inputs.cliEntry] };
  const stdioEntry = {
    command: base.command,
    args: [
      ...base.args,
      'stdio',
      ...(inputs.bridge?.home !== undefined ? ['--home', inputs.bridge.home] : []),
      ...(inputs.bridge?.port !== undefined ? ['--port', String(inputs.bridge.port)] : []),
      ...(profile ? ['--profile', profile] : []),
    ],
  };
  /** The entry's name in the client's config. */
  const key = profile ? `mcpier-${profile}` : 'mcpier';
  const snippet = withProfileStep(profile, buildSnippet(client, inputs, { url, stdioEntry, key }));
  const entry = entryFor(client, { url, stdioEntry, key });
  return entry ? { ...snippet, entry } : snippet;
}

/** The entry each client gets: the bridge for clients that only launch commands, else the URL. */
function entryFor(
  client: ConnectClient,
  { url, stdioEntry, key }: { url: string; stdioEntry: { command: string; args: string[] }; key: string },
): ClientEntrySpec | undefined {
  switch (client) {
    case 'claude-desktop':
      return { container: 'mcpServers', key, value: { ...stdioEntry } };
    case 'claude-code':
      // What `claude mcp add --transport http --scope user` writes at the top of ~/.claude.json.
      return { container: 'mcpServers', key, value: { type: 'http', url } };
    case 'cursor':
      return { container: 'mcpServers', key, value: { url } };
    case 'vscode':
      return { container: 'servers', key, value: { type: 'http', url } };
    case 'copilot':
      return { container: 'mcpServers', key, value: { type: 'http', url, tools: ['*'] } };
    case 'codex':
      return { container: 'mcp_servers', key, value: { ...stdioEntry } };
    case 'devin':
      return { container: 'mcpServers', key, value: { url, transport: 'http' } };
    case 'cline':
      // Without a type Cline takes a URL for the old SSE transport.
      return { container: 'mcpServers', key, value: { type: 'streamableHttp', url } };
    case 'opencode':
      return { container: 'mcp', key, value: { type: 'remote', url } };
    case 'generic':
      return undefined;
  }
}

/** A named profile's snippet says so first. */
function withProfileStep(profile: string | undefined, snippet: ClientSnippet): ClientSnippet {
  if (!profile) return snippet;
  return {
    ...snippet,
    steps: [
      `This connects to the MCPier profile "${profile}": the client sees only that profile's servers.`,
      ...snippet.steps,
    ],
  };
}

function buildSnippet(
  client: ConnectClient,
  inputs: ConnectInputs,
  { url, stdioEntry, key }: { url: string; stdioEntry: { command: string; args: string[] }; key: string },
): ClientSnippet {
  const linux = inputs.system === 'linux';
  switch (client) {
    case 'claude-desktop':
      return {
        client,
        title: 'Claude Desktop',
        transport: 'stdio',
        configLocations: [
          '%APPDATA%\\Claude\\claude_desktop_config.json',
          '%LOCALAPPDATA%\\Packages\\Claude_pzs8sxrjxfjjc\\LocalCache\\Roaming\\Claude\\claude_desktop_config.json (Microsoft Store / MSIX install)',
        ],
        format: 'json',
        snippet: json({ mcpServers: { [key]: stdioEntry } }),
        steps: [
          'Open the config file (Settings > Developer > Edit Config), or create it.',
          `Add the "${key}" entry under "mcpServers" (keep any entries already there).`,
          'Quit Claude Desktop fully (also from the system tray) and start it again.',
          'The bridge starts MCPier if it is not running.',
        ],
      };
    case 'claude-code':
      return {
        client,
        title: 'Claude Code',
        transport: 'http',
        configLocations: [],
        format: 'shell',
        snippet: `claude mcp add --transport http --scope user ${key} ${url}`,
        steps: [
          'Run the command once. "--scope user" makes MCPier available in every project.',
          'MCPier must be running (mcpier start).',
        ],
      };
    case 'cursor':
      return {
        client,
        title: 'Grok Build (formerly Cursor)',
        transport: 'http',
        configLocations: linux
          ? ['~/.cursor/mcp.json (every project)', '.cursor/mcp.json in a project folder']
          : ['%USERPROFILE%\\.cursor\\mcp.json (every project)', '.cursor\\mcp.json in a project folder'],
        format: 'json',
        snippet: json({ mcpServers: { [key]: { url } } }),
        steps: [
          `Add the "${key}" entry under "mcpServers" (keep any entries already there).`,
          'Restart Grok Build if it does not pick the change up.',
          'MCPier must be running (mcpier start).',
        ],
      };
    case 'vscode':
      return {
        client,
        title: 'VS Code',
        transport: 'http',
        configLocations: [
          'The user mcp.json (Command Palette: "MCP: Open User Configuration")',
          `.vscode${linux ? '/' : '\\'}mcp.json in a workspace folder`,
        ],
        format: 'json',
        snippet: json({ servers: { [key]: { type: 'http', url } } }),
        steps: [
          `Add the "${key}" entry under "servers" (VS Code uses "servers", not "mcpServers").`,
          'MCPier must be running (mcpier start).',
          VSCODE_NOTE,
        ],
      };
    case 'copilot':
      return {
        client,
        title: 'GitHub Copilot (VS Code and CLI)',
        transport: 'http',
        configLocations: [linux ? '~/.copilot/mcp-config.json' : '%USERPROFILE%\\.copilot\\mcp-config.json'],
        format: 'json',
        snippet: json({ mcpServers: { [key]: { type: 'http', url, tools: ['*'] } } }),
        steps: [
          `Add the "${key}" entry under "mcpServers" (keep any entries already there).`,
          'Start a new Copilot session.',
          'MCPier must be running (mcpier start).',
          'If Copilot in VS Code shows MCPier twice, take it out of the VS Code file: that one passes its servers on.',
        ],
      };
    case 'codex':
      return {
        client,
        title: 'Codex',
        transport: 'stdio',
        configLocations: [linux ? '~/.codex/config.toml' : '%USERPROFILE%\\.codex\\config.toml'],
        format: 'toml',
        snippet: [
          `[mcp_servers.${key}]`,
          `command = ${tomlString(stdioEntry.command)}`,
          `args = [${stdioEntry.args.map(tomlString).join(', ')}]`,
        ].join('\n'),
        steps: [
          'Add the table to config.toml.',
          'This uses the stdio bridge, which starts MCPier if it is not running.',
          `To use the HTTP endpoint instead: [mcp_servers.${key}] with url = '${url}'.`,
        ],
      };
    case 'devin':
      return {
        client,
        title: 'Devin (formerly Windsurf)',
        transport: 'http',
        configLocations: [linux ? '~/.config/devin/mcp_config.json' : '%APPDATA%\\devin\\mcp_config.json'],
        format: 'json',
        snippet: json({ mcpServers: { [key]: { url, transport: 'http' } } }),
        steps: [
          `Add the "${key}" entry under "mcpServers" (keep any entries already there).`,
          'Start a new Devin session.',
          'MCPier must be running (mcpier start).',
        ],
      };
    case 'cline':
      return {
        client,
        title: 'Cline',
        transport: 'http',
        configLocations: [
          linux
            ? '~/.cline/data/settings/cline_mcp_settings.json'
            : '%USERPROFILE%\\.cline\\data\\settings\\cline_mcp_settings.json',
        ],
        format: 'json',
        snippet: json({ mcpServers: { [key]: { type: 'streamableHttp', url } } }),
        steps: [
          'Open the file with MCP Servers > Configure > Configure MCP Servers in Cline, or create it.',
          `Add the "${key}" entry under "mcpServers" (keep any entries already there).`,
          'MCPier must be running (mcpier start).',
        ],
      };
    case 'opencode':
      return {
        client,
        title: 'OpenCode',
        transport: 'http',
        configLocations: linux
          ? ['~/.config/opencode/opencode.json', '~/.config/opencode/opencode.jsonc (if you have that one)']
          : [
              '%USERPROFILE%\\.config\\opencode\\opencode.json',
              '%USERPROFILE%\\.config\\opencode\\opencode.jsonc (if you have that one)',
            ],
        format: 'json',
        snippet: json({ mcp: { [key]: { type: 'remote', url } } }),
        steps: [
          `Add the "${key}" entry under "mcp" (OpenCode 1; keep any entries already there).`,
          'Restart OpenCode.',
          'MCPier must be running (mcpier start).',
        ],
      };
    case 'generic':
      return {
        client,
        title: 'Any other client',
        transport: 'http',
        configLocations: [],
        format: 'text',
        snippet: [
          `HTTP (Streamable HTTP) URL: ${url}`,
          `Command (stdio):            ${commandLine([stdioEntry.command, ...stdioEntry.args])}`,
        ].join('\n'),
        steps: [
          'If the client accepts a URL, use the URL (MCPier must be running).',
          `If it only launches commands, use the command: ${SYSTEM_WORDS[inputs.system ?? 'windows'].node} with the script path and "stdio" as arguments.`,
          'The stdio command starts MCPier if it is not running.',
        ],
      };
  }
}

/** Its own agent ends, and VS Code does not move the entries by itself (TR-088). */
export const VSCODE_NOTE = 'VS Code stops reading this file in February 2027. Set up GitHub Copilot too.';

/** Why a client cannot be used on this system. */
export const clientUnavailable = (client: string, system: System | undefined): string | undefined =>
  client === 'claude-desktop' && system === 'linux' ? 'Claude Desktop is not available on Linux.' : undefined;

/** Every client that exists on this system. */
export function connectSnippets(inputs: ConnectInputs): ClientSnippet[] {
  return CONNECT_CLIENTS.filter((client) => !clientUnavailable(client, inputs.system)).map((client) =>
    connectSnippet(client, inputs),
  );
}

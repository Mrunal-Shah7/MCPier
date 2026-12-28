import { describe, expect, it } from 'vitest';
import {
  bridgeOverrides,
  CONNECT_CLIENTS,
  connectSnippet,
  connectSnippets,
  isConnectClient,
  tomlString,
  withBridge,
} from '../src/index.js';

const INPUTS = {
  nodePath: 'C:\\Program Files\\nodejs\\node.exe',
  cliEntry: 'C:\\Users\\me\\code\\MCPier\\apps\\cli\\dist\\mcpier.js',
  port: 48123,
};
const URL = 'http://127.0.0.1:48123/mcp';

describe('connect snippets', () => {
  it('has one snippet per client, in order', () => {
    expect(connectSnippets(INPUTS).map((snippet) => snippet.client)).toEqual([...CONNECT_CLIENTS]);
    expect(isConnectClient('cursor')).toBe(true);
    expect(isConnectClient('nope')).toBe(false);
  });

  it('claude-desktop: the stdio bridge with node.exe and the script, as valid JSON', () => {
    const snippet = connectSnippet('claude-desktop', INPUTS);
    expect(snippet.transport).toBe('stdio');
    expect(JSON.parse(snippet.snippet)).toEqual({
      mcpServers: { mcpier: { command: INPUTS.nodePath, args: [INPUTS.cliEntry, 'stdio'] } },
    });
    expect(snippet.snippet).toContain('C:\\\\Program Files\\\\nodejs\\\\node.exe');
    expect(snippet.configLocations[0]).toBe('%APPDATA%\\Claude\\claude_desktop_config.json');
    expect(snippet.configLocations[1]).toContain('LocalCache\\Roaming\\Claude');
  });

  it('claude-code: one command with the real port', () => {
    expect(connectSnippet('claude-code', INPUTS).snippet).toBe(
      `claude mcp add --transport http --scope user mcpier ${URL}`,
    );
  });

  it('cursor: mcpServers with a url', () => {
    expect(JSON.parse(connectSnippet('cursor', INPUTS).snippet)).toEqual({
      mcpServers: { mcpier: { url: URL } },
    });
  });

  it('vscode: servers with type http', () => {
    expect(JSON.parse(connectSnippet('vscode', INPUTS).snippet)).toEqual({
      servers: { mcpier: { type: 'http', url: URL } },
    });
  });

  it('copilot: http with every tool; the VS Code steps point at it (TR-088)', () => {
    const { snippet, entry, configLocations } = connectSnippet('copilot', INPUTS);
    expect(JSON.parse(snippet)).toEqual({
      mcpServers: { mcpier: { type: 'http', url: URL, tools: ['*'] } },
    });
    expect(JSON.parse(snippet)).toEqual({ [entry!.container]: { [entry!.key]: entry!.value } });
    expect(configLocations).toEqual(['%USERPROFILE%\\.copilot\\mcp-config.json']);
    expect(connectSnippet('copilot', { ...INPUTS, system: 'linux' }).configLocations).toEqual([
      '~/.copilot/mcp-config.json',
    ]);
    expect(connectSnippet('vscode', INPUTS).steps.at(-1)).toContain('February 2027');
  });

  it('devin, cline and opencode: each in its own words, on both systems', () => {
    const of = (client: 'devin' | 'cline' | 'opencode', system: 'windows' | 'linux' = 'windows') =>
      connectSnippet(client, { ...INPUTS, system });
    expect(JSON.parse(of('devin').snippet)).toEqual({
      mcpServers: { mcpier: { url: URL, transport: 'http' } },
    });
    expect(JSON.parse(of('cline').snippet)).toEqual({
      mcpServers: { mcpier: { type: 'streamableHttp', url: URL } },
    });
    expect(JSON.parse(of('opencode').snippet)).toEqual({ mcp: { mcpier: { type: 'remote', url: URL } } });
    for (const client of ['devin', 'cline', 'opencode'] as const) {
      const { entry, snippet } = of(client);
      expect(JSON.parse(snippet)).toEqual({ [entry!.container]: { [entry!.key]: entry!.value } });
    }
    expect(of('devin').configLocations).toEqual(['%APPDATA%\\devin\\mcp_config.json']);
    expect(of('devin', 'linux').configLocations).toEqual(['~/.config/devin/mcp_config.json']);
    expect(of('cline', 'linux').configLocations[0]).toBe('~/.cline/data/settings/cline_mcp_settings.json');
    expect(of('opencode', 'linux').configLocations[0]).toBe('~/.config/opencode/opencode.json');
  });

  it('codex: a TOML table with literal strings, backslashes kept', () => {
    expect(connectSnippet('codex', INPUTS).snippet).toBe(
      [
        '[mcp_servers.mcpier]',
        "command = 'C:\\Program Files\\nodejs\\node.exe'",
        "args = ['C:\\Users\\me\\code\\MCPier\\apps\\cli\\dist\\mcpier.js', 'stdio']",
      ].join('\n'),
    );
  });

  it('generic: the URL and a quoted command line', () => {
    const snippet = connectSnippet('generic', INPUTS).snippet;
    expect(snippet).toContain(URL);
    expect(snippet).toContain(`"${INPUTS.nodePath}" ${INPUTS.cliEntry} stdio`);
  });

  it('escapes awkward paths correctly', () => {
    const odd = { ...INPUTS, cliEntry: 'C:\\Users\\O\'Brien "x"\\mcpier.js' };
    expect(JSON.parse(connectSnippet('claude-desktop', odd).snippet).mcpServers.mcpier.args[0]).toBe(
      odd.cliEntry,
    );
    expect(connectSnippet('codex', odd).snippet).toContain('"C:\\\\Users\\\\O\'Brien \\"x\\"\\\\mcpier.js"');
  });
});

describe('tomlString', () => {
  it.each([
    ['C:\\a b\\c.exe', "'C:\\a b\\c.exe'"],
    ["it's", '"it\'s"'],
    ['line\nbreak', '"line\\nbreak"'],
    ['tab\there', '"tab\\there"'],
  ])('%j', (input, expected) => {
    expect(tomlString(input)).toBe(expected);
  });
});

describe('a gateway started with MCPIER_HOME or MCPIER_PORT (TR-009)', () => {
  it('the bridge is told the same data folder and port; none without the variables', () => {
    expect(bridgeOverrides({}, 'C:\\data', 47801)).toBeUndefined();
    const bridge = bridgeOverrides({ MCPIER_HOME: 'C:\\data', MCPIER_PORT: '47801' }, 'C:\\data', 47801);
    expect(bridge).toEqual({ home: 'C:\\data', port: 47801 });
    const snippet = connectSnippet('claude-desktop', { ...INPUTS, ...withBridge(bridge), profile: 'work' });
    expect(JSON.parse(snippet.snippet).mcpServers['mcpier-work'].args).toEqual([
      INPUTS.cliEntry,
      'stdio',
      '--home',
      'C:\\data',
      '--port',
      '47801',
      '--profile',
      'work',
    ]);
    expect(bridgeOverrides({ MCPIER_PORT: '47801' }, 'C:\\data', 47801)).toEqual({ port: 47801 });
  });
});

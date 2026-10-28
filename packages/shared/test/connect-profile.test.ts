// Sprint 8: the shared snippet generator with a profile. HTTP clients get the profile's URL,
// bridge clients `--profile <name>`, and the entry is named `mcpier-<name>`. Without a profile
// (or with `default`) every snippet is exactly as before (connect.test.ts).
import { describe, expect, it } from 'vitest';
import { CONNECT_CLIENTS, connectSnippet, connectSnippets, mcpEndpointUrl } from '../src/index.js';

const INPUTS = {
  nodePath: 'C:\\Program Files\\nodejs\\node.exe',
  cliEntry: 'C:\\Users\\me\\code\\MCPier\\apps\\cli\\dist\\mcpier.js',
  port: 48123,
};
const WORK = { ...INPUTS, profile: 'work' };
const URL = 'http://127.0.0.1:48123/mcp/p/work';

describe('connect snippets with a profile', () => {
  it('the default profile changes nothing, for every client', () => {
    expect(connectSnippets({ ...INPUTS, profile: 'default' })).toEqual(connectSnippets(INPUTS));
    expect(mcpEndpointUrl(48123, 'default')).toBe('http://127.0.0.1:48123/mcp');
    expect(mcpEndpointUrl(48123, 'work')).toBe(URL);
  });

  it.each(CONNECT_CLIENTS)('%s: names the profile in its first step', (client) => {
    const snippet = connectSnippet(client, WORK);
    expect(snippet.steps[0]).toBe(
      'This connects to the MCPier profile "work": the client sees only that profile\'s servers.',
    );
    expect(snippet.steps.slice(1)).toEqual(
      connectSnippet(client, INPUTS).steps.map((step) =>
        step
          .replace(/"mcpier"/g, '"mcpier-work"')
          .replace('[mcp_servers.mcpier]', '[mcp_servers.mcpier-work]')
          .replace("/mcp'", "/mcp/p/work'"),
      ),
    );
    expect(snippet.snippet).not.toMatch(/\/mcp(?!\/p\/work)\b/);
  });

  it('claude-desktop: the bridge with --profile, entry mcpier-work', () => {
    expect(JSON.parse(connectSnippet('claude-desktop', WORK).snippet)).toEqual({
      mcpServers: {
        'mcpier-work': { command: INPUTS.nodePath, args: [INPUTS.cliEntry, 'stdio', '--profile', 'work'] },
      },
    });
  });

  it('claude-code: the profile URL', () => {
    expect(connectSnippet('claude-code', WORK).snippet).toBe(
      `claude mcp add --transport http --scope user mcpier-work ${URL}`,
    );
  });

  it('cursor and vscode: the profile URL', () => {
    expect(JSON.parse(connectSnippet('cursor', WORK).snippet)).toEqual({
      mcpServers: { 'mcpier-work': { url: URL } },
    });
    expect(JSON.parse(connectSnippet('vscode', WORK).snippet)).toEqual({
      servers: { 'mcpier-work': { type: 'http', url: URL } },
    });
  });

  it('codex: a table named mcpier-work with --profile', () => {
    expect(connectSnippet('codex', WORK).snippet).toBe(
      [
        '[mcp_servers.mcpier-work]',
        "command = 'C:\\Program Files\\nodejs\\node.exe'",
        "args = ['C:\\Users\\me\\code\\MCPier\\apps\\cli\\dist\\mcpier.js', 'stdio', '--profile', 'work']",
      ].join('\n'),
    );
    expect(connectSnippet('codex', WORK).steps.at(-1)).toContain(`url = '${URL}'`);
  });

  it('generic: the profile URL and the bridge command with --profile', () => {
    const snippet = connectSnippet('generic', WORK).snippet;
    expect(snippet).toContain(URL);
    expect(snippet).toContain(`"${INPUTS.nodePath}" ${INPUTS.cliEntry} stdio --profile work`);
  });
});

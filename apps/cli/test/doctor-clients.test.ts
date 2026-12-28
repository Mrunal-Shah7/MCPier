// Sprint 10, Phase 2: `doctor`'s per-client check (decision 11), for each client and state, with
// the fix it gives. Every file lives under a temporary stand-in for the user's folders.
import { afterAll, describe, expect, it } from 'vitest';
import { clientFolders, clientLocations } from '@mcpier/core';
import { connectSnippet, type ClientId } from '@mcpier/shared';
import { checkClient } from '../src/doctor/clients.js';
import { CLIENTS_HERE, createClientRoot } from '../../../test/helpers/clients.js';

const PORT = 47911;
const NODE = process.execPath;
const ENTRY = 'C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\mcpier-gateway\\lib\\mcpier.js';
const SECRET = 'ghp_DoctorClientSecret777';
const roots: ReturnType<typeof createClientRoot>[] = [];
afterAll(() => roots.forEach((root) => root.cleanup()));

function world() {
  const root = createClientRoot();
  roots.push(root);
  const location = (client: ClientId) =>
    clientLocations(clientFolders(root.env)!).find(
      (entry) => entry.client === client && !entry.id.endsWith('-store'),
    )!;
  const run = (client: ClientId) =>
    checkClient(location(client), {
      env: root.env,
      profileExists: (profile) => profile === 'default',
      expected: (name, profile) =>
        connectSnippet(name, { nodePath: NODE, cliEntry: ENTRY, port: PORT, profile }).entry,
    });
  return { root, run };
}

const good: Record<ClientId, string> = {
  'claude-desktop': JSON.stringify({ mcpServers: { mcpier: { command: NODE, args: [ENTRY, 'stdio'] } } }),
  cursor: JSON.stringify({ mcpServers: { mcpier: { url: `http://127.0.0.1:${PORT}/mcp` } } }),
  vscode: `{ // c\n "servers": { "mcpier": { "type": "http", "url": "http://127.0.0.1:${PORT}/mcp" } } }`,
  copilot: JSON.stringify({
    mcpServers: { mcpier: { type: 'http', url: `http://127.0.0.1:${PORT}/mcp`, tools: ['*'] } },
  }),
  codex: `[mcp_servers.mcpier]\ncommand = '${NODE}'\nargs = ['${ENTRY}', 'stdio']\n`,
  'claude-code': JSON.stringify({
    mcpServers: { mcpier: { type: 'http', url: `http://127.0.0.1:${PORT}/mcp` } },
  }),
  devin: JSON.stringify({
    mcpServers: { mcpier: { url: `http://127.0.0.1:${PORT}/mcp`, transport: 'http' } },
  }),
  cline: JSON.stringify({
    mcpServers: { mcpier: { type: 'streamableHttp', url: `http://127.0.0.1:${PORT}/mcp` } },
  }),
  opencode: `{ // c\n "mcp": { "mcpier": { "type": "remote", "url": "http://127.0.0.1:${PORT}/mcp" }, } }`,
};
const outdated: Record<ClientId, string> = {
  'claude-desktop': good['claude-desktop'].replace(/mcpier-gateway/g, 'old-place'),
  cursor: good.cursor.replace(String(PORT), '1234'),
  vscode: good.vscode.replace(String(PORT), '1234'),
  copilot: good.copilot.replace(String(PORT), '1234'),
  codex: `[mcp_servers.mcpier]\ncommand = "npx"\nargs = ["-y", "mcpier-gateway@1", "stdio"]\n`,
  'claude-code': good['claude-code'].replace(String(PORT), '1234'),
  devin: good.devin.replace(String(PORT), '1234'),
  cline: good.cline.replace(String(PORT), '1234'),
  opencode: good.opencode.replace(String(PORT), '1234'),
};
const CLIENTS = CLIENTS_HERE;

describe('doctor: OpenCode', () => {
  it("version 2's layout: says where to put the entry by hand", () => {
    const { root, run } = world();
    root.write('opencode', '{ "mcp": { "servers": {} } }');
    expect(run('opencode')).toMatchObject({
      status: 'warn',
      message: expect.stringContaining("OpenCode 2's layout is not supported yet."),
      fix: expect.stringContaining(`"mcpier": {"type":"remote","url":"http://127.0.0.1:${PORT}/mcp"}`),
    });
  });
});

describe('doctor: each client state', () => {
  it.each(CLIENTS)('%s: not found, no file, set up, outdated, no entry, unreadable', (client) => {
    const { root, run } = world();
    expect(run(client)).toMatchObject({ status: 'pass', message: expect.stringContaining('not found') });
    root.install(client);
    expect(run(client)).toMatchObject({ status: 'pass', message: expect.stringContaining('no config file') });
    root.write(client, good[client]);
    expect(run(client)).toMatchObject({ status: 'pass', message: expect.stringContaining('is set up') });
    root.write(client, outdated[client]);
    const stale = run(client);
    expect(stale).toMatchObject({ status: 'warn', fix: expect.stringContaining(`mcpier apply ${client}`) });
    expect(stale.message).toMatch(/port 1234|old-place|through npx/);
    root.write(
      client,
      client === 'codex'
        ? `[mcp_servers.x.env]\nT = "${SECRET}"\n`
        : JSON.stringify({ mcpServers: { x: { env: { T: SECRET } } }, servers: {}, mcp: {} }),
    );
    expect(run(client)).toMatchObject({
      status: 'warn',
      message: expect.stringContaining('no MCPier entry'),
    });
    root.write(
      client,
      client === 'codex' ? `T = "${SECRET}"\nx = = 1\n` : `{"mcpServers": {"x": {"env": {"T": ${SECRET}}}}}`,
    );
    const broken = run(client);
    expect(broken).toMatchObject({ status: 'warn', message: expect.stringMatching(/line \d+, column \d+/) });
    expect(JSON.stringify(broken)).not.toContain(SECRET.slice(0, 10));
  });
});

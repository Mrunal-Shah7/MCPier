// Sprint 8: `mcpier bridge --profile <name>` (the same command as `mcpier stdio`) relays to the
// profile's path in both eras; an unknown or malformed profile exits non-zero at once with
// nothing on standard output.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { MODERN_PROTOCOL_VERSION } from '@mcpier/core';
import { fixtureScripts } from '@mcpier/test-fixtures';
import { CLI_ENTRY } from '../../../test/helpers/cli.js';
import { getFreePort } from '../../../test/helpers/ports.js';
import { createTempHome, type TempHome } from '../../../test/helpers/temp-home.js';

let home: TempHome | undefined;
const clients: Client[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close().catch(() => {})));
  await home?.cleanup();
  home = undefined;
});

const stdio = (name: string) => ({
  name,
  transport: 'stdio',
  command: process.execPath,
  args: [fixtureScripts.stdio],
});

async function setup(): Promise<NodeJS.ProcessEnv> {
  home = createTempHome();
  const port = await getFreePort();
  mkdirSync(home.dir, { recursive: true });
  writeFileSync(
    home.paths.config,
    JSON.stringify({
      servers: [stdio('local'), stdio('other')],
      profiles: [{ name: 'work', servers: ['local'] }],
    }),
  );
  return home.env(port);
}

async function waitUntil(check: () => Promise<boolean>, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe.each(['modern', 'legacy'] as const)('%s client through mcpier bridge --profile', (era) => {
  it("relays to the profile's path: only its servers", async () => {
    const env = await setup();
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [CLI_ENTRY, 'bridge', '--profile', 'work'],
      env: env as Record<string, string>,
      stderr: 'pipe',
    });
    const errors: Error[] = [];
    const client = new Client(
      { name: `bridged-profile-${era}`, version: '1.0.0' },
      {
        versionNegotiation: { mode: era === 'modern' ? { pin: MODERN_PROTOCOL_VERSION } : 'legacy' } as never,
      },
    );
    client.onerror = (error) => errors.push(error);
    await client.connect(transport);
    clients.push(client);
    expect(client.getServerVersion()?.title).toBe('MCPier · work');
    const names = async () =>
      (
        (await client.callTool({ name: 'list_servers', arguments: {} })).structuredContent as {
          servers: { name: string }[];
        }
      ).servers.map((server) => server.name);
    expect(await names()).toEqual(['local']);
    await waitUntil(async () => {
      const found = await client.callTool({ name: 'search_tools', arguments: { query: 'echo', limit: 20 } });
      const results = (found.structuredContent as { results: { name: string; available: boolean }[] })
        .results;
      return results.some((match) => match.name === 'local__echo' && match.available);
    });
    const outside = await client.callTool({
      name: 'call_tool',
      arguments: { name: 'other__echo', arguments: { text: 'x' } },
    });
    expect(outside.isError).toBe(true);
    expect(errors).toEqual([]);
  });
});

describe('mcpier bridge with a profile MCPier does not have', () => {
  it.each([
    [['bridge', '--profile', 'nope'], /MCPier has no profile named "nope"/],
    [['stdio', '--profile', 'Not-A-Name'], /"Not-A-Name" is not a profile name/],
  ])('%j exits non-zero with nothing on standard output', async (args, message) => {
    const env = await setup();
    const child = spawn(process.execPath, [CLI_ENTRY, ...args], { env, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));
    // A client would have sent its first message already; it must not be answered.
    child.stdin.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'x', version: '1' } } })}\n`,
    );
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    expect(code).toBe(2);
    expect(stdout).toBe('');
    expect(stderr).toMatch(message);
  });
});

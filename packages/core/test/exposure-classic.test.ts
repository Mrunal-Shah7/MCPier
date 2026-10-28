// Sprint 9, critical rule 10: with `codeMode.exposure` set to `classic`, `/mcp` and every profile
// path answer exactly as 1.2.0 did. The file snapshot below was written by this test from the 1.2.0
// code, before code mode existed, and pins what clients see: the tool list (with its cache hints),
// the instructions, the server's identity and capabilities, in both eras.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { MODERN_PROTOCOL_VERSION, projectVersion } from '@mcpier/core';
import { fixtureScripts } from '@mcpier/test-fixtures';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  type TestGateway,
} from '../../../test/helpers/gateway.js';

let t: TestGateway;
const open: Client[] = [];

beforeAll(async () => {
  t = await startTestGateway({
    timing: FAST_TIMING,
    config: {
      servers: [
        { name: 'alpha', transport: 'stdio', command: process.execPath, args: [fixtureScripts.stdio] },
      ],
      profiles: [{ name: 'work', servers: ['alpha'] }],
      // Absent before 1.3.0; `classic` must behave the same.
      settings: { codeMode: { exposure: 'classic' } },
    } as never,
  });
  await waitForStatus(t.gateway, 'alpha', 'ready');
});

afterAll(async () => {
  await Promise.all(open.map((client) => client.close().catch(() => {})));
  await t.cleanup();
});

/** What a client sees of the server: the raw `tools/list` result, instructions, identity, capabilities. */
export async function clientView(gatewayUrl: string, era: 'modern' | 'legacy', path: string) {
  const client = new Client(
    { name: `classic-${era}`, version: '1.0' },
    { versionNegotiation: { mode: era === 'modern' ? { pin: MODERN_PROTOCOL_VERSION } : 'legacy' } as never },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(`${gatewayUrl}${path}`)));
  open.push(client);
  const list = await client.listTools();
  return {
    tools: list,
    instructions: client.getInstructions(),
    server: client.getServerVersion(),
    capabilities: client.getServerCapabilities(),
  };
}

describe('Classic is 1.2.0', () => {
  it.each([
    ['modern', '/mcp'],
    ['legacy', '/mcp'],
    ['modern', '/mcp/p/work'],
    ['legacy', '/mcp/p/work'],
  ] as const)('%s %s', async (era, path) => {
    // The version is the only thing a release changes on purpose.
    const view = JSON.parse(
      JSON.stringify(await clientView(t.gateway.url, era, path)).replaceAll(
        `"${projectVersion()}"`,
        '"<version>"',
      ),
    );
    const name = `${era}${path.replaceAll('/', '_')}`;
    await expect(`${JSON.stringify(view, null, 2)}\n`).toMatchFileSnapshot(
      `./__snapshots__/classic-${name}.json`,
    );
  });
});

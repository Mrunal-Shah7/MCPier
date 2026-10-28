// Sprint 9, Phase 3: `codeMode.exposure` decides what clients see, on /mcp and every profile path,
// in both eras: each mode's tools and instructions, a hidden tool called anyway answering like an
// unknown tool, a change applying to the next request (an open legacy session too), and the
// search result's shape per mode. Also measures the serialized tools/list per mode (SPRINT-09-NOTES).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import {
  BOTH_INSTRUCTIONS,
  CODE_INSTRUCTIONS,
  MCP_INSTRUCTIONS,
  MODERN_PROTOCOL_VERSION,
} from '@mcpier/core';
import { estimateTokens, type CodeModeExposure } from '@mcpier/shared';
import { fixtureScripts } from '@mcpier/test-fixtures';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  waitUntil,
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
    } as never,
  });
  await waitForStatus(t.gateway, 'alpha', 'ready');
  t.gateway.meta.refresh();
});

afterAll(async () => {
  await Promise.all(open.map((client) => client.close().catch(() => {})));
  await t.cleanup();
});

async function setExposure(exposure: CodeModeExposure): Promise<void> {
  await fetch(`${t.gateway.url}/api/settings`, {
    method: 'PATCH',
    headers: { authorization: `Bearer ${t.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ codeMode: { exposure } }),
  });
  await waitUntil(() => t.gateway.config.config.settings.codeMode?.exposure === exposure);
}

async function connect(era: 'modern' | 'legacy', path: string): Promise<Client> {
  const client = new Client(
    { name: `exposure-${era}`, version: '1.0' },
    { versionNegotiation: { mode: era === 'modern' ? { pin: MODERN_PROTOCOL_VERSION } : 'legacy' } as never },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(`${t.gateway.url}${path}`)));
  open.push(client);
  return client;
}

const toolNames = async (client: Client) => (await client.listTools()).tools.map((tool) => tool.name);

const CASES = [
  ['modern', '/mcp'],
  ['legacy', '/mcp'],
  ['modern', '/mcp/p/work'],
  ['legacy', '/mcp/p/work'],
] as const;

const EXPECTED: Record<CodeModeExposure, { tools: string[]; instructions: string }> = {
  classic: { tools: ['list_servers', 'search_tools', 'call_tool'], instructions: MCP_INSTRUCTIONS },
  code: { tools: ['list_servers', 'search_tools', 'execute'], instructions: CODE_INSTRUCTIONS },
  both: { tools: ['list_servers', 'search_tools', 'call_tool', 'execute'], instructions: BOTH_INSTRUCTIONS },
};

describe('each mode', () => {
  it('the instructions stay under 800 characters', () => {
    for (const { instructions } of Object.values(EXPECTED)) expect(instructions.length).toBeLessThan(800);
  });

  for (const exposure of ['classic', 'code', 'both'] as const) {
    it.each(CASES)(`${exposure}: %s %s lists its tools and instructions`, async (era, path) => {
      await setExposure(exposure);
      const client = await connect(era, path);
      expect(await toolNames(client)).toEqual(EXPECTED[exposure].tools);
      expect(client.getInstructions()).toBe(EXPECTED[exposure].instructions);
    });
  }

  it('the default (no setting) is both', async () => {
    await fetch(`${t.gateway.url}/api/settings`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${t.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ codeMode: null }),
    });
    await waitUntil(() => t.gateway.config.config.settings.codeMode === undefined);
    expect(await toolNames(await connect('modern', '/mcp'))).toEqual(EXPECTED.both.tools);
  });
});

describe('a hidden tool', () => {
  it.each(CASES)('called anyway on %s %s, answers like an unknown tool', async (era, path) => {
    await setExposure('classic');
    const client = await connect(era, path);
    const hidden = await client
      .callTool({ name: 'execute', arguments: { code: 'return 1;' } })
      .catch((error: Error) => error);
    const unknown = await client
      .callTool({ name: 'no_such_tool', arguments: {} })
      .catch((error: Error) => error);
    expect(hidden).toBeInstanceOf(Error);
    expect((hidden as Error).message.replace('execute', 'X')).toBe(
      (unknown as Error).message.replace('no_such_tool', 'X'),
    );
    await setExposure('code');
    const callTool = await (
      await connect(era, path)
    )
      .callTool({ name: 'call_tool', arguments: { name: 'alpha__echo' } })
      .catch((error: Error) => error);
    expect((callTool as Error).message.replace('call_tool', 'X')).toBe(
      (unknown as Error).message.replace('no_such_tool', 'X'),
    );
  });
});

describe('a change applies to the next request', () => {
  it('the next modern request sees it at once; an open legacy session at its next request', async () => {
    await setExposure('classic');
    const modern = await connect('modern', '/mcp');
    const legacy = await connect('legacy', '/mcp');
    expect(await toolNames(modern)).toEqual(EXPECTED.classic.tools);
    expect(await toolNames(legacy)).toEqual(EXPECTED.classic.tools);
    await setExposure('code');
    // The SDK client keeps its tools/list for the 24-hour cache hint (the reason Settings says to
    // reconnect): this one still answers from its cache. A new request sees the change at once.
    expect(await toolNames(modern)).toEqual(EXPECTED.classic.tools);
    expect(await toolNames(await connect('modern', '/mcp'))).toEqual(EXPECTED.code.tools);
    expect((await toolNames(legacy)).sort()).toEqual([...EXPECTED.code.tools].sort());
    const run = (await legacy.callTool({ name: 'execute', arguments: { code: 'return 2;' } })) as {
      structuredContent: { result: unknown };
    };
    expect(run.structuredContent.result).toBe(2);
    await setExposure('classic');
    expect((await toolNames(legacy)).sort()).toEqual([...EXPECTED.classic.tools].sort());
  });
});

describe('search results by mode', () => {
  it('classic: 1.2.0 shape; code: signature without inputSchema; both: both', async () => {
    const search = async () =>
      (await (
        await connect('modern', '/mcp')
      ).callTool({ name: 'search_tools', arguments: { query: 'echo', server: 'alpha', limit: 1 } })) as {
        content: { text: string }[];
        structuredContent: { results: Record<string, unknown>[] };
      };
    await setExposure('classic');
    const classic = await search();
    expect(classic.structuredContent.results[0]).toHaveProperty('inputSchema');
    expect(classic.structuredContent.results[0]).not.toHaveProperty('signature');
    expect(classic.content[0]!.text).not.toContain('signature');
    await setExposure('code');
    const code = await search();
    expect(code.structuredContent.results[0]).not.toHaveProperty('inputSchema');
    expect(code.structuredContent.results[0]!.signature).toMatch(
      /^\/\*\* Returns the given text unchanged\. \*\/\ntools\.alpha__echo\(input: \{/,
    );
    expect(code.content[0]!.text).toContain('signature:');
    expect(code.content[0]!.text).not.toContain('call_tool');
    await setExposure('both');
    const both = await search();
    expect(both.structuredContent.results[0]).toHaveProperty('inputSchema');
    expect(both.structuredContent.results[0]).toHaveProperty('signature');
  });
});

describe('size of tools/list per mode', () => {
  it('measures the serialized result and its estimated tokens', async () => {
    const sizes: Record<string, { bytes: number; tokens: number }> = {};
    for (const exposure of ['classic', 'code', 'both'] as const) {
      await setExposure(exposure);
      const list = await (await connect('modern', '/mcp')).listTools();
      const bytes = Buffer.byteLength(JSON.stringify(list), 'utf8');
      sizes[exposure] = { bytes, tokens: estimateTokens(bytes)! };
    }
    expect(sizes.code!.bytes).toBeGreaterThan(sizes.classic!.bytes);
    expect(sizes.both!.bytes).toBeGreaterThan(sizes.code!.bytes);
    // Kept with the test's temporary home, for the notes.
    writeFileSync(join(t.home.dir, '..', 'tools-list-sizes.json'), JSON.stringify(sizes));
    console.log(`tools/list sizes: ${JSON.stringify(sizes)}`);
  });
});

// Change 033: what MCPier's own tools tell the model, shown and edited by the owner. The snapshots
// below were written from the code before the change: with nothing edited, every client gets the same
// texts as then, in each Code mode, with and without a server that has several accounts (AC-1).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { MODERN_PROTOCOL_VERSION, projectVersion } from '@mcpier/core';
import { CODE_MODE_EXPOSURES, type CodeModeExposure } from '@mcpier/shared';
import { fixtureScripts } from '@mcpier/test-fixtures';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  type TestGateway,
} from '../../../test/helpers/gateway.js';

type Era = 'modern' | 'legacy';
let t: TestGateway;
const open: Client[] = [];

async function start(settings: object = {}, accounts = false): Promise<void> {
  t = await startTestGateway({
    timing: FAST_TIMING,
    config: {
      servers: [
        {
          name: 'alpha',
          transport: 'stdio',
          command: process.execPath,
          args: [fixtureScripts.stdio],
          ...(accounts ? { accounts: [{ name: 'work', env: { WHO: 'work' } }] } : {}),
        },
      ],
      settings,
    } as never,
  });
  await waitForStatus(t.gateway, 'alpha', 'ready');
}
async function stop(): Promise<void> {
  await Promise.all(open.splice(0).map((client) => client.close().catch(() => {})));
  await t.cleanup();
}

async function connect(era: Era): Promise<Client> {
  const client = new Client(
    { name: `texts-${era}`, version: '1.0' },
    { versionNegotiation: { mode: era === 'modern' ? { pin: MODERN_PROTOCOL_VERSION } : 'legacy' } as never },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(`${t.gateway.url}/mcp`)));
  open.push(client);
  return client;
}
const listOf = (client: Client) => client.listTools(undefined, { cacheMode: 'bypass' } as never);
const textsOf = async (client: Client): Promise<Record<string, string | undefined>> =>
  Object.fromEntries((await listOf(client)).tools.map((tool) => [tool.name, tool.description]));

async function api<T>(method: string, path: string, body?: unknown) {
  const response = await fetch(`http://127.0.0.1:${t.port}${path}`, {
    method,
    headers: { authorization: `Bearer ${t.token}`, 'content-type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: (await response.json()) as T };
}
const setMode = (exposure: CodeModeExposure) => api('PATCH', '/api/settings', { codeMode: { exposure } });

describe.each([
  ['one account', false],
  ['two accounts', true],
] as const)('with nothing edited, %s', (_name, accounts) => {
  beforeAll(() => start({}, accounts));
  afterAll(stop);

  it.each(CODE_MODE_EXPOSURES.flatMap((mode) => [[mode, 'modern'] as const, [mode, 'legacy'] as const]))(
    'clients get what they got before: %s, %s (AC-1)',
    async (mode, era) => {
      await setMode(mode);
      const client = await connect(era);
      const view = { instructions: client.getInstructions(), list: await listOf(client) };
      const text = JSON.stringify(view, null, 2).replaceAll(`"${projectVersion()}"`, '"<version>"');
      await expect(`${text}\n`).toMatchFileSnapshot(
        `./__snapshots__/meta-texts-${mode}-${era}${accounts ? '-accounts' : ''}.json`,
      );
    },
  );
});

describe('an open session on the older protocol', () => {
  beforeEach(() => start());
  afterEach(stop);

  it('gets the text of the new Code mode, in the same place of the list (TR-080)', async () => {
    const client = await connect('legacy');
    expect((await textsOf(client)).search_tools).toContain('call_tool');
    await setMode('code');
    expect((await textsOf(client)).search_tools).not.toContain('call_tool');
    await setMode('both');
    const again = await textsOf(client);
    expect(again.search_tools).toContain('call_tool');
    expect(Object.keys(again).slice(0, 2)).toEqual(['list_servers', 'search_tools']);
  });
});

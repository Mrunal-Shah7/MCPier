// Change 033: what MCPier's own tools tell the model, shown and edited by the owner. The snapshots
// below were written from the code before the change: with nothing edited, every client gets the same
// texts as then, in each Code mode, with and without a server that has several accounts (AC-1).
import { readFileSync, writeFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { MODERN_PROTOCOL_VERSION, projectVersion } from '@mcpier/core';
import { CODE_MODE_EXPOSURES, type CodeModeExposure, type MetaTextsResponse } from '@mcpier/shared';
import { fixtureScripts, startCardServer } from '@mcpier/test-fixtures';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  waitUntil,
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

const MODERN = 'modern' as const;
const patchTexts = (metaDescriptions: unknown) => api('PATCH', '/api/settings', { metaDescriptions });
const getTexts = async () => (await api<MetaTextsResponse>('GET', '/api/meta-texts')).body;
const storedTexts = () =>
  (
    JSON.parse(readFileSync(t.home.paths.config, 'utf8')) as {
      settings: { metaDescriptions?: Record<string, string> };
    }
  ).settings.metaDescriptions;

describe('the texts as Settings shows them', () => {
  beforeEach(() => start());
  afterEach(stop);

  it.each(CODE_MODE_EXPOSURES)('are what clients get in %s (AC-2)', async (mode) => {
    await setMode(mode);
    const { texts, anyEdited } = await getTexts();
    const client = await connect(MODERN);
    const { tools } = await listOf(client);
    expect(anyEdited).toBe(false);
    expect(texts[0]).toEqual({
      name: 'instructions',
      text: client.getInstructions(),
      own: client.getInstructions(),
      edited: false,
    });
    expect(texts.slice(1)).toEqual(
      tools.map(({ name, title, description, inputSchema }) => ({
        name,
        title,
        text: description,
        own: description,
        edited: false,
        inputSchema,
      })),
    );
  });
});

describe('edited texts', () => {
  beforeEach(() => start());
  afterEach(stop);

  it('reach new connections on both protocols, and an open session with its next list (AC-3)', async () => {
    const before = await connect('legacy');
    const own = before.getInstructions();
    await patchTexts({ search_tools: 'Find it, señor.', instructions: 'Start with search_tools.' });
    for (const era of [MODERN, 'legacy'] as const) {
      const client = await connect(era);
      expect(client.getInstructions(), era).toBe('Start with search_tools.');
      expect((await textsOf(client)).search_tools, era).toBe('Find it, señor.');
    }
    const open = await textsOf(before);
    expect(open.search_tools).toBe('Find it, señor.');
    expect(Object.keys(open).slice(0, 2)).toEqual(['list_servers', 'search_tools']);
    // The instructions were sent when the session began.
    expect(before.getInstructions()).toBe(own);
    const { texts, anyEdited } = await getTexts();
    expect(anyEdited).toBe(true);
    expect(texts.filter((text) => text.edited).map((text) => text.name)).toEqual([
      'instructions',
      'search_tools',
    ]);
    expect(texts[0]).toMatchObject({ text: 'Start with search_tools.', own });
  });

  it("go back to MCPier's own and leave config.json (AC-4)", async () => {
    const own = await getTexts();
    await patchTexts({ search_tools: 'Mine.', instructions: 'Mine too.' });
    expect(storedTexts()).toEqual({ search_tools: 'Mine.', instructions: 'Mine too.' });
    await patchTexts({ search_tools: null });
    expect(storedTexts()).toEqual({ instructions: 'Mine too.' });
    await patchTexts({ instructions: null });
    expect(storedTexts()).toBeUndefined();
    expect(await getTexts()).toEqual(own);
  });

  it('are refused when empty, blank, too long or not text; 1 and 2,000 characters are saved (AC-5)', async () => {
    for (const [value, reason] of [
      ['', 'must not be empty'],
      ['  \n ', 'must not be empty'],
      ['x'.repeat(2001), 'must be at most 2,000 characters'],
      [12, 'must be text'],
    ] as const) {
      const answer = await patchTexts({ list_servers: value });
      expect(answer.status).toBe(400);
      expect(JSON.stringify(answer.body)).toContain(reason);
    }
    expect((await patchTexts('all of them')).status).toBe(400);
    expect(storedTexts()).toBeUndefined();
    for (const value of ['x', 'y'.repeat(2000)]) {
      expect((await patchTexts({ list_servers: `  ${value}\n` })).status).toBe(200);
      expect(storedTexts()).toEqual({ list_servers: value });
    }
  });

  it('are not sent while Code mode hides their tool, then again (AC-7)', async () => {
    await patchTexts({ execute: 'Runs my script.' });
    const session = await connect('legacy');
    for (const [mode, expected] of [
      ['both', 'Runs my script.'],
      ['classic', undefined],
      ['both', 'Runs my script.'],
    ] as const) {
      await setMode(mode);
      expect((await textsOf(session)).execute, mode).toBe(expected);
      expect((await textsOf(await connect(MODERN))).execute, mode).toBe(expected);
      expect((await getTexts()).anyEdited).toBe(true);
    }
  });

  it('saved at the same moment are both kept; every other setting is still replaced whole (AC-10)', async () => {
    await Promise.all([patchTexts({ search_tools: 'One.' }), patchTexts({ call_tool: 'Two.' })]);
    expect(storedTexts()).toEqual({ search_tools: 'One.', call_tool: 'Two.' });
    await api('PATCH', '/api/settings', { codeMode: { exposure: 'both', maxToolCalls: 40 } });
    const { body } = await api<{ settings: { codeMode: unknown } }>('PATCH', '/api/settings', {
      codeMode: { exposure: 'code' },
    });
    expect(body.settings.codeMode).toEqual({ exposure: 'code' });
    expect(storedTexts()).toEqual({ search_tools: 'One.', call_tool: 'Two.' });
    await patchTexts(null);
    expect(storedTexts()).toBeUndefined();
  });

  it('that are bad in config.json leave the running gateway on the last good config', async () => {
    await patchTexts({ search_tools: 'Good.' });
    const config = JSON.parse(readFileSync(t.home.paths.config, 'utf8')) as {
      settings: { metaDescriptions: Record<string, string> };
    };
    config.settings.metaDescriptions.search_tools = 'x'.repeat(2001);
    writeFileSync(t.home.paths.config, JSON.stringify(config));
    await waitUntil(async () =>
      JSON.stringify((await api('GET', '/api/status')).body).includes(
        'settings.metaDescriptions.search_tools',
      ),
    );
    expect((await textsOf(await connect(MODERN))).search_tools).toBe('Good.');
  });
});

it("a server's card tool called `instructions` is not taken for MCPier's own (AC-2)", async () => {
  const board = await startCardServer({ extraTool: 'instructions' });
  t = await startTestGateway({
    timing: FAST_TIMING,
    config: { servers: [{ name: 'board', transport: 'http', url: board.url }] } as never,
  });
  try {
    await waitForStatus(t.gateway, 'board', 'ready');
    t.gateway.meta.refresh();
    expect((await getTexts()).texts.map(({ name }) => name)).toEqual([
      'instructions',
      'list_servers',
      'search_tools',
      'call_tool',
      'execute',
    ]);
  } finally {
    await stop();
    await board.close();
  }
});

it('a gateway does not start with a bad text, and names the setting', async () => {
  await expect(
    startTestGateway({
      config: { servers: [], settings: { metaDescriptions: { execute: '' } } } as never,
    }),
  ).rejects.toThrow('settings.metaDescriptions.execute');
});

describe('with a server that has two accounts', () => {
  beforeEach(() => start({ metaDescriptions: { call_tool: 'Runs it.' } }, true));
  afterEach(stop);

  it('an edited call_tool still offers and describes the account (AC-6)', async () => {
    const client = await connect(MODERN);
    const tool = (await listOf(client)).tools.find(({ name }) => name === 'call_tool')!;
    expect(tool.description).toBe('Runs it.');
    expect((tool.inputSchema.properties as Record<string, { description?: string }>).account).toMatchObject({
      description: expect.stringContaining('accounts'),
    });
    const shown = (await getTexts()).texts.find(({ name }) => name === 'call_tool')!;
    expect(shown.own).toContain('several accounts');
  });
});

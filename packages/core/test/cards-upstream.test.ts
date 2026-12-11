// TR-040, change 007: the "Cards in the chat" setting also decides what MCPier tells servers.
// With cards off, no server hears that MCPier can show cards (in `initialize`, or per request on
// 2026-07-28 connections), so a server that would answer with a form acts directly. A change
// restarts each ready server on an older connection; 2026-07-28 connections follow it per call.
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { MODERN_PROTOCOL_VERSION } from '@mcpier/core';
import { MCP_APPS_EXTENSION } from '@mcpier/shared';
import { fixtureScripts, startCardServer, type CardFixture } from '@mcpier/test-fixtures';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  waitUntil,
  type TestGateway,
} from '../../../test/helpers/gateway.js';

const RESTART_LINE = 'Cards setting changed; restarting it';

let t: TestGateway;
let board: CardFixture;
let client: Client;

beforeAll(async () => {
  board = await startCardServer({ name: 'board' });
  t = await startTestGateway({
    timing: FAST_TIMING,
    config: {
      servers: [
        { name: 'board', transport: 'http', url: board.url },
        {
          name: 'caps',
          transport: 'stdio',
          command: process.execPath,
          args: [fixtureScripts.stdio],
          env: { MCPIER_FIXTURE_CLIENT_CAPS: '1' },
        },
        {
          name: 'idle',
          transport: 'stdio',
          command: process.execPath,
          args: [fixtureScripts.stdio],
          enabled: false,
        },
      ],
    } as never,
  });
  for (const name of ['board', 'caps']) await waitForStatus(t.gateway, name, 'ready');
  t.gateway.meta.refresh();
  client = new Client(
    { name: 'no-cards', version: '1.0.0' },
    { versionNegotiation: { mode: { pin: MODERN_PROTOCOL_VERSION } } as never },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(`${t.gateway.url}/mcp`)));
});

afterAll(async () => {
  await client?.close().catch(() => {});
  await t?.cleanup();
  await board?.close();
});

const textOf = (result: unknown) =>
  ((result as { content: { type: string; text?: string }[] }).content ?? [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n');

/** A tool's text answer, called through `call_tool` as a model would. */
async function call(name: string): Promise<unknown> {
  const result = await client.callTool({ name: 'call_tool', arguments: { name, arguments: {} } });
  return JSON.parse(textOf(result));
}

const showsCards = (caps: unknown) =>
  (caps as { extensions?: Record<string, unknown> } | null)?.extensions?.[MCP_APPS_EXTENSION] !== undefined;

async function setCards(enabled: boolean): Promise<void> {
  await t.gateway.config.update((draft) => {
    if (enabled) delete draft.settings.apps;
    else draft.settings.apps = { enabled: false };
  });
}

async function restartLines(): Promise<string[]> {
  const text = await readFile(t.home.paths.gatewayLog, 'utf8').catch(() => '');
  return text.split('\n').filter((line) => line.includes(RESTART_LINE));
}

describe('the cards setting and servers (TR-040)', () => {
  it('cards on (the default): servers hear that MCPier shows cards', async () => {
    expect(t.gateway.manager.summary('caps').protocolVersion).not.toBe(MODERN_PROTOCOL_VERSION);
    expect(showsCards(await call('caps__client_caps'))).toBe(true);
    expect(showsCards(await call('board__client_caps'))).toBe(true);
    expect(await call('board__draft_form')).toEqual({ status: 'awaiting_user_submission' });
  });

  it('cards off: no claim per request, an older connection restarts once, and forms give way', async () => {
    const before = t.gateway.manager.pid('caps');
    await setCards(false);
    await waitUntil(() => {
      const pid = t.gateway.manager.pid('caps');
      return pid !== undefined && pid !== before && t.gateway.manager.status('caps').state === 'ready';
    });
    // AC-1: the restarted older connection said nothing about cards in initialize.
    expect(showsCards(await call('caps__client_caps'))).toBe(false);
    // AC-2: the 2026-07-28 connection follows the setting on the next call, without a restart.
    expect(showsCards(await call('board__client_caps'))).toBe(false);
    // AC-5: a tool that answers with a form for card clients acts instead.
    expect(await call('board__draft_form')).toEqual({ status: 'done' });
    // AC-4: one restart, of the older connection only; the stopped server stays stopped.
    await waitUntil(async () => (await restartLines()).length >= 1);
    const lines = await restartLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('"caps"');
    expect(t.gateway.manager.status('idle').state).toBe('stopped');
  });

  it('cards back on: the claim returns', async () => {
    const before = t.gateway.manager.pid('caps');
    await setCards(true);
    await waitUntil(() => {
      const pid = t.gateway.manager.pid('caps');
      return pid !== undefined && pid !== before && t.gateway.manager.status('caps').state === 'ready';
    });
    expect(showsCards(await call('caps__client_caps'))).toBe(true);
    expect(showsCards(await call('board__client_caps'))).toBe(true);
    expect(await call('board__draft_form')).toEqual({ status: 'awaiting_user_submission' });
    await waitUntil(async () => (await restartLines()).length >= 2);
    expect(await restartLines()).toHaveLength(2);
  });
});

// Change 009: images in results kept apart from the text body (2 MB per call), served by
// GET /api/calls/:id/images/:index and listed in a call's detail; scripts gather their inner calls'.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  CALL_IMAGE_LIMIT_BYTES,
  CALL_LOG_PATHS,
  CODE_API_PATHS,
  defaultConfig,
  type CallDetail,
  type CallListResponse,
  type RunScriptResponse,
  type Settings,
  type TesterCallResponse,
} from '@mcpier/shared';
import { fixtureScripts, makePng, pngOfSize } from '@mcpier/test-fixtures';
import {
  CallLog,
  createGatewayLogger,
  openDatabase,
  type CallEvent,
  type Db,
  type GatewayLogger,
} from '../src/index.js';
import { splitImages } from '../src/store/call-images.js';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  type TestGateway,
} from '../../../test/helpers/gateway.js';
import { createTempHome, type TempHome } from '../../../test/helpers/temp-home.js';

const b64 = (bytes: Buffer) => bytes.toString('base64');
const png = (size: number) => ({ type: 'image', mimeType: 'image/png', data: b64(pngOfSize(size)) });
const MB = 1024 * 1024;

describe('splitImages', () => {
  it('leaves results without images, and values that are not results, unchanged', () => {
    const text = { content: [{ type: 'text', text: 'hi' }] };
    expect(splitImages(text).result).toBe(text);
    expect(splitImages(null)).toEqual({ result: null, images: [] });
    expect(splitImages('x')).toEqual({ result: 'x', images: [] });
    expect(splitImages({ content: 'no' }).images).toEqual([]);
  });

  it('puts a note in place of the data, without changing its input', () => {
    const block = png(300 * 1024);
    const input = { content: [{ type: 'text', text: 'a' }, block], isError: false };
    const { result, images } = splitImages(input);
    expect(input.content[1]).toBe(block);
    expect((result as typeof input).content[1]).toEqual({
      type: 'image',
      mimeType: 'image/png',
      data: '[image kept apart by MCPier: 300.0 KB]',
    });
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({ index: 0, mimeType: 'image/png', bytes: 300 * 1024 });
    expect(images[0]!.data!.equals(pngOfSize(300 * 1024))).toBe(true);
  });

  it('keeps images in order until 2 MB; none after the first that does not fit (AC-2)', () => {
    const { result, images } = splitImages({
      content: [png(1.5 * MB), png(1 * MB), png(10 * 1024)],
    });
    expect(images.map((image) => image.notStored ?? 'stored')).toEqual([
      'stored',
      'over_limit',
      'over_limit',
    ]);
    expect(images[1]!.data).toBeUndefined();
    const blocks = (result as { content: { data: string }[] }).content;
    expect(blocks[1]!.data).toBe('[image not stored by MCPier: 1.0 MB, over the 2 MB per call limit]');
    expect(blocks[2]!.data).toBe('[image not stored by MCPier: 10.0 KB, over the 2 MB per call limit]');
  });

  it('exactly 2 MB fits', () => {
    const { images } = splitImages({ content: [png(CALL_IMAGE_LIMIT_BYTES)] });
    expect(images[0]!.notStored).toBeUndefined();
  });

  it('notes SVG and data that is not base64, which take no room (AC-3)', () => {
    const svg = { type: 'image', mimeType: 'image/svg+xml', data: b64(Buffer.from('<svg/>')) };
    const bad = { type: 'image', mimeType: 'image/png', data: 'not base64!' };
    const { result, images } = splitImages({ content: [svg, bad, { type: 'image', data: '' }, png(2 * MB)] });
    expect(images.map((image) => image.notStored ?? 'stored')).toEqual([
      'type',
      'invalid',
      'invalid',
      'stored',
    ]);
    expect(images[1]!.bytes).toBe(0);
    const blocks = (result as { content: { data: string }[] }).content;
    expect(blocks[0]!.data).toBe('[image not stored by MCPier: image/svg+xml is not shown]');
    expect(blocks[1]!.data).toBe('[image not stored by MCPier: the data is not valid base64]');
  });

  it('a block without a mimeType is taken as image/png', () => {
    const { images } = splitImages({ content: [{ type: 'image', data: b64(makePng(4, 4)) }] });
    expect(images[0]!.mimeType).toBe('image/png');
  });
});

// ---- The store

let home: TempHome;
let log: GatewayLogger;
let settings: Settings;
let clock: number;
const open: Db[] = [];
const T0 = Date.parse('2026-12-15T10:00:00.000Z');

function newLog() {
  const opened = openDatabase(join(home.dir, 'mcpier.db'), log.logger);
  open.push(opened.db!);
  return new CallLog(opened.db!, {
    settings: () => settings,
    logger: log.logger,
    now: () => clock,
    flushIntervalMs: 10_000,
  });
}

function call(content: unknown[], extra: Partial<CallEvent> = {}): CallEvent {
  return {
    at: new Date(clock).toISOString(),
    client: { name: 'agent', version: '1.0' },
    era: 'modern',
    tool: 'shots__image',
    server: 'shots',
    durationMs: 5,
    outcome: 'ok',
    arguments: {},
    result: { content },
    resultBytes: 1,
    ...extra,
  };
}

const imageCount = (db: Db) => (db.prepare('SELECT COUNT(*) AS n FROM call_images').get() as { n: number }).n;

describe('the call log', () => {
  beforeEach(() => {
    home = createTempHome();
    mkdirSync(home.dir, { recursive: true });
    log = createGatewayLogger({ file: join(home.dir, '..', 'images.log') });
    settings = defaultConfig().settings;
    clock = T0;
  });
  afterEach(async () => {
    for (const db of open.splice(0)) if (db.open) db.close();
    log.close();
    await home.cleanup();
  });

  it('stores an image apart; the text body holds the note and is not cut', () => {
    const calls = newLog();
    calls.toolCalled(call([png(300 * 1024), { type: 'text', text: 'shot' }]));
    const id = calls.listCalls().calls[0]!.id;
    const detail = calls.getCall(id)!;
    expect(detail.images).toEqual([
      { callId: id, index: 0, mimeType: 'image/png', bytes: 300 * 1024, stored: true },
    ]);
    expect(detail.result!.truncated).toBe(false);
    expect(detail.result!.text).toContain('[image kept apart by MCPier: 300.0 KB]');
    expect(calls.getImage(id, 0)!.data.equals(pngOfSize(300 * 1024))).toBe(true);
    expect(calls.getImage(id, 1)).toBeUndefined();
  });

  it('lists images that were not kept, with the reason, and serves none of them', () => {
    const calls = newLog();
    calls.toolCalled(
      call([png(2.5 * MB), { type: 'image', mimeType: 'image/svg+xml', data: b64(Buffer.from('<svg/>')) }]),
    );
    const id = calls.listCalls().calls[0]!.id;
    expect(calls.getCall(id)!.images!.map((image) => [image.stored, image.notStored])).toEqual([
      [false, 'over_limit'],
      [false, 'type'],
    ]);
    expect(calls.getImage(id, 0)).toBeUndefined();
    expect(calls.getImage(id, 1)).toBeUndefined();
  });

  it('nothing is kept with Store call bodies off (AC-4)', () => {
    settings = { ...settings, storeCallBodies: false };
    const calls = newLog();
    calls.toolCalled(call([png(10 * 1024)]));
    const id = calls.listCalls().calls[0]!.id;
    expect(calls.getCall(id)!.images).toBeUndefined();
    expect(imageCount(calls.db)).toBe(0);
  });

  it('a call without images has no images field', () => {
    const calls = newLog();
    calls.toolCalled(call([{ type: 'text', text: 'plain' }]));
    expect(calls.getCall(calls.listCalls().calls[0]!.id)!.images).toBeUndefined();
  });

  it('retention and Clear log delete the images (AC-5)', async () => {
    const calls = newLog();
    calls.toolCalled(call([png(10 * 1024)]));
    clock = T0 + 40 * 86_400_000;
    calls.toolCalled(call([png(10 * 1024)]));
    calls.flush();
    expect(imageCount(calls.db)).toBe(2);
    await calls.purge();
    expect(imageCount(calls.db)).toBe(1);
    calls.clear();
    expect(imageCount(calls.db)).toBe(0);
  });

  it('a script gathers its inner calls’ images, in call order', () => {
    const calls = newLog();
    const script = calls.reserveCallId();
    calls.toolCalled(call([png(20 * 1024)], { parentId: script, tool: 'shots__a' }));
    calls.toolCalled(call([png(30 * 1024), png(40 * 1024)], { parentId: script, tool: 'shots__b' }));
    calls.toolCalled(
      call([{ type: 'text', text: '{}' }], { id: script, script: true, tool: 'execute', server: undefined }),
    );
    const images = calls.getCall(script)!.images!;
    expect(images.map((image) => [image.index, image.bytes])).toEqual([
      [0, 20 * 1024],
      [0, 30 * 1024],
      [1, 40 * 1024],
    ]);
    expect(new Set(images.map((image) => image.callId)).size).toBe(2);
    expect(images.every((image) => image.callId !== script)).toBe(true);
  });

  it('images that cannot be written leave the call recorded, with a warning', () => {
    const calls = newLog();
    calls.db.exec(
      "CREATE TRIGGER fail_images BEFORE INSERT ON call_images BEGIN SELECT RAISE(ABORT, 'disk full'); END;",
    );
    calls.toolCalled(call([png(1024)]));
    const listed = calls.listCalls().calls;
    expect(listed).toHaveLength(1);
    const detail = calls.getCall(listed[0]!.id)!;
    expect(detail.result!.text).toContain('kept apart');
    expect(detail.images).toBeUndefined();
    expect(imageCount(calls.db)).toBe(0);
  });

  it('five 400 KB images flush in a reasonable time', () => {
    const calls = newLog();
    const content = Array.from({ length: 5 }, () => png(400 * 1024));
    calls.toolCalled(call(content));
    const started = performance.now();
    calls.flush();
    const ms = performance.now() - started;
    console.log(`flush of five 400 KB images: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(2000);
    expect(imageCount(calls.db)).toBe(5);
  });
});

// ---- Through a gateway: the route, the Tester and a script

describe('through a gateway', () => {
  let t: TestGateway;

  async function api<T>(path: string, init: RequestInit = {}, auth = true) {
    const response = await fetch(`${t.gateway.url}${path}`, {
      ...init,
      headers: {
        ...(auth ? { authorization: `Bearer ${t.token}` } : {}),
        ...(init.body ? { 'content-type': 'application/json' } : {}),
      },
    });
    return response as Response & { json(): Promise<T> };
  }
  const latest = async () =>
    ((await (await api<CallListResponse>(`${CALL_LOG_PATHS.calls}?kind=all`)).json()) as CallListResponse)
      .calls[0]!;

  beforeAll(async () => {
    t = await startTestGateway({
      timing: FAST_TIMING,
      config: {
        servers: [
          {
            name: 'shots',
            transport: 'stdio',
            command: process.execPath,
            args: [fixtureScripts.stdio],
            env: { MCPIER_FIXTURE_IMAGES: '1' },
          },
        ],
      } as never,
    });
    await waitForStatus(t.gateway, 'shots', 'ready');
    t.gateway.meta.refresh();
  });
  afterAll(async () => {
    await t?.cleanup();
  });

  for (const mode of ['model', 'raw'] as const) {
    it(`the Tester in ${mode} mode gets the image whole; the route serves it (AC-1, AC-7)`, async () => {
      const answer = (await (
        await api<TesterCallResponse>(CALL_LOG_PATHS.test('shots__image'), {
          method: 'POST',
          body: JSON.stringify({ mode, arguments: { kb: 300 } }),
        })
      ).json()) as TesterCallResponse;
      const block = (answer.result as { content: { type: string; data?: string }[] }).content[0]!;
      expect(block.type).toBe('image');
      expect(Buffer.from(block.data!, 'base64').equals(pngOfSize(300 * 1024))).toBe(true);

      const summary = await latest();
      expect(summary.tool).toBe('shots__image');
      expect(summary.resultBytes).toBeGreaterThan(300 * 1024);
      const detail = (await (await api<CallDetail>(CALL_LOG_PATHS.call(summary.id))).json()) as CallDetail;
      expect(detail.images).toEqual([
        { callId: summary.id, index: 0, mimeType: 'image/png', bytes: 300 * 1024, stored: true },
      ]);
      expect(detail.result!.truncated).toBe(false);

      const image = await api(CALL_LOG_PATHS.callImage(summary.id, 0));
      expect(image.status).toBe(200);
      expect(image.headers.get('content-type')).toBe('image/png');
      expect(image.headers.get('x-content-type-options')).toBe('nosniff');
      expect(image.headers.get('cache-control')).toBe('private, max-age=3600');
      expect(Buffer.from(await image.arrayBuffer()).equals(pngOfSize(300 * 1024))).toBe(true);
    });
  }

  it('an SVG is noted, not served (AC-3)', async () => {
    await api(CALL_LOG_PATHS.test('shots__image'), {
      method: 'POST',
      body: JSON.stringify({ mode: 'raw', arguments: { kind: 'svg' } }),
    });
    const summary = await latest();
    const detail = (await (await api<CallDetail>(CALL_LOG_PATHS.call(summary.id))).json()) as CallDetail;
    expect(detail.images![0]).toMatchObject({ mimeType: 'image/svg+xml', stored: false, notStored: 'type' });
    const missing = await api(CALL_LOG_PATHS.callImage(summary.id, 0));
    expect(missing.status).toBe(404);
  });

  it('the image route answers 401 without the token or a session, 404 for no call (AC-6)', async () => {
    const summary = await latest();
    expect((await api(CALL_LOG_PATHS.callImage(summary.id, 0), {}, false)).status).toBe(401);
    const none = await api(CALL_LOG_PATHS.callImage(999_999, 0));
    expect(none.status).toBe(404);
    expect(await none.text()).toContain('No stored image 0 for call 999999.');
  });

  it('a script that calls the image tool twice shows both images in its detail (AC-11)', async () => {
    const run = (await (
      await api<RunScriptResponse>(CODE_API_PATHS.run, {
        method: 'POST',
        body: JSON.stringify({
          code: 'await tools.shots__image({ kb: 20 }); await tools.shots__image({ kb: 30 }); return "done";',
        }),
      })
    ).json()) as RunScriptResponse;
    expect(run.outcome).toBe('ok');
    const script = (await (await api<CallDetail>(CALL_LOG_PATHS.call(run.callId!))).json()) as CallDetail;
    const inner = script.calls!.map((c) => c.id);
    expect(script.images!.map((image) => [image.callId, image.bytes])).toEqual([
      [inner[0], 20 * 1024],
      [inner[1], 30 * 1024],
    ]);
    const first = (await (await api<CallDetail>(CALL_LOG_PATHS.call(inner[0]!))).json()) as CallDetail;
    expect(first.images).toHaveLength(1);
    expect((await api(CALL_LOG_PATHS.callImage(inner[1]!, 0))).status).toBe(200);
  });
});

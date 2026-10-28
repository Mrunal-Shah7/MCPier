// Sprint 9, Phase 3: the code-mode sandbox (QuickJS in worker threads) and script preparation.
// Both code forms and TypeScript, return values, console capture with its caps, syntax and runtime
// errors with positions in the model's code, the time and memory limits, cancellation, what the
// sandbox does not have, no state between scripts, and the cap on scripts running at once.
import { afterAll, describe, expect, it } from 'vitest';
import {
  CodeSandbox,
  positionInStack,
  prepareScript,
  SCRIPT_FILENAME,
  shapeResult,
  type HostHandler,
  type SandboxResult,
} from '../src/index.js';

const sandboxes: CodeSandbox[] = [];
afterAll(async () => {
  for (const sandbox of sandboxes) await sandbox.close();
});

const echoHost: HostHandler = async (op, payload) => ({ ok: true, value: { op, payload } });

function sandbox(options: ConstructorParameters<typeof CodeSandbox>[0] = {}): CodeSandbox {
  const instance = new CodeSandbox(options);
  sandboxes.push(instance);
  return instance;
}

const shared = sandbox({ timeoutMs: 2_000 });

async function run(code: string, host: HostHandler = echoHost, box = shared, signal?: AbortSignal) {
  const prepared = prepareScript(code);
  if (!prepared.ok) throw new Error(`not prepared: ${prepared.error.message}`);
  const result: SandboxResult = await box.run({
    source: prepared.script.source,
    filename: SCRIPT_FILENAME,
    toolNames: ['alpha__echo', 'my-server__list'],
    host,
    ...(signal ? { signal } : {}),
  });
  return { ...result, toModel: prepared.script.toModel };
}

describe('script forms and values', () => {
  it('the body of an async function, with await and return', async () => {
    expect((await run('const a = await Promise.resolve(20);\nreturn a + 22;')).outcome).toEqual({
      kind: 'ok',
      hasValue: true,
      value: 42,
    });
  });

  it('one async arrow function expression, which is called', async () => {
    expect((await run('async () => {\n  return "arrow";\n}')).outcome).toMatchObject({ value: 'arrow' });
    expect((await run('// a comment first\nasync () => 7')).outcome).toMatchObject({ value: 7 });
    // An arrow followed by more code is a body (whose last line returns).
    expect((await run('const f = async () => 1;\nreturn await f();')).outcome).toMatchObject({ value: 1 });
  });

  it('TypeScript is accepted; types are stripped and positions kept', async () => {
    const result = await run(
      'interface Row { n: number }\nconst rows: Row[] = [{ n: 1 }, { n: 2 }];\ntype T = string;\nreturn rows.map((r): number => r.n * 2) as number[];',
    );
    expect(result.outcome).toMatchObject({ value: [2, 4] });
    const failing = await run('const x: number = 1;\ntype Y = number;\n  null.boom;');
    const at = failing.outcome.kind === 'error' ? positionInStack(failing.outcome.stack) : undefined;
    expect(failing.toModel(at!)).toEqual({ line: 3, column: 7 });
  });

  it('a return value of each JSON type, and undefined', async () => {
    for (const [code, value] of [
      ['return "text";', 'text'],
      ['return 3.5;', 3.5],
      ['return true;', true],
      ['return null;', null],
      ['return [1, "a", { b: [null] }];', [1, 'a', { b: [null] }]],
      ['return { a: { b: { c: 1 } } };', { a: { b: { c: 1 } } }],
    ] as const) {
      expect((await run(code)).outcome, code).toEqual({ kind: 'ok', hasValue: true, value });
    }
    expect((await run('const nothing = 1;')).outcome).toEqual({ kind: 'ok', hasValue: false });
    expect((await run('return undefined;')).outcome).toEqual({ kind: 'ok', hasValue: false });
  });

  it('the tools object, mcp and ToolError reach the host', async () => {
    const result = await run(
      'const a = await tools.alpha__echo({ text: "hi" });\nconst b = await tools["my-server__list"]();\nconst c = await mcp.call("x__y", { k: 1 });\nconst d = await mcp.search("find", { limit: 2 });\nconst e = await mcp.listServers();\nreturn [a, b, c, d, e, Object.keys(tools)];',
    );
    expect(result.outcome).toMatchObject({
      value: [
        { op: 'call', payload: { name: 'alpha__echo', arguments: { text: 'hi' } } },
        { op: 'call', payload: { name: 'my-server__list', arguments: {} } },
        { op: 'call', payload: { name: 'x__y', arguments: { k: 1 } } },
        { op: 'search', payload: { query: 'find', limit: 2 } },
        { op: 'listServers', payload: {} },
        ['alpha__echo', 'my-server__list'],
      ],
    });
    const refused = await run(
      'try { await tools.alpha__echo({}); } catch (error) { return [error instanceof ToolError, error.name, error.code, error.message]; }',
      async () => ({
        ok: false,
        error: { name: 'alpha__echo', code: 'not_found', message: 'No such tool.' },
      }),
    );
    expect(refused.outcome).toMatchObject({ value: [true, 'alpha__echo', 'not_found', 'No such tool.'] });
  });
});

describe('console', () => {
  it('captures log, info, warn and error lines', async () => {
    const result = await run(
      'console.log("a", 1, { b: 2 });\nconsole.info("i");\nconsole.warn("w");\nconsole.error(new Error("e"));',
    );
    expect(result.logs).toEqual(['[log] a 1 {"b":2}', '[info] i', '[warn] w', '[error] Error: e']);
  });

  it('keeps at most 200 lines, each at most 2,000 characters', async () => {
    const result = await run('for (let i = 0; i < 250; i++) console.log(i);\nconsole.log("x".repeat(5000));');
    expect(result.logs).toHaveLength(200);
    expect(result.logs[199]).toBe('[log] 199');
    const long = await run('console.log("x".repeat(5000));');
    expect(long.logs[0]).toBe(`[log] ${'x'.repeat(2000)}…`);
  });
});

describe('errors', () => {
  it('a syntax error is reported with its position in the model code, never the code', () => {
    const prepared = prepareScript('const ok = 1;\nconst secret_marker = ;');
    expect(prepared.ok).toBe(false);
    if (prepared.ok) return;
    expect(prepared.error).toEqual({ message: 'Expression expected', line: 2, column: 23 });
    expect(JSON.stringify(prepared.error)).not.toContain('secret_marker');
    // In the arrow form too (TypeScript the stripper rejects).
    const arrow = prepareScript('async () => {\n  enum E { A }\n}');
    expect(arrow.ok).toBe(false);
  });

  it('a thrown error carries its line and column in the model code', async () => {
    const result = await run('const a = 1;\nconst b = 2;\nthrow new RangeError("too big");');
    expect(result.outcome).toMatchObject({ kind: 'error', name: 'RangeError', message: 'too big' });
    const at = result.outcome.kind === 'error' ? positionInStack(result.outcome.stack) : undefined;
    expect(result.toModel(at!)).toMatchObject({ line: 3 });
    const arrow = await run('async () => { return null.x; }');
    const arrowAt = arrow.outcome.kind === 'error' ? positionInStack(arrow.outcome.stack) : undefined;
    // Column 26 is the "." of "null.x": QuickJS points at the property access.
    expect(arrow.toModel(arrowAt!)).toEqual({ line: 1, column: 26 });
  });
});

describe('limits', () => {
  it('a busy loop is stopped at the time limit', async () => {
    const quick = sandbox({ timeoutMs: 500 });
    const started = Date.now();
    expect((await run('while (true) {}', echoHost, quick)).outcome).toEqual({ kind: 'timeout' });
    expect(Date.now() - started).toBeLessThan(2_000);
    // The worker is fine afterwards.
    expect((await run('return 1;', echoHost, quick)).outcome).toMatchObject({ value: 1 });
  });

  it('a script waiting for a slow host call is stopped at the time limit, and the call is aborted', async () => {
    const quick = sandbox({ timeoutMs: 400 });
    let aborted = false;
    const slow: HostHandler = (_op, _payload, signal) =>
      new Promise((resolve) => {
        signal.addEventListener('abort', () => {
          aborted = true;
          resolve({ ok: false, error: { name: 'x', code: 'timeout', message: 'aborted' } });
        });
      });
    expect((await run('await tools.alpha__echo({});', slow, quick)).outcome).toEqual({ kind: 'timeout' });
    expect(aborted).toBe(true);
  });

  it('allocating past 64 MB stops the script', async () => {
    const big = sandbox({ timeoutMs: 20_000 });
    const result = await run('const a = [];\nfor (;;) a.push(new Array(100000).fill(1.5));', echoHost, big);
    expect(result.outcome).toEqual({ kind: 'memory' });
    expect((await run('return "after";', echoHost, big)).outcome).toMatchObject({ value: 'after' });
  }, 30_000);

  it('the client cancelling stops the script and its calls', async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 200);
    let aborted = false;
    const waiting: HostHandler = (_op, _payload, signal) =>
      new Promise((resolve) =>
        signal.addEventListener('abort', () => ((aborted = true), resolve({ ok: true, value: null }))),
      );
    expect(
      (await run('await tools.alpha__echo({}); while (true) {}', waiting, shared, controller.signal)).outcome,
    ).toEqual({
      kind: 'cancelled',
    });
    expect(aborted).toBe(true);
    // A busy loop is interrupted too.
    const busy = new AbortController();
    setTimeout(() => busy.abort(), 200);
    expect((await run('while (true) {}', echoHost, shared, busy.signal)).outcome).toEqual({
      kind: 'cancelled',
    });
  });

  it('a fifth script waits for a slot, then gets busy', async () => {
    const small = sandbox({ maxConcurrent: 2, queueWaitMs: 300, timeoutMs: 3_000 });
    const hold: HostHandler = () =>
      new Promise((resolve) => setTimeout(() => resolve({ ok: true, value: 1 }), 1_000));
    const running = [
      run('return await tools.alpha__echo({});', hold, small),
      run('return await tools.alpha__echo({});', hold, small),
    ];
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(small.running).toBe(2);
    const started = Date.now();
    expect((await run('return 1;', echoHost, small)).outcome).toEqual({ kind: 'busy' });
    expect(Date.now() - started).toBeGreaterThanOrEqual(250);
    // One that waits less than the slot takes to free gets in.
    await Promise.all(running);
    expect((await run('return 1;', echoHost, small)).outcome).toMatchObject({ value: 1 });
  });
});

describe('what the sandbox does not have', () => {
  it('no fetch, require, process, timers, file or module access', async () => {
    const result = await run(
      'return [typeof fetch, typeof require, typeof process, typeof setTimeout, typeof setInterval, typeof XMLHttpRequest, typeof WebAssembly, typeof __host, typeof __log, typeof std, typeof os];',
    );
    expect(result.outcome).toMatchObject({
      value: [
        'undefined',
        'undefined',
        'undefined',
        'undefined',
        'undefined',
        'undefined',
        'undefined',
        'undefined',
        'undefined',
        'undefined',
        'undefined',
      ],
    });
    const imported = await run('return await import("node:fs");');
    expect(imported.outcome.kind).toBe('error');
    expect((await run('return import.meta.url;')).outcome.kind).toBe('error');
  });

  it('no state from one script is visible to the next', async () => {
    await run('globalThis.leftover = "from before"; Object.prototype.polluted = 1; return 1;');
    expect((await run('return [typeof globalThis.leftover, typeof ({}).polluted];')).outcome).toMatchObject({
      value: ['undefined', 'undefined'],
    });
  });
});

describe('result shaping', () => {
  it('structured content, JSON text, plain text, and notes for other blocks', () => {
    expect(shapeResult({ content: [{ type: 'text', text: '7' }], structuredContent: { sum: 7 } })).toEqual({
      sum: 7,
    });
    expect(shapeResult({ content: [{ type: 'text', text: '{"a":[1,2]}' }] })).toEqual({ a: [1, 2] });
    expect(shapeResult({ content: [{ type: 'text', text: 'plain words' }] })).toBe('plain words');
    expect(
      shapeResult({
        content: [
          { type: 'text', text: 'here:' },
          { type: 'image', data: 'A'.repeat(2048), mimeType: 'image/png' },
        ],
      } as never),
    ).toMatch(/^here:\n\[MCPier: a image \(image\/png\) block of 2\.\d KB, not passed into scripts\]$/);
  });
});

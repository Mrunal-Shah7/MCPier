// Sprint 9, Phase 4: the code-mode routes. Running a script (as the Tester's Script mode and
// `mcpier exec` do), calls carrying their parent and the Direct/Scripts filter, a script's detail
// with its calls, the usage figures on a known set of calls, signatures in tool details, and the
// two settings validated.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  CallDetail,
  CallListResponse,
  RunScriptResponse,
  ServerDetailResponse,
  ToolListResponse,
  UsageResponse,
} from '@mcpier/shared';
import { fixtureScripts } from '@mcpier/test-fixtures';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  type TestGateway,
} from '../../../test/helpers/gateway.js';

let t: TestGateway;

beforeAll(async () => {
  t = await startTestGateway({
    timing: FAST_TIMING,
    config: {
      servers: [
        { name: 'alpha', transport: 'stdio', command: process.execPath, args: [fixtureScripts.stdio] },
        { name: 'beta', transport: 'stdio', command: process.execPath, args: [fixtureScripts.stdio] },
      ],
      profiles: [{ name: 'work', servers: ['alpha'] }],
    } as never,
  });
  await waitForStatus(t.gateway, 'alpha', 'ready');
  await waitForStatus(t.gateway, 'beta', 'ready');
  t.gateway.meta.refresh();
});
afterAll(async () => t.cleanup());

async function api<T>(
  method: string,
  path: string,
  body?: unknown,
  client = 'dashboard',
): Promise<{ status: number; body: T }> {
  const response = await fetch(`${t.gateway.url}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${t.token}`,
      'x-mcpier-client': client,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: (await response.json()) as T };
}

describe('POST /api/code/run', () => {
  it('runs a script with the admin era and the client named by the request, and answers the recorded id', async () => {
    const { status, body } = await api<RunScriptResponse>('POST', '/api/code/run', {
      code: 'console.log("hi");\nconst a = await tools.alpha__echo({ text: "x".repeat(400) });\nreturn a.length;',
    });
    expect(status).toBe(200);
    expect(body).toMatchObject({
      outcome: 'ok',
      isError: false,
      structured: { result: 400, logs: ['[log] hi'] },
    });
    expect(body.text).toContain('Result:\n400');
    expect(body.structured.toolCalls).toEqual([
      expect.objectContaining({ name: 'alpha__echo', outcome: 'ok', callId: expect.any(Number) }),
    ]);
    expect(body.keptOutTokens).toBeGreaterThan(0);
    const detail = (await api<CallDetail>('GET', `/api/calls/${body.callId}`)).body;
    expect(detail).toMatchObject({
      tool: 'execute',
      era: 'admin',
      client: { name: 'dashboard' },
      script: true,
    });
    expect(detail.calls![0]).toMatchObject({
      id: body.structured.toolCalls[0]!.callId,
      parentId: body.callId,
    });
  });

  it('on a profile, only its tools; an unknown profile is 404; a bad body is 400; a failing script says where', async () => {
    const work = await api<RunScriptResponse>(
      'POST',
      '/api/code/run',
      { code: 'return Object.keys(tools).some((n) => n.startsWith("beta__"));', profile: 'work' },
      'mcpier-cli',
    );
    expect(work.body.structured.result).toBe(false);
    expect((await api('POST', '/api/code/run', { code: 'return 1', profile: 'nope' })).status).toBe(404);
    expect((await api('POST', '/api/code/run', { code: '' })).status).toBe(400);
    expect((await api('POST', '/api/code/run', { code: 'x'.repeat(100 * 1024 + 1) })).status).toBe(400);
    const failing = await api<RunScriptResponse>('POST', '/api/code/run', { code: 'const a = 1;\nnull.x;' });
    expect(failing.body).toMatchObject({
      isError: true,
      outcome: 'tool_error',
      structured: { error: { line: 2 } },
    });
  });
});

describe('calls with scripts', () => {
  it("the list nests a script's calls; kind=direct and kind=script filter", async () => {
    await api('POST', '/api/code/run', { code: 'await tools.beta__echo({ text: "nested" }); return 1;' });
    await api('POST', '/api/tools/beta__echo/call', { arguments: { text: 'direct' } });
    const all = (await api<CallListResponse>('GET', '/api/calls?limit=200')).body.calls;
    expect(all.some((call) => call.parentId !== undefined)).toBe(false);
    expect(all.some((call) => call.script)).toBe(true);
    const direct = (await api<CallListResponse>('GET', '/api/calls?kind=direct&limit=200')).body.calls;
    expect(direct.every((call) => !call.script && call.parentId === undefined)).toBe(true);
    expect(direct[0]!.tool).toBe('beta__echo');
    const scripts = (await api<CallListResponse>('GET', '/api/calls?kind=script&limit=200')).body.calls;
    expect(scripts.every((call) => call.script && call.tool === 'execute')).toBe(true);
    expect(scripts[0]).toMatchObject({ innerCalls: 1 });
    expect((await api('GET', '/api/calls?kind=other')).status).toBe(400);
    // A server's calls include those inside scripts, marked with their parent.
    const beta = (await api<CallListResponse>('GET', '/api/calls?server=beta&limit=5')).body.calls;
    expect(beta.map((call) => call.parentId !== undefined)).toEqual(expect.arrayContaining([true, false]));
  });
});

describe('usage with scripts, on a known set of calls', () => {
  it('tokens returned, calls, scripts, tokens kept out (total, by server, by tool), heaviest tools in scripts', async () => {
    const log = t.gateway.callLog!;
    log.clear();
    const at = new Date().toISOString();
    const base = {
      at,
      client: { name: 'model' },
      era: 'modern' as const,
      durationMs: 10,
      outcome: 'ok' as const,
    };
    // A direct call of 400 bytes (100 tokens).
    log.toolCalled({ ...base, tool: 'alpha__echo', server: 'alpha', resultBytes: 400 });
    // A script returning 200 bytes (50 tokens), whose two calls returned 800 bytes each (200 tokens each).
    const script = log.reserveCallId();
    log.toolCalled({ ...base, tool: 'alpha__echo', server: 'alpha', resultBytes: 800, parentId: script });
    log.toolCalled({ ...base, tool: 'beta__add', server: 'beta', resultBytes: 800, parentId: script });
    log.toolCalled({ ...base, id: script, script: true, tool: 'execute', resultBytes: 200 });
    log.flush();
    const usage = (await api<UsageResponse>('GET', '/api/usage?range=24h')).body;
    expect(usage.totals).toMatchObject({
      calls: 3, // the direct call and the two inside the script
      scripts: 1,
      tokens: 150, // what reached the model: the direct call (100) and the script's result (50)
      keptOutTokens: 350, // 200 + 200 - 50
    });
    const byServer = Object.fromEntries(usage.byServer.map((row) => [row.server, row]));
    expect(byServer.alpha).toMatchObject({ calls: 2, tokens: 100, keptOutTokens: 175 });
    expect(byServer.beta).toMatchObject({ calls: 1, tokens: 0, keptOutTokens: 175 });
    expect(usage.byServer.some((row) => row.server === '(unknown)')).toBe(false);
    const tools = Object.fromEntries(usage.heaviestTools.map((row) => [row.tool, row]));
    expect(tools.alpha__echo).toMatchObject({
      calls: 2,
      tokens: 300,
      scriptTokens: 200,
      scriptCalls: 1,
      keptOutTokens: 175,
    });
    expect(tools.beta__add).toMatchObject({ calls: 1, tokens: 200, scriptTokens: 200, keptOutTokens: 175 });
    expect(tools.execute).toBeUndefined();
    expect(usage.series.reduce((sum, point) => sum + point.calls, 0)).toBe(3);
    expect(usage.series.reduce((sum, point) => sum + point.tokens, 0)).toBe(150);
  });
});

describe('signatures and settings', () => {
  it('tool details carry the signature', async () => {
    const detail = (await api<ServerDetailResponse>('GET', '/api/servers/alpha')).body;
    expect(detail.tools.find((tool) => tool.name === 'echo')!.signature).toMatch(
      /^\/\*\* Returns the given text unchanged\. \*\/\ntools\.alpha__echo\(input: \{/,
    );
    const list = (await api<ToolListResponse>('GET', '/api/tools?server=beta')).body;
    expect(
      list.tools.every((tool) => tool.signature?.startsWith('/**') || tool.signature?.startsWith('tools.')),
    ).toBe(true);
  });

  it('the two settings are validated', async () => {
    const bad = await api<{ error: { problems: string[] } }>('PATCH', '/api/settings', {
      codeMode: { exposure: 'sometimes', maxToolCalls: 0 },
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error.problems).toEqual(
      expect.arrayContaining([
        'settings.codeMode.exposure: must be "classic", "code" or "both"',
        'settings.codeMode.maxToolCalls: must be between 1 and 500',
      ]),
    );
    const good = await api<{ settings: { codeMode: unknown } }>('PATCH', '/api/settings', {
      codeMode: { exposure: 'code', maxToolCalls: 40 },
    });
    expect(good.status).toBe(200);
    expect(good.body.settings.codeMode).toEqual({ exposure: 'code', maxToolCalls: 40 });
  });
});

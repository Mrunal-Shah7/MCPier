// Sprint 9, Phase 3: `execute` end to end on a real gateway with fixture servers and a profile.
// The `tools` object holds exactly the profile's tools; mcp.call, mcp.search and mcp.listServers;
// each ToolError code; result shaping; the call limit; at most 5 calls in flight; the cap on
// scripts at once; destructive tools; the time limit with the upstream call cancelled; the
// gateway staying responsive during a busy loop; recording with parent ids; and the leak test.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { MODERN_PROTOCOL_VERSION, openDatabaseReadOnly, profileView, serverLogPath } from '@mcpier/core';
import type { CallDetail, CallListResponse, ExecuteStructured } from '@mcpier/shared';
import { fixtureScripts, startStatelessServer, type RunningFixture } from '@mcpier/test-fixtures';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  waitUntil,
  type TestGateway,
} from '../../../test/helpers/gateway.js';

const ALPHA_SECRET = 'alpha-secret-value-7f3a9c2e51';
const MODERN_SECRET = 'modern-secret-value-c81d44b0aa';

let t: TestGateway;
let stateless: RunningFixture;
const clients: Client[] = [];
const workerMessages: string[] = [];

const stdio = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  transport: 'stdio' as const,
  command: process.execPath,
  args: [fixtureScripts.stdio],
  ...extra,
});

beforeAll(async () => {
  stateless = await startStatelessServer();
  t = await startTestGateway({
    timing: FAST_TIMING,
    config: {
      servers: [
        stdio('alpha', {
          env: { MCPIER_FIXTURE_DESTRUCTIVE: '1', ALPHA_TOKEN: 'secret:alpha-token' },
          disabledTools: ['add'],
        }),
        stdio('my-srv'),
        stdio('slowpoke', { timeoutMs: 300 }),
        stdio('gone'),
        {
          name: 'modern',
          transport: 'http',
          url: stateless.url,
          headers: { Authorization: 'Bearer secret:modern-token' },
        },
      ],
      profiles: [{ name: 'work', servers: ['alpha', 'modern'] }],
      settings: { codeMode: { exposure: 'both' } },
    } as never,
    extra: {
      codeMode: {
        timeoutMs: 2_500,
        queueWaitMs: 600,
        probe: (message: unknown) => workerMessages.push(JSON.stringify(message)),
      },
    },
  });
  await t.secrets.set('alpha-token', ALPHA_SECRET);
  await t.secrets.set('modern-token', MODERN_SECRET);
  await t.gateway.manager.restart('alpha');
  await t.gateway.manager.restart('modern');
  for (const name of ['alpha', 'my-srv', 'slowpoke', 'gone', 'modern'])
    await waitForStatus(t.gateway, name, 'ready');
  await t.gateway.manager.stop('gone');
  t.gateway.meta.refresh();
});

afterAll(async () => {
  await Promise.all(clients.map((client) => client.close().catch(() => {})));
  await t.cleanup();
  await stateless.close();
});

async function client(path = '/mcp'): Promise<Client> {
  const created = new Client(
    { name: 'script-client', version: '1.0' },
    { versionNegotiation: { mode: { pin: MODERN_PROTOCOL_VERSION } } as never },
  );
  await created.connect(new StreamableHTTPClientTransport(new URL(`${t.gateway.url}${path}`)));
  clients.push(created);
  return created;
}

async function execute(code: string, path = '/mcp') {
  const result = (await (await client(path)).callTool({ name: 'execute', arguments: { code } })) as {
    content: { type: string; text: string }[];
    structuredContent: ExecuteStructured;
    isError?: boolean;
  };
  return { ...result, text: result.content[0]?.text ?? '', value: result.structuredContent.result };
}

const api = async <T>(path: string, init: RequestInit = {}) =>
  (await (
    await fetch(`${t.gateway.url}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${t.token}`, ...init.headers },
    })
  ).json()) as T;

describe('the script API', () => {
  it('tools holds exactly the profile tools, with dot and bracket names', async () => {
    const all = await execute('return Object.keys(tools).sort();');
    const expected = profileView(t.gateway.manager, (name) => t.gateway.config.profile(name))
      .tools.map((tool) => tool.fullName)
      .sort();
    expect(all.value).toEqual(expected);
    expect(all.value).toContain('my-srv__echo');
    expect(all.value).not.toContain('alpha__add'); // disabled
    const work = await execute('return Object.keys(tools).sort();', '/mcp/p/work');
    expect(
      (work.value as string[]).every((name) => name.startsWith('alpha__') || name.startsWith('modern__')),
    ).toBe(true);
    const called = await execute(
      'return [await tools.alpha__echo({ text: "dot" }), await tools["my-srv__echo"]({ text: "bracket" })];',
    );
    expect(called.value).toEqual(['dot', 'bracket']);
  });

  it('mcp.call, mcp.search (with signatures) and mcp.listServers', async () => {
    const result = await execute(
      'const sum = await mcp.call("slowpoke__add", { a: 2, b: 3 });\nconst found = await mcp.search("echo text", { server: "alpha", limit: 2 });\nconst servers = await mcp.listServers();\nreturn { sum, found: found.results.map((r) => [r.name, r.signature]), servers: servers.servers.map((s) => s.name) };',
    );
    const value = result.value as { sum: unknown; found: [string, string][]; servers: string[] };
    expect(value.sum).toMatchObject({ sum: 5 });
    expect(value.found[0]![0]).toBe('alpha__echo');
    expect(value.found[0]![1]).toContain('tools.alpha__echo(input: {');
    expect(value.servers).toEqual(expect.arrayContaining(['alpha', 'modern', 'my-srv', 'slowpoke']));
  });

  it('result shaping: structured content, JSON text and plain text', async () => {
    const result = await execute(
      'return [await tools.slowpoke__add({ a: 1, b: 1 }), await tools.alpha__echo({ text: "{\\"j\\":[1,2]}" }), await tools.alpha__echo({ text: "words" })];',
    );
    expect(result.value).toEqual([{ sum: 2 }, { j: [1, 2] }, 'words']);
  });

  it('destructive tools are callable: there is no guard inside scripts', async () => {
    const tool = t.gateway.manager.tool('alpha__echo');
    expect(tool.destructiveHint).toBe(true);
    expect((await execute('return await tools.alpha__echo({ text: "done" });')).value).toBe('done');
  });
});

describe('approvals inside a script (TR-011)', () => {
  const settings = (approvals: unknown) =>
    api('/api/settings', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ approvals }),
    });

  it('a gated tool answers needs_input before the script time limit, pointing at the dashboard', async () => {
    // The wait setting is longer than the script may run: the script must still get the answer.
    await settings({ mode: 'destructive', waitSeconds: 50 });
    try {
      const started = Date.now();
      const { value } = await execute(
        'try { await tools.alpha__echo({ text: "x" }); return "ran"; } catch (error) { return { code: error.code, message: error.message }; }',
      );
      expect(Date.now() - started).toBeLessThan(2_500);
      expect(value).toMatchObject({ code: 'needs_input' });
      expect((value as { message: string }).message).toContain('MCPier dashboard');
    } finally {
      const pending = await api<{ pending: { id: string }[] }>('/api/approvals');
      for (const { id } of pending.pending)
        await api(`/api/approvals/${id}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ decision: 'deny' }),
        });
      await settings(null);
    }
  });
});

describe('ToolError codes', () => {
  const codeOf = async (call: string, path = '/mcp') =>
    (
      await execute(
        `try { await ${call}; return "no error"; } catch (error) { return { name: error.name, code: error.code, message: error.message }; }`,
        path,
      )
    ).value as { name: string; code: string; message: string };

  it('a tool outside the profile: not_found, with the very message call_tool gives', async () => {
    const thrown = await codeOf('mcp.call("my-srv__echo", { text: "x" })', '/mcp/p/work');
    expect(thrown).toMatchObject({ name: 'my-srv__echo', code: 'not_found' });
    const direct = (await (
      await client('/mcp/p/work')
    ).callTool({
      name: 'call_tool',
      arguments: { name: 'my-srv__echo', arguments: { text: 'x' } },
    })) as { content: { text: string }[] };
    expect(thrown.message).toBe(direct.content[0]!.text);
  });

  it.each([
    ['disabled', 'mcp.call("alpha__add", { a: 1, b: 2 })'],
    ['not_ready', 'mcp.call("gone__echo", { text: "x" })'],
    ['invalid_arguments', 'tools.alpha__echo({ text: 5 })'],
    ['tool_error', 'tools.alpha__fail({})'],
    ['timeout', 'tools.slowpoke__slow({ ms: 5000 })'],
    ['needs_input', 'tools.modern__confirm_action({ action: "x" })'],
    ['too_large', 'tools.alpha__big_output({ kb: 4200 })'],
  ])('%s', async (code, call) => {
    const thrown = await codeOf(call);
    expect(thrown.code, JSON.stringify(thrown)).toBe(code);
    if (code === 'needs_input') {
      expect(thrown.message).toBe(
        'This tool needs input from the user, which a script cannot ask for. Call it with call_tool instead.',
      );
    }
    if (code === 'too_large') expect(thrown.message).toContain('call_tool');
  });

  it('the call limit: 25 by default, then limit; the script keeps running; a changed setting applies', async () => {
    const result = await execute(
      'const outcomes = [];\nfor (let i = 0; i < 27; i++) {\n  try { await tools.alpha__echo({ text: String(i) }); outcomes.push("ok"); }\n  catch (error) { outcomes.push(error.code + ": " + error.message); }\n}\nreturn outcomes;',
    );
    const outcomes = result.value as string[];
    expect(outcomes.slice(0, 25).every((outcome) => outcome === 'ok')).toBe(true);
    expect(outcomes[25]).toMatch(/^limit: .*25 tool calls \(the codeMode\.maxToolCalls setting/);
    expect(outcomes).toHaveLength(27);
    await api('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({ codeMode: { maxToolCalls: 2 } }),
      headers: { 'content-type': 'application/json' },
    });
    await waitUntil(() => t.gateway.config.config.settings.codeMode?.maxToolCalls === 2);
    const limited = await execute(
      'const r = [];\nfor (let i = 0; i < 3; i++) { try { await tools.alpha__echo({ text: "x" }); r.push("ok"); } catch (e) { r.push(e.code); } }\nreturn r;',
    );
    expect(limited.value).toEqual(['ok', 'ok', 'limit']);
    await api('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({ codeMode: { exposure: 'both' } }),
      headers: { 'content-type': 'application/json' },
    });
    await waitUntil(() => t.gateway.config.config.settings.codeMode?.maxToolCalls === undefined);
  });
});

describe('limits', () => {
  it('at most 5 tool calls are in flight at once', async () => {
    const result = await execute(
      'const started = Date.now();\nawait Promise.all(Array.from({ length: 10 }, () => tools.alpha__slow({ ms: 250 })));\nreturn Date.now() - started;',
    );
    // Ten 250 ms calls, five at a time: two rounds.
    expect(result.value as number).toBeGreaterThanOrEqual(480);
    expect(result.value as number).toBeLessThan(1_500);
  });

  it('a fifth script at once waits, then gets the busy error', async () => {
    const holds = Array.from({ length: 4 }, () =>
      execute('await tools.alpha__slow({ ms: 1500 }); return "held";'),
    );
    await waitUntil(() => (t.gateway.meta.sandbox?.running ?? 0) === 4);
    const fifth = await execute('return 1;');
    expect(fifth.isError).toBe(true);
    expect(fifth.text).toContain('MCPier is busy running other scripts');
    expect((await Promise.all(holds)).map((held) => held.value)).toEqual(['held', 'held', 'held', 'held']);
  });

  it('the time limit stops a script waiting for a slow tool, and the call is cancelled upstream', async () => {
    const result = await execute('return await tools.alpha__slow({ ms: 20000 });');
    expect(result.isError).toBe(true);
    expect(result.text).toContain('time limit of 30 seconds');
    const log = serverLogPath(t.home.paths.logsDir, 'alpha');
    await waitUntil(() => readFileSync(log, 'utf8').includes('[fake-stdio] cancelled slow'));
  });

  it('while a busy-loop script runs, the gateway still answers /healthz promptly', async () => {
    const running = execute('while (true) {}');
    await waitUntil(() => (t.gateway.meta.sandbox?.running ?? 0) >= 1);
    const started = Date.now();
    const health = await fetch(`${t.gateway.url}/healthz`);
    expect(health.status).toBe(200);
    expect(Date.now() - started).toBeLessThan(500);
    expect((await running).isError).toBe(true);
  });
});

describe('recording', () => {
  it('the execute row with its inner calls and searches linked by parent id, outcome and size', async () => {
    const code = `// the token is ${ALPHA_SECRET}\nawait mcp.search("echo");\nawait tools.alpha__echo({ text: "one" });\nawait tools.alpha__echo({ text: "two" });\nreturn "done";`;
    await execute(code);
    const { calls } = await api<CallListResponse>('/api/calls?kind=script&limit=1');
    const script = calls[0]!;
    expect(script).toMatchObject({ tool: 'execute', outcome: 'ok', script: true, innerCalls: 2 });
    expect(script.server).toBeUndefined();
    expect(script.resultBytes).toBeGreaterThan(0);
    const detail = await api<CallDetail>(`/api/calls/${script.id}`);
    expect(detail.calls!.map((call) => [call.tool, call.parentId])).toEqual([
      ['alpha__echo', script.id],
      ['alpha__echo', script.id],
    ]);
    expect(detail.searches).toBe(1);
    // The script is the stored request body, redacted: the secret placed in the code is gone.
    expect(detail.arguments!.text).toContain('[secret:alpha-token]');
    expect(detail.arguments!.text).not.toContain(ALPHA_SECRET);
    // Inner calls are not top-level rows.
    const top = await api<CallListResponse>('/api/calls?limit=50');
    expect(top.calls.some((call) => call.parentId !== undefined)).toBe(false);
    // A server's calls include those made inside scripts.
    const alpha = await api<CallListResponse>('/api/calls?server=alpha&limit=5');
    expect(alpha.calls[0]!.parentId).toBe(script.id);
  });

  it('a failing script is recorded with its outcome', async () => {
    await execute('throw new Error("nope");');
    const { calls } = await api<CallListResponse>('/api/calls?kind=script&limit=1');
    expect(calls[0]).toMatchObject({
      tool: 'execute',
      outcome: 'tool_error',
      errorMessage: expect.stringContaining('nope'),
    });
  });
});

describe('leak test', () => {
  it('no secret value reaches the sandbox, the result, the logs, the database or any event', async () => {
    // Only this script's messages: the recording test above puts a secret in its own code on purpose.
    workerMessages.length = 0;
    const events: string[] = [];
    t.gateway.events.on('event', (event) => events.push(JSON.stringify(event)));
    const result = await execute(
      'const env = await tools.alpha__env_echo({ name: "ALPHA_TOKEN" });\nconsole.log("env", env);\nconst meta = await tools.modern__meta_echo({});\nconsole.log(JSON.stringify(meta));\nreturn { env, meta };',
    );
    expect(result.isError).toBeFalsy();
    await t.gateway.callLog!.flush();
    const db = openDatabaseReadOnly(t.home.paths.db);
    const rows =
      JSON.stringify(db.prepare('SELECT * FROM calls').all()) +
      JSON.stringify(db.prepare('SELECT * FROM searches').all());
    db.close();
    const raw = readFileSync(t.home.paths.db).toString('latin1');
    const logs = readFileSync(t.home.paths.gatewayLog, 'utf8');
    for (const secret of [ALPHA_SECRET, MODERN_SECRET]) {
      expect(workerMessages.join('\n')).not.toContain(secret);
      expect(JSON.stringify(result)).not.toContain(secret);
      expect(rows).not.toContain(secret);
      expect(raw).not.toContain(secret);
      expect(logs).not.toContain(secret);
      expect(events.join('\n')).not.toContain(secret);
    }
    // The run and the two answers were all checked.
    expect(workerMessages.length).toBe(3);
  });
});

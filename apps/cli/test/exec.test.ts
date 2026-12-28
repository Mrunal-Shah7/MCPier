// Sprint 9, Phase 4: `mcpier exec` (from a file and from standard input, --profile, --json, exit
// code 1 on a failing script) and `mcpier settings` for the two code mode settings.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { MODERN_PROTOCOL_VERSION } from '@mcpier/core';
import { fixtureScripts } from '@mcpier/test-fixtures';
import { runCli } from '../../../test/helpers/cli.js';
import { getFreePort } from '../../../test/helpers/ports.js';
import { createTempHome, type TempHome } from '../../../test/helpers/temp-home.js';

let home: TempHome;
let env: NodeJS.ProcessEnv;
let script: string;

beforeAll(async () => {
  home = createTempHome();
  env = home.env(await getFreePort());
  mkdirSync(home.dir, { recursive: true });
  writeFileSync(
    home.paths.config,
    JSON.stringify({
      servers: [
        { name: 'alpha', transport: 'stdio', command: process.execPath, args: [fixtureScripts.stdio] },
        { name: 'beta', transport: 'stdio', command: process.execPath, args: [fixtureScripts.stdio] },
      ],
      profiles: [{ name: 'work', servers: ['alpha'] }],
    }),
  );
  script = join(home.dir, '..', 'report.ts');
  writeFileSync(
    script,
    'const names: string[] = Object.keys(tools);\nconsole.log("tools", names.length);\nreturn names.filter((n) => n.endsWith("__echo"));',
  );
  expect((await runCli(['start', '--no-open'], env)).code).toBe(0);
  // Wait until both servers have listed their tools.
  for (let tries = 0; tries < 100; tries++) {
    const listed = await runCli(['exec', '-'], env, { input: 'return Object.keys(tools).length;' });
    if (/Result:\n\s*(\d+)/.exec(listed.stdout) && Number(/Result:\n\s*(\d+)/.exec(listed.stdout)![1]) > 10)
      break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
});

afterAll(async () => {
  await runCli(['stop'], env);
  await home.cleanup();
});

describe('mcpier exec', () => {
  it('runs a script from a file and prints the result and logs', async () => {
    const result = await runCli(['exec', script], env);
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toContain('Result:\n[\n  "alpha__echo",\n  "beta__echo"\n]');
    expect(result.stdout).toMatch(/Logs:\n\[log\] tools \d+/);
    expect(result.stderr).toMatch(/\(\d+ ms, 0 tool calls; call log id \d+\)/);
  });

  it('reads standard input when no file is given, or the file is -', async () => {
    const piped = await runCli(['exec'], env, {
      input: 'return await tools.alpha__echo({ text: "piped" });',
    });
    expect(piped.stdout).toContain('Result:\n"piped"');
    expect(piped.stderr).toMatch(/1 tool call/);
    const dash = await runCli(['exec', '-'], env, { input: 'return 6 * 7;' });
    expect(dash.stdout).toContain('Result:\n42');
  });

  it('--profile runs as a client on that profile would', async () => {
    const result = await runCli(['exec', script, '--profile', 'work'], env);
    expect(result.stdout).toContain('Result:\n[\n  "alpha__echo"\n]');
    expect((await runCli(['exec', script, '--profile', 'nope'], env)).code).toBe(1);
  });

  it('--json prints the whole result with the id of the recorded run', async () => {
    const result = await runCli(['exec', '--json', '-'], env, { input: 'return { ok: true };' });
    expect(result.code).toBe(0);
    const answer = JSON.parse(result.stdout) as {
      structured: { result: unknown };
      callId: number;
      outcome: string;
    };
    expect(answer).toMatchObject({ outcome: 'ok', structured: { result: { ok: true } } });
    expect(answer.callId).toBeGreaterThan(0);
  });

  it('exits 1 when the script fails, with the error and its position on standard error', async () => {
    const failing = await runCli(['exec', '-'], env, { input: 'const a = 1;\nthrow new Error("broken");' });
    expect(failing.code).toBe(1);
    expect(failing.stderr).toContain('The script failed (line 2, column');
    expect(failing.stderr).toContain('Error: broken');
    const syntax = await runCli(['exec', '--json', '-'], env, { input: 'return = 1;' });
    expect(syntax.code).toBe(1);
    expect(JSON.parse(syntax.stdout).structured.error).toMatchObject({ name: 'SyntaxError', line: 1 });
    expect((await runCli(['exec', join(home.dir, 'missing.ts')], env)).code).toBe(1);
  });
});

describe('mcpier settings', () => {
  it('shows the settings and sets the code mode settings', async () => {
    const set = await runCli(['settings', 'set', 'codeMode.exposure', 'classic'], env);
    expect(set.code, set.stderr).toBe(0);
    expect(set.stdout).toContain('Saved codeMode.exposure = "classic".');
    expect(set.stdout).toContain('may need to reconnect');
    expect((await runCli(['settings', 'set', 'codeMode.maxToolCalls', '40'], env)).code).toBe(0);
    const shown = JSON.parse((await runCli(['settings', '--json'], env)).stdout) as {
      settings: { codeMode: unknown };
    };
    // The other key of the object is kept.
    expect(shown.settings.codeMode).toEqual({ exposure: 'classic', maxToolCalls: 40 });
    const bad = await runCli(['settings', 'set', 'codeMode.maxToolCalls', '0'], env);
    expect(bad.code).toBe(1);
    expect(bad.stderr).toContain('settings.codeMode.maxToolCalls: must be between 1 and 500');
    expect((await runCli(['settings', 'set', 'a.b.c', '1'], env)).code).toBe(1);
  });

  const set = (name: string, value: string, ...more: string[]) =>
    runCli(['settings', 'set', `metaDescriptions.${name}`, value, ...more], env);
  const listed = async () => {
    const client = new Client(
      { name: 'cli-texts', version: '1.0' },
      { versionNegotiation: { mode: { pin: MODERN_PROTOCOL_VERSION } } },
    );
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${env.MCPIER_PORT}/mcp`)),
    );
    const { tools } = await client.listTools();
    await client.close();
    return Object.fromEntries(tools.map((tool) => [tool.name, tool.description]));
  };
  const stored = async () =>
    (
      JSON.parse((await runCli(['settings', '--json'], env)).stdout) as {
        settings: { metaDescriptions?: Record<string, string> };
      }
    ).settings.metaDescriptions;

  it("sets a text for the model, shows it and brings back MCPier's own (AC-11 of change 033)", async () => {
    const own = await listed();

    const saved = await set('search_tools', '  Finds "tools", señor.  ');
    expect(saved.code, saved.stderr).toBe(0);
    expect(saved.stdout).toContain('Saved metaDescriptions.search_tools = "Finds \\"tools\\", señor.".');
    expect(saved.stdout).toContain('may need to reconnect');
    // Text, never JSON; and the other text stays.
    expect((await set('list_servers', '123')).stdout).toContain(
      'Saved metaDescriptions.list_servers = "123".',
    );
    expect(await listed()).toEqual({ ...own, search_tools: 'Finds "tools", señor.', list_servers: '123' });
    expect(await stored()).toEqual({ search_tools: 'Finds "tools", señor.', list_servers: '123' });

    const back = await set('search_tools', 'null');
    expect(back.stdout).toContain('Saved metaDescriptions.search_tools = null.');
    expect(back.stdout).toContain('may need to reconnect');
    expect(await stored()).toEqual({ list_servers: '123' });
    const json = await set('list_servers', 'null', '--json');
    expect(JSON.parse(json.stdout)).toMatchObject({ settings: {}, notes: [] });
    expect(await stored()).toBeUndefined();
    expect(await listed()).toEqual(own);
  });

  it('refuses a bad text, names an unknown one and writes out what is hidden (AC-5 of change 033)', async () => {
    for (const [value, reason] of [
      ['', 'must not be empty'],
      ['   ', 'must not be empty'],
      ['x'.repeat(2001), 'must be at most 2,000 characters'],
    ] as const) {
      const bad = await set('search_tools', value);
      expect(bad.code).toBe(1);
      expect(bad.stderr).toContain(`settings.metaDescriptions.search_tools: ${reason}`);
    }
    expect((await set('search_tools', 'y'.repeat(2000))).code).toBe(0);
    expect(await stored()).toEqual({ search_tools: 'y'.repeat(2000) });
    await set('search_tools', 'null');

    // What is hidden is written out, on the line and in the JSON.
    const hidden = await set('list_servers', 'a\u202Eb');
    expect(hidden.stdout).toContain('"a\\u202eb"');
    const shown = await runCli(['settings'], env);
    expect(shown.stdout).toContain('"a\\u202eb"');
    expect(shown.stdout + hidden.stdout).not.toContain('\u202E');

    const unknown = await set('later_tool', 'Later.');
    expect(unknown.stdout).toContain('MCPier has no text called later_tool; it is kept and not used.');
    expect(unknown.stdout).not.toContain('reconnect');
    expect((await set('later_tool', 'null')).stdout).toBe('Saved metaDescriptions.later_tool = null.\n');
    expect((await set('constructor', 'null')).stdout).toBe('Saved metaDescriptions.constructor = null.\n');
    expect((await set('list_servers', 'null')).code).toBe(0);
    expect(await stored()).toBeUndefined();
    // It runs the CLI more than ten times.
  }, 90_000);

  it('sets and removes all the texts at once (change 033)', async () => {
    await set('search_tools', 'Mine.');
    // The whole setting: the answer's texts are shown, and null brings them all back.
    const whole = await runCli(['settings', 'set', 'metaDescriptions', '{"call_tool":" x "}'], env);
    expect(whole.stdout).toContain('"call_tool":"x"');
    expect(whole.stdout).toContain('"search_tools":"Mine."');
    const none = await runCli(['settings', 'set', 'metaDescriptions', 'null'], env);
    expect(none.stdout).toContain('Saved metaDescriptions = null.');
    expect(none.stdout).toContain('may need to reconnect');
    expect(await stored()).toBeUndefined();
  });
});

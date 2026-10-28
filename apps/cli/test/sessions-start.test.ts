// Sprint 9, Phase 2: `mcpier sessions` and `mcpier start` opening the dashboard. A start from a
// terminal opens the hand-off URL (through the test opener, never a real browser), also when the
// gateway already runs; `--no-open`, `--json`, redirected output and the bridge's start open nothing.
// The terminal and the opener are faked through two variables honoured only under the test guard.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { probeHealth } from '@mcpier/core';
import {
  AUTH_PATHS,
  DASHBOARD_API_PATHS,
  SESSION_COOKIE_NAME,
  type SessionCodeResponse,
} from '@mcpier/shared';
import { CLI_ENTRY, runCli } from '../../../test/helpers/cli.js';
import { getFreePort } from '../../../test/helpers/ports.js';
import { createTempHome, type TempHome } from '../../../test/helpers/temp-home.js';
import { waitUntil } from '../../../test/helpers/gateway.js';

let home: TempHome;
let port: number;
let openLog: string;

beforeAll(async () => {
  home = createTempHome();
  port = await getFreePort();
  openLog = join(home.dir, '..', 'opened.txt');
});
afterAll(async () => {
  await runCli(['stop'], home.env(port));
  await home.cleanup();
});
afterEach(() => rmSync(openLog, { force: true }));

/** The environment of a start "typed in a terminal": stdout counts as one, and opening is recorded. */
const terminal = (extra: NodeJS.ProcessEnv = {}) => ({
  ...home.env(port),
  MCPIER_TEST_TTY: '1',
  MCPIER_TEST_OPEN_LOG: openLog,
  ...extra,
});
const opened = () =>
  existsSync(openLog) ? readFileSync(openLog, 'utf8').trim().split('\n').filter(Boolean) : [];
const handoffLink = new RegExp(`^http://127\\.0\\.0\\.1:\\d+${AUTH_PATHS.handoff}\\?code=[A-Za-z0-9_-]{43}$`);

describe('mcpier start', () => {
  it('from a terminal: starts the gateway, opens the dashboard signed in, and prints the URL', async () => {
    const result = await runCli(['start'], terminal());
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toContain(`http://127.0.0.1:${port}/`);
    expect(result.stdout).toContain('Opened the dashboard, signed in');
    const links = opened();
    expect(links).toHaveLength(1);
    expect(links[0]).toMatch(handoffLink);
    // The link really signs a browser in, once.
    const first = await fetch(links[0]!, { redirect: 'manual' });
    expect(first.status).toBe(302);
    expect(first.headers.getSetCookie().some((value) => value.startsWith(`${SESSION_COOKIE_NAME}=`))).toBe(
      true,
    );
  });

  it('from a terminal with the gateway already running: opens the dashboard again', async () => {
    const result = await runCli(['start'], terminal());
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('already running');
    expect(result.stdout).toContain(`http://127.0.0.1:${port}/`);
    expect(opened()).toHaveLength(1);
    expect(opened()[0]).toMatch(handoffLink);
  });

  it('--no-open, --json and redirected output open nothing, and still print the URL', async () => {
    const noOpen = await runCli(['start', '--no-open'], terminal());
    expect(noOpen.code).toBe(0);
    expect(noOpen.stdout).toContain(`http://127.0.0.1:${port}/`);
    const json = await runCli(['start', '--json'], terminal());
    expect(JSON.parse(json.stdout)).toEqual({
      port,
      started: false,
      dashboard: `http://127.0.0.1:${port}/`,
      opened: false,
    });
    // runCli captures stdout (a pipe, not a terminal), as a script or the logon task would.
    const redirected = await runCli(['start'], { ...home.env(port), MCPIER_TEST_OPEN_LOG: openLog });
    expect(redirected.code).toBe(0);
    expect(redirected.stdout).toContain(`http://127.0.0.1:${port}/`);
    expect(opened()).toEqual([]);
  });

  it('the bridge starting the gateway opens nothing', async () => {
    await runCli(['stop'], home.env(port));
    await waitUntil(async () => (await probeHealth(port)).kind === 'none');
    const child = spawn(process.execPath, [CLI_ENTRY, 'stdio'], { env: terminal(), windowsHide: true });
    let stdout = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')));
    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'raw', version: '1' },
        },
      })}\n`,
    );
    try {
      await waitUntil(() => stdout.includes('"id":1'), 20_000);
      expect((await probeHealth(port)).kind).toBe('mcpier');
    } finally {
      child.stdin.end();
      await new Promise((resolve) => child.once('exit', resolve));
    }
    expect(opened()).toEqual([]);
  });

  it('the test variables are ignored without the test guard', () => {
    // Read from the built source: both variables are honoured only when the guard is set.
    const source = readFileSync(join(CLI_ENTRY, '..', 'dashboard-link.js'), 'utf8');
    expect(source).toMatch(/underTestGuard\(\) \? process\.env\[TEST_OPEN_LOG_ENV\]/);
    expect(source).toMatch(/underTestGuard\(\) && process\.env\[TEST_TTY_ENV\] === '1'/);
  });
});

describe('mcpier sessions', () => {
  async function browser(): Promise<string> {
    const token = readFileSync(home.paths.adminToken, 'utf8').trim();
    const { code } = (await (
      await fetch(`http://127.0.0.1:${port}${DASHBOARD_API_PATHS.sessionCode}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
      })
    ).json()) as SessionCodeResponse;
    const answer = await fetch(`http://127.0.0.1:${port}${AUTH_PATHS.handoff}?code=${code}`, {
      redirect: 'manual',
      headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36 Edg/140.0' },
    });
    return answer.headers.getSetCookie()[0]!.split(';')[0]!;
  }

  it('list and revoke, as text and as JSON', async () => {
    const env = home.env(port);
    await runCli(['start', '--no-open'], env);
    await runCli(['sessions', 'revoke', '--all'], env);
    expect((await runCli(['sessions', 'list'], env)).stdout).toContain('No browser is signed in');
    const cookie = await browser();
    await browser();

    const text = await runCli(['sessions', 'list'], env);
    expect(text.code).toBe(0);
    expect(text.stdout).toMatch(/^ID\s+BROWSER\s+HOST\s+SIGNED IN\s+LAST USED\s+EXPIRES/);
    expect(text.stdout).toContain('Edge on Windows');
    const json = JSON.parse((await runCli(['sessions', 'list', '--json'], env)).stdout) as {
      sessions: { id: string; hash?: string }[];
    };
    expect(json.sessions).toHaveLength(2);
    expect(json.sessions[0]).not.toHaveProperty('hash');

    const one = await runCli(['sessions', 'revoke', json.sessions[0]!.id, '--json'], env);
    expect(JSON.parse(one.stdout)).toEqual({ revoked: [json.sessions[0]!.id] });
    const status = await fetch(`http://127.0.0.1:${port}/api/status`, { headers: { cookie } });
    expect(status.status).toBe(401);

    const all = await runCli(['sessions', 'revoke', '--all'], env);
    expect(all.stdout).toMatch(/^Signed out 1 browser: [0-9a-f]{12}\.$/m);
    expect((await runCli(['sessions', 'revoke', 'nope'], env)).code).toBe(1);
    expect((await runCli(['sessions', 'revoke'], env)).stderr).toContain('or --all');
  });
});

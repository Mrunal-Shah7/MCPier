// How MCPier finds and ends a server's processes on Linux: by the session it starts each one in.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getPlatform } from '../src/index.js';
import { endTree, parseStat, readStat, treeOf, type ProcessStat } from '../src/platform/linux/sessions.js';

const stat = (pid: number, ppid: number, session: number, startTicks = pid, state = 'S'): ProcessStat => ({
  pid,
  state,
  ppid,
  session,
  startTicks,
});
const pids = (found: ProcessStat[]) => found.map((entry) => entry.pid).sort((a, b) => a - b);

describe('reading /proc/<pid>/stat', () => {
  it('counts the fields from behind the last bracket, whatever the name holds', () => {
    const rest = 'S 7 40 41 0 -1 4194560 1 0 0 0 0 0 0 0 20 0 1 0 987654 0 0';
    const expected = { pid: 42, state: 'S', ppid: 7, session: 41, startTicks: 987654 };
    expect(parseStat(`42 (node) ${rest}`)).toEqual(expected);
    expect(parseStat(`42 (a) Z 1 (b c)) ${rest}`)).toEqual(expected);
    expect(parseStat('')).toBeUndefined();
  });
});

describe('which processes belong to a server', () => {
  it('its whole session, whatever the parent, and descendants with a session of their own', () => {
    // 11 is orphaned (its parent is 1), 12 asked for its own session, 90 is somebody else.
    const table = [stat(10, 5, 10), stat(11, 1, 10), stat(12, 11, 12), stat(13, 12, 12), stat(90, 1, 90)];
    expect(pids(treeOf({ pid: 10, startTicks: 10 }, table))).toEqual([10, 11, 12, 13]);
  });

  it('what is left of it after its first process ended', () => {
    const table = [stat(11, 1, 10), stat(90, 1, 90)];
    expect(pids(treeOf({ pid: 10, startTicks: 10 }, table))).toEqual([11]);
    expect(pids(treeOf({ pid: 10, startTicks: null }, table))).toEqual([11]);
  });

  it('nothing, when its id now belongs to a process with another start', () => {
    const table = [stat(10, 1, 10, 777), stat(11, 10, 10, 778)];
    expect(treeOf({ pid: 10, startTicks: 10 }, table)).toEqual([]);
    expect(treeOf({ pid: 10, startTicks: null }, table)).toEqual([]);
    // A caller that never knew the start (`mcpier stop`) means the process that is there now.
    expect(pids(treeOf({ pid: 10 }, table))).toEqual([10, 11]);
  });

  it('never the session of a process that does not lead it', () => {
    // 20 is the login shell; 21 is a gateway in the foreground with a server of its own (22).
    const table = [stat(20, 1, 20), stat(21, 20, 20), stat(22, 21, 22), stat(23, 20, 20)];
    expect(pids(treeOf({ pid: 21 }, table))).toEqual([21, 22]);
  });

  it('a process found before whose parent has just ended, but not a new one with its id', () => {
    const known = new Map([[30, 30]]);
    expect(pids(treeOf({ pid: 10, startTicks: 10 }, [stat(30, 1, 30)], known))).toEqual([30]);
    expect(treeOf({ pid: 10, startTicks: 10 }, [stat(30, 1, 30, 999)], known)).toEqual([]);
  });

  it('nothing that has ended and only waits for its parent to look', () => {
    expect(treeOf({ pid: 10, startTicks: 10 }, [stat(10, 5, 10, 10, 'Z')])).toEqual([]);
  });
});

describe.runIf(process.platform === 'linux')('Linux platform: processes', () => {
  const { processes } = getPlatform();
  let dir: string;
  let hosts: ChildProcess[];

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mcpier processes '));
    hosts = [];
  });
  afterEach(() => {
    for (const host of hosts) host.kill('SIGKILL');
    rmSync(dir, { recursive: true, force: true });
  });

  async function waitFor<T>(check: () => T | undefined | false): Promise<T> {
    for (const end = Date.now() + 10_000; ; await pause(20)) {
      const value = check();
      if (value) return value;
      if (Date.now() > end) throw new Error('timed out waiting');
    }
  }
  const pidIn = (name: string) => {
    const file = join(dir, name);
    return existsSync(file) ? Number(readFileSync(file, 'utf8')) || undefined : undefined;
  };

  /**
   * A server whose launcher leaves three processes behind: an ordinary one, one in a process group
   * of its own, and one that ignores being asked to end.
   */
  const launcher = (stays: boolean) => `
    cd ${JSON.stringify(dir)}
    sleep 300 & echo $! > ordinary
    (set -m; sleep 300 & echo $! > group)
    (trap '' TERM HUP; echo $BASHPID > stubborn; while :; do sleep 0.2; done) &
    while [ ! -s stubborn ]; do sleep 0.01; done
    ${stays ? 'wait' : 'exit 0'}`;
  const names = ['ordinary', 'group', 'stubborn'];
  const start = (stays: boolean) => {
    const child = processes.startAttached({
      command: 'bash',
      args: ['-c', launcher(stays)],
      env: process.env,
    });
    child.stdout.resume();
    child.stderr.resume();
    return child;
  };
  const allOf = () => Promise.all(names.map((name) => waitFor(() => pidIn(name))));

  it('stops a server with everything it started, also what ignores being asked', async () => {
    const child = start(true);
    const all = await allOf();
    expect(all.every((pid) => processes.isAlive(pid))).toBe(true);
    await processes.stopTree(child.pid!);
    expect([child.pid!, ...all].filter((pid) => processes.isAlive(pid))).toEqual([]);
  });

  it('stops what a launcher that ended left behind', async () => {
    const child = start(false);
    await new Promise((resolve) => child.once('exit', resolve));
    const all = await allOf();
    expect(all.every((pid) => processes.isAlive(pid))).toBe(true);
    await processes.stopLeftovers(child.pid!);
    expect(all.filter((pid) => processes.isAlive(pid))).toEqual([]);
  });

  it('stops a process that leads no session without its session', async () => {
    // As `mcpier start --foreground` in a login shell: "shell" is that shell, "gateway" MCPier.
    const shell = spawn(
      'bash',
      [
        '-c',
        `cd "$0"; bash -c 'sleep 300 & echo $! > child; echo $$ > gateway; wait' & sleep 300 & echo $! > other; wait`,
        dir,
      ],
      { detached: true, stdio: 'ignore' },
    );
    hosts.push(shell);
    const [gateway, child, other] = await Promise.all(
      ['gateway', 'child', 'other'].map((name) => waitFor(() => pidIn(name))),
    );
    expect(readStat(gateway!)!.session).toBe(shell.pid);
    await processes.stopTree(gateway!);
    expect(processes.isAlive(gateway!)).toBe(false);
    expect(processes.isAlive(child!)).toBe(false);
    expect(processes.isAlive(other!)).toBe(true);
    expect(processes.isAlive(shell.pid!)).toBe(true);
    await processes.stopTree(shell.pid!);
    expect(processes.isAlive(other!)).toBe(false);
  });

  it('touches nothing when the start does not match', async () => {
    const child = start(true);
    const all = await allOf();
    expect(await endTree({ pid: child.pid!, startTicks: 1 }, 0)).toBe(true);
    expect(all.every((pid) => processes.isAlive(pid))).toBe(true);
    await processes.stopTree(child.pid!);
  });

  it('counts a process that ended as gone before its parent has looked', async () => {
    // The parent becomes `sleep`, which never looks at its child.
    const parent = spawn('bash', ['-c', `sleep 0.3 & echo $! > "$0/zombie"; exec sleep 300`, dir], {
      stdio: 'ignore',
    });
    hosts.push(parent);
    const zombie = await waitFor(() => pidIn('zombie'));
    await waitFor(() => readStat(zombie)?.state === 'Z');
    expect(processes.isAlive(zombie)).toBe(false);
    await expect(processes.stopTree(zombie)).resolves.toBeUndefined();
  });

  it('refuses a command path that does not exist, and starts one with spaces', async () => {
    const missing = join(dir, 'missing');
    await expect(processes.startDetached({ command: missing })).rejects.toThrow(
      `Command not found: ${missing}`,
    );
    expect(() => processes.startAttached({ command: missing, env: {} })).toThrow('Command not found');
    const script = join(dir, 'a script');
    writeFileSync(script, '#!/bin/sh\necho "$1" > "$(dirname "$0")/said"\n', { mode: 0o700 });
    const { pid } = await processes.startDetached({ command: script, args: ['hello world'] });
    expect(pid).toBeGreaterThan(0);
    expect(
      await waitFor(() => existsSync(join(dir, 'said')) && readFileSync(join(dir, 'said'), 'utf8')),
    ).toBe('hello world\n');
  });
});

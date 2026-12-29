import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { CommandNotFoundError } from '../errors.js';
import { asOrphan } from '../orphan.js';
import type {
  ChildGuard,
  DetachedProcess,
  ProcessControl,
  StartAttachedOptions,
  StartDetachedOptions,
} from '../types.js';
import { serviceName } from './service.js';
import { endTree, hasEnded, readStat, SENTINEL_FILE, type TreeRoot } from './sessions.js';

const execFileAsync = promisify(execFile);

/** How long a server's processes may take to end by themselves before they are killed. */
const TERM_GRACE_MS = 1000;

/** A command given as a path must exist. A bare name is looked up on PATH when it starts. */
function checkCommand(command: string, cwd: string | undefined): void {
  if (command.includes('/') && !existsSync(resolve(cwd ?? process.cwd(), command))) {
    throw new CommandNotFoundError(command);
  }
}

/** When each server this process started began: see `TreeRoot`. */
const started = new Map<number, number | null>();
const rootOf = (pid: number): TreeRoot => ({ pid, startTicks: started.get(pid) });

async function stop(pid: number): Promise<void> {
  if (!(await endTree(rootOf(pid), TERM_GRACE_MS))) {
    throw new Error(`Process ${pid} is still running after a forced stop`);
  }
}

export const linuxProcesses: ProcessControl = {
  async startDetached(options: StartDetachedOptions): Promise<DetachedProcess> {
    checkCommand(options.command, options.cwd);
    const child = spawn(options.command, [...(options.args ?? [])], {
      cwd: options.cwd,
      env: options.env ?? process.env,
      detached: true,
      stdio: 'ignore',
    });
    await new Promise<void>((resolvePromise, reject) => {
      child.once('error', reject);
      child.once('spawn', resolvePromise);
    });
    child.on('error', () => {});
    child.unref();
    return { pid: child.pid! };
  },

  async startHelper(options: StartDetachedOptions): Promise<void> {
    const env = options.env ?? process.env;
    if (!linuxProcesses.inService()) {
      await linuxProcesses.startDetached(asOrphan(options));
      return;
    }
    // Everything the service started is killed at its end; a unit of its own is not.
    const passed = Object.entries(env).filter(
      ([name, value]) => value !== undefined && (name === 'PATH' || name.startsWith('MCPIER_')),
    );
    await execFileAsync(
      'systemd-run',
      [
        '--user',
        '--quiet',
        '--collect',
        ...(options.cwd ? [`--working-directory=${options.cwd}`] : []),
        ...passed.map(([name, value]) => `--setenv=${name}=${value!}`),
        '--',
        options.command,
        ...(options.args ?? []),
      ],
      { env, timeout: 20_000 },
    );
  },

  /** By the control group, which every systemd has; its variables came later or go on to a terminal. */
  inService(): boolean {
    try {
      const unit = `/${serviceName(process.env)}.service`;
      return readFileSync('/proc/self/cgroup', 'utf8')
        .split('\n')
        .some((line) => line.endsWith(unit));
    } catch {
      return false;
    }
  },

  startAttached(options: StartAttachedOptions): ChildProcessWithoutNullStreams {
    checkCommand(options.command, options.cwd);
    // `detached` makes the child the leader of a session of its own, by which everything it starts
    // is found again. The child guard ends it when MCPier is killed.
    const child = spawn(options.command, [...(options.args ?? [])], {
      cwd: options.cwd,
      env: options.env,
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    if (child.pid !== undefined) started.set(child.pid, readStat(child.pid)?.startTicks ?? null);
    return child;
  },

  async startChildGuard(): Promise<ChildGuard> {
    return startSentinel();
  },

  isAlive(pid: number): boolean {
    try {
      process.kill(pid, 0);
    } catch (error) {
      // EPERM means it exists but belongs to someone else.
      return (error as NodeJS.ErrnoException).code === 'EPERM';
    }
    const stat = readStat(pid);
    return !stat || !hasEnded(stat);
  },

  stopTree: stop,

  async stopLeftovers(pid: number): Promise<void> {
    await stop(pid);
    started.delete(pid);
  },
};

/** Next to this file when running the build or the package; from the sources, the copy in `dist`. */
function sentinelScript(): string {
  const beside = fileURLToPath(new URL(`./${SENTINEL_FILE}`, import.meta.url));
  if (existsSync(beside)) return beside;
  const built = beside.replace('/src/platform/linux/', '/dist/platform/linux/');
  if (existsSync(built)) return built;
  throw new Error(`The child guard script is missing (${beside}). Run "pnpm build".`);
}

/** When this process ends for any reason, the system closes the pipe and the sentinel sees its end at once. */
async function startSentinel(): Promise<ChildGuard> {
  const child = spawn(process.execPath, [sentinelScript()], {
    detached: true,
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  await new Promise<void>((resolvePromise, reject) => {
    child.once('error', reject);
    child.once('spawn', resolvePromise);
  });
  child.unref();
  const { stdin } = child;
  stdin.on('error', () => {});
  // Do not let the pipe keep the gateway's event loop alive.
  (stdin as unknown as { unref?: () => void }).unref?.();
  const send = (line: string) => {
    if (!stdin.destroyed) stdin.write(`${line}\n`);
  };
  return {
    pid: child.pid,
    // Read here rather than taken from the caller: the start in clock ticks, not a time of day.
    track: (pid) => send(`track ${pid} ${started.get(pid) ?? readStat(pid)?.startTicks ?? '-'}`),
    untrack: (pid) => send(`untrack ${pid}`),
    release: () =>
      new Promise<void>((resolvePromise) => {
        if (stdin.destroyed) return resolvePromise();
        stdin.end('clean\n', () => resolvePromise());
      }),
  };
}

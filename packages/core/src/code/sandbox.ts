// The code-mode sandbox, main-thread side (Sprint 9, decision record D-099). Each script runs in a
// worker thread (so a script spinning in a loop never blocks the gateway's event loop), in a fresh
// QuickJS context. Host functions are messages: the worker asks, this side runs the host handler
// (the meta-tool functions, with the `execute` call's own caller) and answers. The time limit is
// enforced inside QuickJS (the interrupt checks the deadline and a shared stop flag) and, as a
// backstop, by terminating the worker. At most 4 scripts run at once; a fifth waits up to 10
// seconds for a slot. The worker gets no environment, secret, manager, index or config.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { CODE_MODE_LIMITS } from '@mcpier/shared';
import type { HostAnswerMessage, RunMessage, WorkerMessage } from './sandbox-worker.js';

/** A host function's answer: a JSON value, or the ToolError the script sees. */
export type HostAnswer =
  { ok: true; value: unknown } | { ok: false; error: { name: string; code: string; message: string } };

/**
 * Runs one host call (`call`, `search`, `listServers`); `signal` aborts when the script stops,
 * which is at `deadline` (ms since the epoch) at the latest.
 */
export type HostHandler = (
  op: string,
  payload: Record<string, unknown>,
  signal: AbortSignal,
  deadline: number,
) => Promise<HostAnswer>;

export interface SandboxJob {
  source: string;
  filename: string;
  toolNames: string[];
  host: HostHandler;
  /** The client cancelled. */
  signal?: AbortSignal;
}

export type SandboxOutcome =
  | { kind: 'ok'; hasValue: boolean; value?: unknown }
  | { kind: 'error'; name: string; message: string; stack?: string }
  | { kind: 'timeout' }
  | { kind: 'memory' }
  | { kind: 'cancelled' }
  | { kind: 'busy' };

export interface SandboxResult {
  outcome: SandboxOutcome;
  /** Captured console lines (at most 200, each at most 2,000 characters). */
  logs: string[];
}

export interface SandboxOptions {
  timeoutMs?: number;
  memoryBytes?: number;
  maxConcurrent?: number;
  queueWaitMs?: number;
  /** How long after the deadline a worker that has not stopped is terminated. */
  backstopMs?: number;
  /** The worker script (tests point at the built copy). */
  workerScript?: string;
  /** Tests only: sees every message sent into a worker (the leak test checks none holds a secret). */
  probe?: (message: unknown) => void;
}

/** The worker script: beside this file in the build; the built copy when tests run the sources. */
export function sandboxWorkerScript(): string {
  const beside = fileURLToPath(new URL('./sandbox-worker.js', import.meta.url));
  if (existsSync(beside)) return beside;
  const built = beside.replace(/([\\/])src([\\/]code[\\/])/, '$1dist$2');
  if (existsSync(built)) return built;
  throw new Error(`The code-mode worker script is missing (${beside}). Run "pnpm build".`);
}

export class CodeSandbox {
  private readonly idle: Worker[] = [];
  private readonly all = new Set<Worker>();
  private active = 0;
  private readonly waiting: { enter: () => void; giveUp: () => void }[] = [];
  private closed = false;
  private readonly options: Required<Omit<SandboxOptions, 'workerScript' | 'probe'>> &
    Pick<SandboxOptions, 'workerScript' | 'probe'>;

  constructor(options: SandboxOptions = {}) {
    this.options = {
      timeoutMs: options.timeoutMs ?? CODE_MODE_LIMITS.timeoutMs,
      memoryBytes: options.memoryBytes ?? CODE_MODE_LIMITS.memoryBytes,
      maxConcurrent: options.maxConcurrent ?? CODE_MODE_LIMITS.concurrentScripts,
      queueWaitMs: options.queueWaitMs ?? CODE_MODE_LIMITS.queueWaitMs,
      backstopMs: options.backstopMs ?? 2_000,
      ...(options.workerScript ? { workerScript: options.workerScript } : {}),
      ...(options.probe ? { probe: options.probe } : {}),
    };
  }

  /** Scripts running now (tests). */
  get running(): number {
    return this.active;
  }

  private async acquire(signal?: AbortSignal): Promise<boolean> {
    if (this.active < this.options.maxConcurrent) {
      this.active++;
      return true;
    }
    return new Promise<boolean>((resolve) => {
      const enter = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', giveUp);
        this.active++;
        resolve(true);
      };
      const giveUp = () => {
        clearTimeout(timer);
        const index = this.waiting.findIndex((entry) => entry.enter === enter);
        if (index >= 0) this.waiting.splice(index, 1);
        resolve(false);
      };
      const timer = setTimeout(giveUp, this.options.queueWaitMs);
      signal?.addEventListener('abort', giveUp, { once: true });
      this.waiting.push({ enter, giveUp });
    });
  }

  private release(): void {
    this.active--;
    this.waiting.shift()?.enter();
  }

  private worker(): Worker {
    const reused = this.idle.pop();
    if (reused) {
      reused.ref();
      return reused;
    }
    const worker = new Worker(this.options.workerScript ?? sandboxWorkerScript(), {
      // Nothing of the gateway's environment reaches the sandbox's thread.
      env: {},
      stdout: true,
      stderr: true,
    });
    this.all.add(worker);
    worker.once('exit', () => {
      this.all.delete(worker);
      const index = this.idle.indexOf(worker);
      if (index >= 0) this.idle.splice(index, 1);
    });
    return worker;
  }

  async run(job: SandboxJob): Promise<SandboxResult> {
    if (this.closed)
      return { outcome: { kind: 'error', name: 'Error', message: 'MCPier is shutting down.' }, logs: [] };
    if (!(await this.acquire(job.signal))) {
      return { outcome: job.signal?.aborted ? { kind: 'cancelled' } : { kind: 'busy' }, logs: [] };
    }
    try {
      return await this.runInWorker(job);
    } finally {
      this.release();
    }
  }

  private runInWorker(job: SandboxJob): Promise<SandboxResult> {
    const worker = this.worker();
    const logs: string[] = [];
    const stop = new SharedArrayBuffer(4);
    const flag = new Int32Array(stop);
    const calls = new AbortController();
    const deadline = Date.now() + this.options.timeoutMs;
    let reason: 'timeout' | 'cancelled' | undefined;

    return new Promise<SandboxResult>((resolve) => {
      let settled = false;
      const halt = (why: 'timeout' | 'cancelled') => {
        reason ??= why;
        Atomics.store(flag, 0, 1);
        calls.abort();
      };
      const onAbort = () => halt('cancelled');
      const deadlineTimer = setTimeout(() => halt('timeout'), Math.max(0, deadline - Date.now()));
      // The backstop: a worker stuck past the deadline (or a cancel) is terminated.
      let backstop: NodeJS.Timeout | undefined;
      const armBackstop = () => {
        backstop ??= setTimeout(() => {
          void worker.terminate();
          done({ kind: reason ?? 'timeout' }, false);
        }, this.options.backstopMs);
      };
      const done = (outcome: SandboxOutcome, reusable: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(deadlineTimer);
        clearTimeout(backstop);
        job.signal?.removeEventListener('abort', onAbort);
        worker.off('message', onMessage);
        worker.off('error', onError);
        worker.off('exit', onExit);
        calls.abort();
        if (reusable && !this.closed) {
          worker.unref();
          this.idle.push(worker);
        } else {
          void worker.terminate();
        }
        resolve({ outcome, logs });
      };
      const onMessage = (message: WorkerMessage) => {
        if (message.type === 'log') {
          logs.push(message.line);
          return;
        }
        if (message.type === 'host') {
          let payload: Record<string, unknown>;
          try {
            payload = JSON.parse(message.payload) as Record<string, unknown>;
          } catch {
            payload = {};
          }
          void job
            .host(message.op, payload, calls.signal, deadline)
            .catch((error: unknown): HostAnswer => ({
              ok: false,
              error: {
                name: message.op,
                code: 'tool_error',
                message: (error as Error)?.message ?? String(error),
              },
            }))
            .then((answer) => {
              // Once the script is told to stop, its calls get no answer: it ends by the stop.
              if (settled || reason) return;
              let json: string;
              try {
                json = JSON.stringify(answer);
              } catch {
                json = JSON.stringify({
                  ok: false,
                  error: {
                    name: message.op,
                    code: 'tool_error',
                    message: 'The result cannot be turned into JSON.',
                  },
                });
              }
              const answerMessage: HostAnswerMessage = { type: 'answer', id: message.id, json };
              this.options.probe?.(answerMessage);
              worker.postMessage(answerMessage);
            });
          return;
        }
        // done. A script told to stop ends by that reason, whatever it was doing at the time.
        if (reason) {
          done({ kind: reason }, message.stopped !== 'memory');
        } else if (message.ok) {
          const value = JSON.parse(message.value ?? '{}') as { v?: unknown };
          done({ kind: 'ok', hasValue: 'v' in value, ...('v' in value ? { value: value.v } : {}) }, true);
        } else if (message.stopped === 'memory') {
          // A context stopped by the memory limit may leave the module's memory grown: a new worker.
          done({ kind: 'memory' }, false);
        } else if (message.stopped === 'interrupted') {
          done({ kind: reason ?? 'timeout' }, true);
        } else {
          done({ kind: 'error', ...message.error! }, true);
        }
      };
      const onError = (error: Error) =>
        done(
          { kind: 'error', name: 'InternalError', message: `The sandbox failed: ${error.message}` },
          false,
        );
      const onExit = () =>
        done(
          reason
            ? { kind: reason }
            : { kind: 'error', name: 'InternalError', message: 'The sandbox stopped.' },
          false,
        );

      worker.on('message', onMessage);
      worker.on('error', onError);
      worker.on('exit', onExit);
      if (job.signal?.aborted) onAbort();
      else job.signal?.addEventListener('abort', onAbort, { once: true });
      // The backstop starts when the script is told to stop.
      calls.signal.addEventListener('abort', () => !settled && armBackstop(), { once: true });
      const runMessage: RunMessage = {
        type: 'run',
        source: job.source,
        filename: job.filename,
        toolNames: job.toolNames,
        deadline,
        memoryBytes: this.options.memoryBytes,
        stop,
        logLines: CODE_MODE_LIMITS.logLines,
        logLineChars: CODE_MODE_LIMITS.logLineChars,
      };
      this.options.probe?.(runMessage);
      worker.postMessage(runMessage);
    });
  }

  /** Stops every worker (gateway shutdown). */
  async close(): Promise<void> {
    this.closed = true;
    for (const entry of [...this.waiting]) entry.giveUp();
    await Promise.all([...this.all].map((worker) => worker.terminate()));
    this.idle.length = 0;
  }
}

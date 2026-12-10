// The code-mode sandbox's worker thread (Sprint 9, decision record D-099). Runs one script at a
// time in QuickJS (compiled to WASM; the release-sync build), each in a fresh runtime and context
// with a 64 MB memory limit and an interrupt that stops it at the deadline or when the main thread
// raises the stop flag. The script reaches the outside world only through `__host`, a function
// that returns a promise and posts a message to the main thread, which runs the meta-tool
// functions. Nothing else is installed: no network, files, environment, timers or module loading.
// This thread holds no secret, manager, search index or config; it sees tool names and JSON only.
import { parentPort } from 'node:worker_threads';
import {
  newQuickJSWASMModuleFromVariant,
  type QuickJSContext,
  type QuickJSDeferredPromise,
  type QuickJSHandle,
  type QuickJSRuntime,
  type QuickJSWASMModule,
} from 'quickjs-emscripten-core';

/** main → worker: run a script. */
export interface RunMessage {
  type: 'run';
  /** JavaScript evaluating to a promise (see prepare.ts). */
  source: string;
  filename: string;
  /** The profile's tool names, for the `tools` object. */
  toolNames: string[];
  /** ms since the epoch. */
  deadline: number;
  memoryBytes: number;
  /** Int32 flag: 1 stops the script at its next instruction. */
  stop: SharedArrayBuffer;
  logLines: number;
  logLineChars: number;
}

/** main → worker: the answer to a host call (JSON text of `{ ok, value }` or `{ ok, error }`). */
export interface HostAnswerMessage {
  type: 'answer';
  id: number;
  json: string;
}

/** worker → main */
export type WorkerMessage =
  | { type: 'host'; id: number; op: string; payload: string }
  | { type: 'log'; line: string }
  | {
      type: 'done';
      /** `ok`: `value` is the JSON text of `{ v }` (or `{}` for no value). */
      ok: boolean;
      value?: string;
      error?: { name: string; message: string; stack?: string };
      /** The script stopped because of the interrupt or the memory limit. */
      stopped?: 'interrupted' | 'memory';
    };

// The script's world: `tools`, `mcp`, `console` and `ToolError`, built from `__host` and `__log`.
// Evaluated before the script under its own file name, so its frames are never the model's code.
const PRELUDE = `
"use strict";
class ToolError extends Error {
  constructor(name, code, message) {
    super(message);
    this.name = name;
    this.code = code;
  }
}
Object.defineProperty(ToolError.prototype, Symbol.toStringTag, { value: "ToolError" });
const host = globalThis.__host;
const log = globalThis.__log;
delete globalThis.__host;
delete globalThis.__log;
const ask = async (op, payload) => {
  const answer = JSON.parse(await host(op, JSON.stringify(payload === undefined ? {} : payload)));
  if (answer.ok) return answer.value;
  throw new ToolError(answer.error.name, answer.error.code, answer.error.message);
};
const call = (name, args, options) => {
  const account = options && typeof options === "object" && options.account !== undefined ? String(options.account) : undefined;
  return ask("call", { name: String(name), arguments: args === undefined ? {} : args, ...(account === undefined ? {} : { account }) });
};
const tools = Object.create(null);
for (const name of globalThis.__toolNames) tools[name] = (args, options) => call(name, args, options);
delete globalThis.__toolNames;
const show = (value) => {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.name + ": " + value.message;
  try {
    const text = JSON.stringify(value);
    return text === undefined ? String(value) : text;
  } catch {
    return String(value);
  }
};
const line = (level) => (...args) => log(level, args.map(show).join(" "));
globalThis.ToolError = ToolError;
globalThis.tools = Object.freeze(tools);
globalThis.mcp = Object.freeze({
  call,
  search: (query, options) => ask("search", { ...(options || {}), query: String(query === undefined ? "" : query) }),
  listServers: () => ask("listServers", {}),
});
globalThis.console = Object.freeze({ log: line("log"), info: line("info"), warn: line("warn"), error: line("error") });
globalThis.__encode = (value) => JSON.stringify(value === undefined ? {} : { v: value });
`;

let module: QuickJSWASMModule | undefined;
const port = parentPort!;
let current: { answer: (message: HostAnswerMessage) => void } | undefined;

port.on('message', (message: RunMessage | HostAnswerMessage) => {
  if (message.type === 'run') void run(message);
  else current?.answer(message);
});

function post(message: WorkerMessage): void {
  port.postMessage(message);
}

async function run(job: RunMessage): Promise<void> {
  // The variant loads its .wasm beside its own module, so the package stays external (not bundled).
  module ??= await newQuickJSWASMModuleFromVariant(import('@jitl/quickjs-wasmfile-release-sync'));
  const stop = new Int32Array(job.stop);
  const runtime: QuickJSRuntime = module.newRuntime();
  runtime.setMemoryLimit(job.memoryBytes);
  runtime.setMaxStackSize(1024 * 1024);
  runtime.setInterruptHandler(() => Atomics.load(stop, 0) === 1 || Date.now() > job.deadline);
  const ctx: QuickJSContext = runtime.newContext();
  const pending = new Map<number, QuickJSDeferredPromise>();
  let nextId = 0;
  let logged = 0;
  let wake: (() => void) | undefined;

  current = {
    answer(message) {
      const deferred = pending.get(message.id);
      if (!deferred) return;
      pending.delete(message.id);
      const text = ctx.newString(message.json);
      deferred.resolve(text);
      text.dispose();
      wake?.();
    },
  };

  const hostFn = ctx.newFunction('__host', (opHandle, payloadHandle) => {
    const deferred = ctx.newPromise();
    const id = nextId++;
    pending.set(id, deferred);
    post({ type: 'host', id, op: ctx.getString(opHandle), payload: ctx.getString(payloadHandle) });
    return deferred.handle;
  });
  const logFn = ctx.newFunction('__log', (levelHandle, textHandle) => {
    if (logged >= job.logLines) return;
    logged++;
    const text = ctx.getString(textHandle);
    const cut = text.length > job.logLineChars ? `${text.slice(0, job.logLineChars)}…` : text;
    post({ type: 'log', line: `[${ctx.getString(levelHandle)}] ${cut}` });
  });
  ctx.setProp(ctx.global, '__host', hostFn);
  ctx.setProp(ctx.global, '__log', logFn);
  hostFn.dispose();
  logFn.dispose();
  const names = ctx.newArray();
  job.toolNames.forEach((name, index) => {
    const handle = ctx.newString(name);
    ctx.setProp(names, index, handle);
    handle.dispose();
  });
  ctx.setProp(ctx.global, '__toolNames', names);
  names.dispose();

  const finish = (message: Extract<WorkerMessage, { type: 'done' }>) => {
    current = undefined;
    for (const deferred of pending.values()) deferred.dispose();
    pending.clear();
    try {
      ctx.dispose();
      runtime.dispose();
    } catch {
      // A context stopped by the memory limit may hold leaked handles; the worker is replaced.
    }
    post(message);
  };
  const failure = (handle: QuickJSHandle): Extract<WorkerMessage, { type: 'done' }> => {
    const dumped = ctx.dump(handle) as { name?: unknown; message?: unknown; stack?: unknown } | unknown;
    const error =
      typeof dumped === 'object' && dumped !== null
        ? (dumped as { name?: unknown; message?: unknown; stack?: unknown })
        : { name: 'Error', message: String(dumped) };
    const name = typeof error.name === 'string' ? error.name : 'Error';
    const messageText = typeof error.message === 'string' ? error.message : String(error.message ?? dumped);
    const stopped =
      name === 'InternalError' && messageText === 'interrupted'
        ? 'interrupted'
        : name === 'InternalError' && messageText === 'out of memory'
          ? 'memory'
          : undefined;
    return {
      type: 'done',
      ok: false,
      error: {
        name,
        message: messageText,
        ...(typeof error.stack === 'string' ? { stack: error.stack } : {}),
      },
      ...(stopped ? { stopped } : {}),
    };
  };

  try {
    const prelude = ctx.evalCode(PRELUDE, 'mcpier-prelude.js');
    if (prelude.error) {
      const message = failure(prelude.error);
      prelude.error.dispose();
      finish(message);
      return;
    }
    prelude.value.dispose();

    const evaluated = ctx.evalCode(`${job.source}.then(globalThis.__encode)`, job.filename);
    if (evaluated.error) {
      const message = failure(evaluated.error);
      evaluated.error.dispose();
      finish(message);
      return;
    }
    const promise = evaluated.value;
    for (;;) {
      const jobs = runtime.executePendingJobs();
      if (jobs.error) {
        // An error thrown by a job (the interrupt, the memory limit) outside the script's promise.
        const message = failure(jobs.error);
        jobs.error.dispose();
        promise.dispose();
        finish(message);
        return;
      }
      const state = ctx.getPromiseState(promise);
      if (state.type === 'fulfilled') {
        const value = ctx.getString(state.value);
        state.value.dispose();
        promise.dispose();
        finish({ type: 'done', ok: true, value });
        return;
      }
      if (state.type === 'rejected') {
        const message = failure(state.error);
        state.error.dispose();
        promise.dispose();
        finish(message);
        return;
      }
      // Waiting for a host answer, the deadline or the stop flag.
      if (Atomics.load(stop, 0) === 1 || Date.now() > job.deadline) {
        promise.dispose();
        finish({
          type: 'done',
          ok: false,
          error: { name: 'InternalError', message: 'interrupted' },
          stopped: 'interrupted',
        });
        return;
      }
      await new Promise<void>((resolve) => {
        wake = resolve;
        const timer = setTimeout(resolve, 50);
        timer.unref?.();
      });
      wake = undefined;
    }
  } catch (error) {
    finish({
      type: 'done',
      ok: false,
      error: { name: 'InternalError', message: (error as Error)?.message ?? String(error) },
    });
  }
}

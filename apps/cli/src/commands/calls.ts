// `mcpier calls export` (change 041): the call log, or the search log, as a JSON or CSV file. The file is
// written as it arrives, under another name until it is whole.
import { randomBytes } from 'node:crypto';
import { createWriteStream, existsSync, renameSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import {
  CALL_EXPORT_FORMATS,
  CALL_LOG_PATHS,
  CALL_OUTCOME_NAMES,
  callExportFileName,
  SEARCH_FOLLOWUPS,
  type CallExportFormat,
} from '@mcpier/shared';
import { connectApi } from '../api.js';
import { CliError } from '../errors.js';

export interface CallsExportOptions {
  format?: string;
  searches?: boolean;
  bodies?: boolean;
  since?: string;
  until?: string;
  server?: string;
  client?: string;
  tool?: string;
  outcome?: string;
  profile?: string;
  force?: boolean;
}

const UNIT_MS = { m: 60_000, h: 3_600_000, d: 86_400_000 } as const;

/**
 * `7d`, `24h` and `30m` count back from now. A day alone is the whole day here, so it begins or, for
 * `--until`, ends at midnight of this computer's time. Anything else is a time such as 2026-12-28T09:00.
 */
export function timeOption(text: string, option: string, now = Date.now()): string {
  const back = /^(\d+)([mhd])$/.exec(text);
  const day = /^\d{4}-\d\d-\d\d$/.test(text);
  const ms = back
    ? now - Number(back[1]) * UNIT_MS[back[2] as keyof typeof UNIT_MS]
    : // Without a time JavaScript would take the day for one in UTC.
      Date.parse(day ? `${text}T${option === '--until' ? '23:59:59.999' : '00:00:00'}` : text);
  const time = new Date(ms);
  if (Number.isNaN(time.getTime())) {
    throw new CliError(`${option} is not a time: "${text}".`, {
      hint: 'Give a time such as 2026-12-28 or 2026-12-28T09:00, or how far back: 30m, 24h, 7d.',
    });
  }
  return time.toISOString();
}

function oneOf(value: string | undefined, allowed: readonly string[], option: string): void {
  if (value !== undefined && !allowed.includes(value))
    throw new CliError(`${option} must be one of: ${allowed.join(', ')}.`);
}

export async function callsExport(file: string | undefined, options: CallsExportOptions): Promise<number> {
  const format = options.format ?? (file?.toLowerCase().endsWith('.csv') ? 'csv' : 'json');
  oneOf(format, CALL_EXPORT_FORMATS, '--format');
  oneOf(options.outcome, options.searches ? SEARCH_FOLLOWUPS : CALL_OUTCOME_NAMES, '--outcome');
  if (options.searches) {
    for (const [name, value] of Object.entries({
      bodies: options.bodies,
      server: options.server,
      tool: options.tool,
    })) {
      if (value !== undefined) throw new CliError(`--${name} is for calls, not for --searches.`);
    }
  }
  const what = options.searches ? 'searches' : 'calls';
  const toOutput = file === '-';
  const target = resolve(file ?? callExportFileName(what, format as CallExportFormat));
  if (!toOutput && existsSync(target) && !options.force) {
    throw new CliError(`${target} already exists; nothing was written.`, {
      hint: 'Give another file name, or add --force to replace it.',
    });
  }
  const params = new URLSearchParams({ format });
  if (options.bodies) params.set('bodies', 'true');
  if (options.since) params.set('from', timeOption(options.since, '--since'));
  if (options.until) params.set('to', timeOption(options.until, '--until'));
  for (const name of ['server', 'client', 'tool', 'outcome', 'profile'] as const) {
    const value = options[name];
    if (value) params.set(name, value);
  }
  const api = await connectApi();
  const stop = new AbortController();
  const path = options.searches ? CALL_LOG_PATHS.exportSearches : CALL_LOG_PATHS.exportCalls;
  const answer = await api.stream(`${path}?${params}`, stop.signal);
  const body = Readable.fromWeb(answer.body as ReadableStream<Uint8Array>);
  if (toOutput) {
    try {
      await pipeline(body, process.stdout, { end: false });
    } catch (error) {
      // `| head` closes the pipe when it has enough (Windows calls that EOF).
      if (!['EPIPE', 'EOF'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
    }
    return 0;
  }
  const part = `${target}.${randomBytes(4).toString('hex')}.part`;
  // Ctrl+C leaves nothing behind either.
  const interrupted = () => stop.abort();
  process.once('SIGINT', interrupted);
  try {
    await pipeline(body, createWriteStream(part, { flags: 'wx' }), { signal: stop.signal });
    if (existsSync(target) && !options.force) throw new Error(`${target} was made meanwhile`);
    renameSync(part, target);
  } catch (error) {
    rmSync(part, { force: true });
    throw new CliError(`The export was not finished; nothing was written: ${(error as Error).message}`);
  } finally {
    process.off('SIGINT', interrupted);
  }
  console.log(`Saved the ${what} to ${target}.`);
  if (options.bodies) console.log('It holds arguments and results, which can be private.');
  return 0;
}

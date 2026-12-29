// The update notice (Sprint 8, decision record D-091). The gateway, never the dashboard (whose
// CSP stays as it is), asks the npm registry for MCPier's versions at start when the last check
// is more than 24 hours old, then every 24 hours. A plain GET with a 5-second limit and only a
// `MCPier/<version>` user agent and `accept`: no cookies, no token, nothing that identifies the
// machine or the user. The registry address is fixed (never read from .npmrc, which can hold a
// token). A 404 (not published yet), a network error, a timeout or an unusable answer is silent:
// no notice, one line in the gateway log. Installing one is `self-update.ts`, and only when asked.
import { EventEmitter } from 'node:events';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { PACKAGE_NAME, updateCommand, type InstallMode, type UpdateStatus } from '@mcpier/shared';
import type { Logger } from './logger.js';

export const UPDATE_REGISTRY_URL = `https://registry.npmjs.org/${PACKAGE_NAME}`;
export const UPDATE_INTERVAL_MS = 24 * 60 * 60_000;
export const UPDATE_TIMEOUT_MS = 5_000;
/** The registry's short form of a package document: dist-tags and the version list. */
const ABBREVIATED = 'application/vnd.npm.install-v1+json';
/** Largest answer read (a few versions are a few kilobytes). */
const MAX_BODY_BYTES = 2 * 1024 * 1024;

/**
 * What is kept in the data directory between runs (`update-check.json`). The file names the
 * package it was checked for (`package`, since 1.3.0): a file without it, or for another name,
 * was written for the 1.2.0 package `mcpier` (another project's versions on npm), and is ignored
 * as a whole.
 */
export interface StoredUpdateState {
  /** The newest version found at the last successful check. */
  latest?: string;
  /** When the last check ran, successful or not (ISO 8601). */
  checkedAt?: string;
  /** A version the user dismissed in the dashboard header. */
  dismissed?: string;
}

export interface FetchedAnswer {
  status: number;
  body: string;
}

/**
 * The one way the checker reaches the network: a GET of `url` with exactly `headers`, given up
 * after `timeoutMs`. Tests inject their own, or point the default at a fixture registry.
 */
export type UpdateFetcher = (
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
) => Promise<FetchedAnswer>;

/** node:http(s) directly, so no header is added that was not asked for. */
export const defaultUpdateFetcher: UpdateFetcher = (url, headers, timeoutMs) =>
  new Promise((resolve, reject) => {
    const target = new URL(url);
    const send = target.protocol === 'https:' ? httpsRequest : httpRequest;
    const req = send(target, { method: 'GET', headers, agent: false, timeout: timeoutMs }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          req.destroy(new Error('the answer is too large'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () =>
        resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }),
      );
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error(`no answer within ${timeoutMs / 1000} seconds`)));
    req.on('error', reject);
    req.end();
  });

// ---- versions

interface Version {
  major: number;
  minor: number;
  patch: number;
  pre: string[];
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseVersion(text: string): Version | undefined {
  const match = SEMVER.exec(text.trim());
  if (!match) return undefined;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    pre: match[4] ? match[4].split('.') : [],
  };
}

/** Semantic version order (pre-releases before their release; identifiers compared per rule). */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return 0;
  for (const key of ['major', 'minor', 'patch'] as const) if (x[key] !== y[key]) return x[key] - y[key];
  if (x.pre.length === 0 || y.pre.length === 0) return y.pre.length - x.pre.length;
  for (let index = 0; index < Math.max(x.pre.length, y.pre.length); index++) {
    const p = x.pre[index];
    const q = y.pre[index];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    const pn = /^\d+$/.test(p);
    const qn = /^\d+$/.test(q);
    if (pn && qn && Number(p) !== Number(q)) return Number(p) - Number(q);
    if (pn !== qn) return pn ? -1 : 1;
    if (p !== q) return p < q ? -1 : 1;
  }
  return 0;
}

const isPrerelease = (version: string) => (parseVersion(version)?.pre.length ?? 0) > 0;

/**
 * The newest version worth telling the user about: stable versions only, unless MCPier itself
 * runs a pre-release (then pre-releases count too). Undefined when nothing is newer.
 */
export function newestVersion(versions: readonly string[], current: string): string | undefined {
  const allowPre = isPrerelease(current);
  const candidates = versions.filter(
    (version) => parseVersion(version) && (allowPre || !isPrerelease(version)),
  );
  const newest = candidates.sort(compareVersions).at(-1);
  return newest && compareVersions(newest, current) > 0 ? newest : undefined;
}

/** The versions a registry answer names; throws when it is not one. */
function versionsOf(body: string): string[] {
  const document = JSON.parse(body) as { versions?: unknown; 'dist-tags'?: unknown };
  if (typeof document !== 'object' || document === null) throw new Error('not a package document');
  const versions =
    document.versions && typeof document.versions === 'object' ? Object.keys(document.versions) : [];
  const tags =
    document['dist-tags'] && typeof document['dist-tags'] === 'object'
      ? Object.values(document['dist-tags'] as Record<string, unknown>).filter(
          (tag): tag is string => typeof tag === 'string',
        )
      : [];
  const all = [...new Set([...versions, ...tags])].filter((version) => parseVersion(version));
  if (all.length === 0) throw new Error('the answer names no version');
  return all;
}

// ---- the checker

export interface UpdateCheckerOptions {
  /** `update-check.json` in the data directory. */
  file: string;
  /** The running version. */
  version: string;
  mode: InstallMode;
  /** Whether checks are on (`settings.updateCheck`, on unless false). Read at every check. */
  enabled: () => boolean;
  logger: Logger;
  fetcher?: UpdateFetcher;
  registryUrl?: string;
  now?: () => number;
  /** What else the status says: whether and how far MCPier updates itself (`SelfUpdate`). */
  install?: () => Pick<UpdateStatus, 'install' | 'last'>;
  /** Why checks cannot run at all here (shown with the status; `enabled` is then false). */
  unavailable?: string;
  /** Timers (tests drive the schedule). */
  timers?: { set: (run: () => void, ms: number) => unknown; clear: (handle: unknown) => void };
}

export function readUpdateState(file: string, packageName: string = PACKAGE_NAME): StoredUpdateState {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    // Checked for another package name (or before the name was recorded): nothing in it applies.
    if (value.package !== packageName) return {};
    const text = (key: string) => (typeof value[key] === 'string' ? (value[key] as string) : undefined);
    return {
      ...(text('latest') ? { latest: text('latest') } : {}),
      ...(text('checkedAt') ? { checkedAt: text('checkedAt') } : {}),
      ...(text('dismissed') ? { dismissed: text('dismissed') } : {}),
    };
  } catch {
    return {};
  }
}

/** What the dashboard, the CLI and doctor show, from the stored state and the running version. */
export function updateStatus(
  stored: StoredUpdateState,
  options: { version: string; mode: InstallMode; enabled: boolean },
): UpdateStatus {
  const latest = stored.latest;
  const available = Boolean(latest && newestVersion([latest], options.version));
  return {
    enabled: options.enabled,
    current: options.version,
    mode: options.mode,
    ...(latest ? { latest } : {}),
    ...(stored.checkedAt ? { checkedAt: stored.checkedAt } : {}),
    ...(stored.dismissed ? { dismissed: stored.dismissed } : {}),
    available,
    notice: available && stored.dismissed !== latest,
    command: updateCommand(options.mode),
  };
}

export class UpdateChecker extends EventEmitter<{ changed: [UpdateStatus] }> {
  private state: StoredUpdateState;
  private timer: unknown;
  private running: Promise<UpdateStatus> | undefined;
  private closed = false;
  private readonly now: () => number;
  private readonly fetcher: UpdateFetcher;
  private readonly timers: NonNullable<UpdateCheckerOptions['timers']>;

  constructor(private readonly options: UpdateCheckerOptions) {
    super();
    this.state = readUpdateState(options.file);
    this.now = options.now ?? Date.now;
    this.fetcher = options.fetcher ?? defaultUpdateFetcher;
    this.timers = options.timers ?? {
      set: (run, ms) => {
        const handle = setTimeout(run, ms);
        handle.unref();
        return handle;
      },
      clear: (handle) => clearTimeout(handle as NodeJS.Timeout),
    };
  }

  status(): UpdateStatus {
    const status = {
      ...updateStatus(this.state, {
        version: this.options.version,
        mode: this.options.mode,
        enabled: this.options.unavailable === undefined && this.options.enabled(),
      }),
      ...this.options.install?.(),
    };
    return this.options.unavailable ? { ...status, note: this.options.unavailable } : status;
  }

  /** At start: a check now when the last one is more than 24 hours old, then every 24 hours. */
  start(): void {
    this.schedule();
  }

  private schedule(): void {
    if (this.closed) return;
    this.timers.clear(this.timer);
    const last = this.state.checkedAt ? Date.parse(this.state.checkedAt) : Number.NaN;
    const due = Number.isFinite(last) ? Math.max(0, last + UPDATE_INTERVAL_MS - this.now()) : 0;
    this.timer = this.timers.set(() => {
      void this.check('schedule').finally(() => this.schedule());
    }, due);
  }

  /**
   * Asks the registry now (the schedule, or "Check now"). Turned off, it makes no request at all.
   * Concurrent callers share one request.
   */
  check(reason: 'schedule' | 'manual' = 'manual'): Promise<UpdateStatus> {
    if (this.options.unavailable !== undefined || !this.options.enabled() || this.closed) {
      return Promise.resolve(this.status());
    }
    this.running ??= this.run(reason).finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async run(reason: string): Promise<UpdateStatus> {
    const checkedAt = new Date(this.now()).toISOString();
    let latest = this.state.latest;
    try {
      const answer = await this.fetcher(
        this.options.registryUrl ?? UPDATE_REGISTRY_URL,
        { 'user-agent': `MCPier/${this.options.version}`, accept: ABBREVIATED },
        UPDATE_TIMEOUT_MS,
      );
      if (answer.status === 404) {
        this.options.logger.info({ reason }, 'Update check: the package is not on the npm registry yet');
      } else if (answer.status !== 200) {
        this.options.logger.info(
          { reason, status: answer.status },
          'Update check: the registry did not answer',
        );
      } else {
        // Of everything the registry knows, the newest this version should hear about (or itself).
        latest = newestVersion(versionsOf(answer.body), this.options.version) ?? this.options.version;
        this.options.logger.info({ reason, latest }, 'Update check done');
      }
    } catch (error) {
      this.options.logger.info(
        { reason, err: { message: (error as Error)?.message ?? String(error) } },
        'Update check failed',
      );
    }
    this.save({ ...this.state, ...(latest ? { latest } : {}), checkedAt });
    const status = this.status();
    this.emit('changed', status);
    return status;
  }

  /** The dashboard header's dismissal, per version. */
  dismiss(version: string): UpdateStatus {
    this.save({ ...this.state, dismissed: version });
    const status = this.status();
    this.emit('changed', status);
    return status;
  }

  /** The setting changed: a check may be due (on), or nothing more happens (off). */
  settingsChanged(): void {
    this.schedule();
    this.emit('changed', this.status());
  }

  private save(state: StoredUpdateState): void {
    this.state = state;
    try {
      // Written whole, then renamed over the old file.
      const temp = `${this.options.file}.${process.pid}.tmp`;
      writeFileSync(temp, `${JSON.stringify({ package: PACKAGE_NAME, ...state }, null, 2)}\n`);
      renameSync(temp, this.options.file);
    } catch (error) {
      this.options.logger.warn(
        { err: { message: (error as Error).message } },
        'Could not save the update check',
      );
    }
  }

  close(): void {
    this.closed = true;
    this.timers.clear(this.timer);
  }
}

// Browser sign-in sessions (Sprint 9, decision record D-094). Each browser signed in through the
// hand-off gets its own session: a random token in an HTTP-only cookie, of which the gateway keeps
// only the SHA-256 hash, in `sessions.json` in the data directory (restricted like `admin-token`).
// A session lasts 30 days after its last use (sliding), survives gateway restarts and upgrades, and
// can be signed out on its own. The admin token stays the CLI's credential and never reaches a
// cookie. Session tokens, like the admin token, are never logged, recorded or sent in an event.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { promises as fs, readFileSync, renameSync, rmSync } from 'node:fs';
import { SESSION_IDLE_DAYS, SESSION_LIMIT, type BrowserSessionInfo } from '@mcpier/shared';
import type { Logger } from './logger.js';
import type { FileSecurity } from './platform/index.js';

const DAY_MS = 86_400_000;
/** A used session's record is written (and its cookie sent again) at most this often. */
export const SESSION_TOUCH_INTERVAL_MS = 3_600_000;
/** The cookie's `Max-Age`, in seconds. */
export const SESSION_MAX_AGE_SECONDS = SESSION_IDLE_DAYS * 86_400;

/** One stored session. Never the token itself. */
export interface SessionRecord {
  /** A short public id (random, not derived from the token): what lists and revokes use. */
  id: string;
  /** SHA-256 of the token, hex. */
  hash: string;
  /** ISO 8601. */
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  /** The host name (with port) it was issued for: `127.0.0.1:47800`. */
  host: string;
  /** From the User-Agent: "Edge on Windows", or "Browser". */
  label: string;
}

interface SessionFile {
  format: 'mcpier-sessions';
  version: 1;
  sessions: SessionRecord[];
}

export interface BrowserSessionsOptions {
  /** `sessions.json` in the data directory. */
  file: string;
  /** Restricts each new file to the current user before anything is written into it. */
  files: Pick<FileSecurity, 'restrictToCurrentUser'>;
  logger: Logger;
  now?: () => number;
  /** How often a used session is written (default one hour). */
  touchIntervalMs?: number;
}

const hashOf = (token: string) => createHash('sha256').update(token, 'utf8').digest('hex');

/** What a session token looks like: 32 random bytes, base64url (43 characters). */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

/** A short label for a session from its User-Agent: browser and system, or "Browser". */
export function sessionLabel(userAgent: string | undefined): string {
  const ua = userAgent ?? '';
  const browser = /\bEdg(e|A|iOS)?\//.test(ua)
    ? 'Edge'
    : /\bOPR\/|\bOpera\b/.test(ua)
      ? 'Opera'
      : /\bFirefox\/|\bFxiOS\//.test(ua)
        ? 'Firefox'
        : /\bChrome\/|\bCriOS\//.test(ua)
          ? 'Chrome'
          : /\bVersion\/[\d.]+.*\bSafari\//.test(ua)
            ? 'Safari'
            : undefined;
  const system = /Windows NT/.test(ua)
    ? 'Windows'
    : /iPhone|iPad|iPod/.test(ua)
      ? 'iOS'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : undefined;
  if (!browser) return 'Browser';
  return system ? `${browser} on ${system}` : browser;
}

function isRecord(value: unknown): value is SessionRecord {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    ['id', 'hash', 'createdAt', 'lastUsedAt', 'expiresAt', 'host', 'label'].every(
      (key) => typeof record[key] === 'string',
    ) && /^[0-9a-f]{64}$/.test(record.hash as string)
  );
}

/**
 * The session store. A lookup compares the hash of the presented token with every stored hash in
 * constant time. A used session slides its expiry 30 days ahead, written at most once an hour per
 * session, so a busy dashboard does not write on every request. At most 20 sessions exist: a 21st
 * replaces the one used longest ago. Expired sessions are removed at start and once a day.
 */
export class BrowserSessions extends EventEmitter<{ changed: [{ ids: string[]; removed: string[] }] }> {
  private sessions: SessionRecord[];
  private writing: Promise<void> = Promise.resolve();
  private sweeper: NodeJS.Timeout | undefined;
  private readonly now: () => number;
  private touchIntervalMs: number;

  constructor(private readonly options: BrowserSessionsOptions) {
    super();
    this.setMaxListeners(100);
    this.now = options.now ?? Date.now;
    this.touchIntervalMs = options.touchIntervalMs ?? SESSION_TOUCH_INTERVAL_MS;
    this.sessions = this.read();
    if (this.dropExpired().length > 0) this.save();
  }

  private read(): SessionRecord[] {
    let text: string;
    try {
      text = readFileSync(this.options.file, 'utf8');
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') this.options.logger.warn({ code }, 'Could not read sessions.json');
      return [];
    }
    try {
      const parsed = JSON.parse(text) as Partial<SessionFile>;
      const sessions = Array.isArray(parsed.sessions) ? parsed.sessions.filter(isRecord) : [];
      return sessions.slice(-SESSION_LIMIT);
    } catch {
      // Unusable: every browser signs in again; the file is replaced at the next write.
      this.options.logger.warn('sessions.json is not valid JSON; every browser signs in again');
      return [];
    }
  }

  /** Writes the whole list to a new restricted file and renames it into place, one write at a time. */
  private save(): void {
    const snapshot: SessionFile = { format: 'mcpier-sessions', version: 1, sessions: [...this.sessions] };
    this.writing = this.writing
      .then(() => this.write(snapshot))
      .catch((error: unknown) =>
        this.options.logger.warn(
          { err: { message: (error as Error)?.message ?? String(error) } },
          'Could not save sessions.json',
        ),
      );
  }

  private async write(snapshot: SessionFile): Promise<void> {
    const temp = `${this.options.file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    try {
      // Created empty and restricted to the current user before any hash is written into it.
      await (await fs.open(temp, 'wx')).close();
      await this.options.files.restrictToCurrentUser(temp, 'file');
      await fs.writeFile(temp, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
      for (let attempt = 0; ; attempt++) {
        try {
          renameSync(temp, this.options.file);
          return;
        } catch (error) {
          if (attempt >= 5 || (error as NodeJS.ErrnoException).code !== 'EPERM') throw error;
          await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1)));
        }
      }
    } finally {
      rmSync(temp, { force: true });
    }
  }

  /** Resolves when every write so far is on disk (tests, shutdown). */
  flush(): Promise<void> {
    return this.writing;
  }

  private announce(removed: string[] = []): void {
    this.emit('changed', { ids: this.sessions.map((session) => session.id), removed });
  }

  private dropExpired(): string[] {
    const now = this.now();
    const removed = this.sessions
      .filter((session) => Date.parse(session.expiresAt) <= now)
      .map((session) => session.id);
    if (removed.length > 0) this.sessions = this.sessions.filter((session) => !removed.includes(session.id));
    return removed;
  }

  /** Every live session, oldest first (copies). */
  list(): SessionRecord[] {
    const now = this.now();
    return this.sessions
      .filter((session) => Date.parse(session.expiresAt) > now)
      .map((session) => ({ ...session }));
  }

  /**
   * The live session a cookie value belongs to, or undefined (unknown, expired, revoked or not
   * a token at all). Every stored hash is compared in constant time, with no early exit.
   */
  find(token: unknown): SessionRecord | undefined {
    if (typeof token !== 'string' || !TOKEN_SHAPE.test(token)) return undefined;
    const presented = Buffer.from(hashOf(token), 'hex');
    let found: SessionRecord | undefined;
    for (const session of this.sessions) {
      if (timingSafeEqual(presented, Buffer.from(session.hash, 'hex'))) found = session;
    }
    if (!found || Date.parse(found.expiresAt) <= this.now()) return undefined;
    return { ...found };
  }

  private stamp(session: SessionRecord): void {
    const now = this.now();
    session.lastUsedAt = new Date(now).toISOString();
    session.expiresAt = new Date(now + SESSION_IDLE_DAYS * DAY_MS).toISOString();
  }

  /** A new session for a browser on `host`. The token goes in its cookie and nowhere else. */
  create(host: string, userAgent: string | undefined): { token: string; session: SessionRecord } {
    const removed = this.dropExpired();
    while (this.sessions.length >= SESSION_LIMIT) {
      const oldest = [...this.sessions].sort(
        (a, b) => Date.parse(a.lastUsedAt) - Date.parse(b.lastUsedAt),
      )[0]!;
      this.sessions = this.sessions.filter((session) => session !== oldest);
      removed.push(oldest.id);
    }
    const token = randomBytes(32).toString('base64url');
    const created = new Date(this.now()).toISOString();
    const session: SessionRecord = {
      id: randomBytes(6).toString('hex'),
      hash: hashOf(token),
      createdAt: created,
      lastUsedAt: created,
      expiresAt: created,
      host,
      label: sessionLabel(userAgent),
    };
    this.stamp(session);
    this.sessions.push(session);
    this.save();
    this.announce(removed);
    return { token, session: { ...session } };
  }

  /**
   * A signed-in request: slides the expiry 30 days ahead, at most once an hour per session.
   * True when it did (the caller then sends the cookie again with a fresh `Max-Age`).
   */
  touch(session: Pick<SessionRecord, 'id'>): boolean {
    const live = this.sessions.find((entry) => entry.id === session.id);
    if (!live || this.now() - Date.parse(live.lastUsedAt) < this.touchIntervalMs) return false;
    this.stamp(live);
    this.save();
    return true;
  }

  /** The hand-off for a browser already signed in on the same host: the same session, renewed. */
  renew(session: Pick<SessionRecord, 'id'>): SessionRecord | undefined {
    const live = this.sessions.find((entry) => entry.id === session.id);
    if (!live) return undefined;
    this.stamp(live);
    this.save();
    return { ...live };
  }

  /** Signs one session out. False when there is none with that id. */
  revoke(id: string): boolean {
    const before = this.sessions.length;
    this.sessions = this.sessions.filter((session) => session.id !== id);
    if (this.sessions.length === before) return false;
    this.save();
    this.announce([id]);
    return true;
  }

  /** Signs every session out except `keep` (the caller's own); answers the ids removed. */
  revokeAll(keep?: string): string[] {
    const removed = this.sessions.filter((session) => session.id !== keep).map((session) => session.id);
    if (removed.length === 0) return [];
    this.sessions = this.sessions.filter((session) => session.id === keep);
    this.save();
    this.announce(removed);
    return removed;
  }

  /** Removes expired sessions now (at start, then once a day). */
  purgeExpired(): string[] {
    const removed = this.dropExpired();
    if (removed.length > 0) {
      this.save();
      this.announce(removed);
    }
    return removed;
  }

  /** Purges expired sessions once a day. */
  startSweeps(intervalMs = DAY_MS): void {
    this.sweeper = setInterval(() => this.purgeExpired(), intervalMs);
    this.sweeper.unref();
  }

  /** Tests only: how often a used session is written. */
  setTouchIntervalForTests(ms: number): void {
    this.touchIntervalMs = ms;
  }

  async close(): Promise<void> {
    clearInterval(this.sweeper);
    await this.writing;
    this.removeAllListeners();
  }
}

/** The public view of a session: never its hash. */
export function sessionInfo(session: SessionRecord, current?: string): BrowserSessionInfo {
  return {
    id: session.id,
    label: session.label,
    host: session.host,
    createdAt: session.createdAt,
    lastUsedAt: session.lastUsedAt,
    expiresAt: session.expiresAt,
    current: session.id === current,
  };
}

// Approvals the user gives in the dashboard (calls from clients that cannot ask in the chat, and
// calls from scripts), and the tools they chose to always approve. Memory only: a restart forgets
// every pending request and every "always", so the gateway never runs a risky tool on an answer
// it cannot show the user again.
import { createHash, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  DEFAULT_ACCOUNT,
  DEFAULT_PROFILE,
  type AlwaysApproved,
  type ApprovalDecision,
  type PendingApproval,
} from '@mcpier/shared';

/** How long an unanswered request stays open, and how long an approval waits to be used. */
export const APPROVAL_TTL_MS = 10 * 60_000;
/** The most requests open at once; the oldest is dropped (denied) for a new one. */
export const APPROVAL_MAX_PENDING = 50;
const ARGUMENTS_SHOWN_CHARS = 2048;
/** The most approved rounds (see `grantRound`) kept at once; the oldest go first. */
const MAX_ROUNDS = 1000;

/** A stable hash of a call's arguments: keys sorted, so the same call hashes the same. */
export function argumentsHash(args: Record<string, unknown>): string {
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.keys(value as Record<string, unknown>)
          .sort()
          .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
      );
    return value;
  };
  return createHash('sha256')
    .update(JSON.stringify(canonical(args)))
    .digest('base64url')
    .slice(0, 22);
}

export type ApprovalAnswer = 'approved' | 'denied' | 'timeout';

interface Entry {
  info: PendingApproval;
  profile: string;
  argsHash: string;
  state: 'pending' | 'approved' | 'denied';
  waiters: Set<(answer: 'approved' | 'denied') => void>;
  expiresAt: number;
}

export interface ApprovalRequest {
  tool: string;
  server: string;
  profile?: string;
  /** The account the call uses, given for a server with more than one (absent: the server's own). */
  account?: string;
  client: { name?: string; version?: string };
  /** Already redacted. */
  arguments: Record<string, unknown>;
  argsHash: string;
  description?: string;
  destructive: boolean;
}

/** What "always" is kept under: an approval covers one profile, one tool and one account. */
const key = (profile: string | undefined, tool: string, account: string | undefined) =>
  [profile ?? DEFAULT_PROFILE, tool, account ?? DEFAULT_ACCOUNT].join('\u0000');

const sameAccount = (a: string | undefined, b: string | undefined) =>
  (a ?? DEFAULT_ACCOUNT) === (b ?? DEFAULT_ACCOUNT);

export class ApprovalService extends EventEmitter<{ changed: [pending: number] }> {
  private readonly entries = new Map<string, Entry>();
  private readonly always = new Map<string, AlwaysApproved>();
  /** Approved calls that went on to an upstream question: one retry each, until they expire. */
  private readonly rounds = new Map<string, number>();

  private expiry: NodeJS.Timeout | undefined;

  constructor(private readonly now: () => number = Date.now) {
    super();
  }

  /** Whether the user chose to always approve this tool on this profile, with this account. */
  isAlwaysApproved(profile: string | undefined, tool: string, account?: string): boolean {
    return this.always.has(key(profile, tool, account));
  }

  /** "Always approve", from the chat or the dashboard. */
  allowAlways(profile: string | undefined, tool: string, account?: string): void {
    const named = profile && profile !== DEFAULT_PROFILE ? profile : undefined;
    this.always.set(key(profile, tool, account), {
      tool,
      ...(named ? { profile: named } : {}),
      ...(account ? { account } : {}),
      since: new Date(this.now()).toISOString(),
    });
    this.changed();
  }

  /** Stops always approving a tool with this account. True when it was. */
  revokeAlways(profile: string | undefined, tool: string, account?: string): boolean {
    const removed = this.always.delete(key(profile, tool, account));
    if (removed) this.changed();
    return removed;
  }

  /**
   * A one-time ticket for an approved call whose server asked a question of its own: the retry
   * that answers it runs without asking again, once. The ticket goes in MCPier's signed state.
   */
  grantRound(ttlMs: number): string {
    const now = this.now();
    for (const [id, expiresAt] of this.rounds) if (expiresAt <= now) this.rounds.delete(id);
    while (this.rounds.size >= MAX_ROUNDS) this.rounds.delete(this.rounds.keys().next().value!);
    const id = randomUUID();
    this.rounds.set(id, now + ttlMs);
    return id;
  }

  /** Uses a ticket from `grantRound` up; false when it is unknown, used or expired. */
  useRound(id: string): boolean {
    const expiresAt = this.rounds.get(id);
    this.rounds.delete(id);
    return expiresAt !== undefined && expiresAt > this.now();
  }

  /**
   * An approval given in the dashboard for exactly this call (same profile, tool, arguments and
   * account) that was not used yet. Using it ends it: one approval runs one call.
   */
  takeApproved(profile: string | undefined, tool: string, argsHash: string, account?: string): boolean {
    this.prune();
    for (const [id, entry] of this.entries) {
      if (
        entry.state === 'approved' &&
        entry.profile === (profile ?? DEFAULT_PROFILE) &&
        entry.info.tool === tool &&
        entry.argsHash === argsHash &&
        sameAccount(entry.info.account, account)
      ) {
        this.entries.delete(id);
        return true;
      }
    }
    return false;
  }

  /**
   * Opens a request the dashboard shows (or joins the open one for the same call), and waits up
   * to `waitMs` for an answer. A request still unanswered stays open; approving it later lets the
   * same call through once.
   */
  async request(request: ApprovalRequest, waitMs: number, signal?: AbortSignal): Promise<ApprovalAnswer> {
    this.prune();
    const profile = request.profile ?? DEFAULT_PROFILE;
    let entry = [...this.entries.values()].find(
      (candidate) =>
        candidate.state === 'pending' &&
        candidate.profile === profile &&
        candidate.info.tool === request.tool &&
        candidate.argsHash === request.argsHash &&
        sameAccount(candidate.info.account, request.account),
    );
    if (!entry) {
      while (this.pendingCount() >= APPROVAL_MAX_PENDING) {
        const oldest = [...this.entries.values()].find((candidate) => candidate.state === 'pending');
        if (!oldest) break;
        this.settle(oldest, 'denied');
        this.entries.delete(oldest.info.id);
      }
      const at = this.now();
      const shown = JSON.stringify(request.arguments, null, 2);
      const named = profile !== DEFAULT_PROFILE ? profile : undefined;
      entry = {
        info: {
          id: randomUUID(),
          tool: request.tool,
          server: request.server,
          ...(request.account ? { account: request.account } : {}),
          ...(named ? { profile: named } : {}),
          client: request.client,
          arguments:
            shown.length > ARGUMENTS_SHOWN_CHARS ? `${shown.slice(0, ARGUMENTS_SHOWN_CHARS - 1)}…` : shown,
          ...(request.description ? { description: request.description } : {}),
          destructive: request.destructive,
          requestedAt: new Date(at).toISOString(),
          expiresAt: new Date(at + APPROVAL_TTL_MS).toISOString(),
        },
        profile,
        argsHash: request.argsHash,
        state: 'pending',
        waiters: new Set(),
        expiresAt: at + APPROVAL_TTL_MS,
      };
      this.entries.set(entry.info.id, entry);
      this.changed();
    }
    if (waitMs <= 0 || signal?.aborted) return 'timeout';
    const waiting = entry;
    return new Promise<ApprovalAnswer>((resolve) => {
      const done = (answer: ApprovalAnswer) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        waiting.waiters.delete(onAnswer);
        resolve(answer);
      };
      const onAnswer = (answer: 'approved' | 'denied') => done(answer);
      const onAbort = () => done('timeout');
      const timer = setTimeout(() => done('timeout'), waitMs);
      timer.unref?.();
      signal?.addEventListener('abort', onAbort, { once: true });
      waiting.waiters.add(onAnswer);
    });
  }

  /**
   * The user's answer from the dashboard. `always` approves this call and every later call of
   * the tool on the same profile with the same account. False when the request is gone or was answered already.
   */
  decide(id: string, decision: ApprovalDecision): boolean {
    this.prune();
    const entry = this.entries.get(id);
    if (!entry || entry.state !== 'pending') return false;
    if (decision === 'always') {
      this.always.set(key(entry.profile, entry.info.tool, entry.info.account), {
        tool: entry.info.tool,
        ...(entry.info.profile ? { profile: entry.info.profile } : {}),
        ...(entry.info.account ? { account: entry.info.account } : {}),
        since: new Date(this.now()).toISOString(),
      });
    }
    // Approve once with several identical calls waiting: one call runs, the others keep waiting
    // on the same request (one approval runs one call). "Always" lets every one of them run.
    if (decision === 'approve' && entry.waiters.size > 1) {
      const [first] = entry.waiters;
      entry.waiters.delete(first!);
      first!('approved');
      this.changed();
      return true;
    }
    const answer = decision === 'deny' ? 'denied' : 'approved';
    if (answer === 'denied') this.entries.delete(id);
    // A call that is still waiting runs at once and uses the approval up; otherwise the approval
    // waits (until it expires) for the model to call again.
    const used = this.settle(entry, answer);
    if (answer === 'approved' && used) this.entries.delete(id);
    else if (answer === 'approved') {
      // The model has the full time to call again from the approval, not from the request (TR-015).
      entry.expiresAt = this.now() + APPROVAL_TTL_MS;
      entry.info = { ...entry.info, expiresAt: new Date(entry.expiresAt).toISOString() };
    }
    this.changed();
    return true;
  }

  /** Pending requests, oldest first, and the always-approved tools. */
  list(): { pending: PendingApproval[]; always: AlwaysApproved[] } {
    this.prune();
    return {
      pending: [...this.entries.values()]
        .filter((entry) => entry.state === 'pending')
        .map((entry) => entry.info),
      always: [...this.always.values()],
    };
  }

  pendingCount(): number {
    return [...this.entries.values()].filter((entry) => entry.state === 'pending').length;
  }

  /** Tells waiting calls; true when one was waiting. */
  private settle(entry: Entry, answer: 'approved' | 'denied'): boolean {
    entry.state = answer;
    const waiters = [...entry.waiters];
    entry.waiters.clear();
    for (const waiter of waiters) waiter(answer);
    return waiters.length > 0;
  }

  private prune(): void {
    const now = this.now();
    let removed = false;
    for (const [id, entry] of this.entries) {
      if (entry.expiresAt <= now) {
        if (entry.state === 'pending') this.settle(entry, 'denied');
        this.entries.delete(id);
        removed = true;
      }
    }
    if (removed) this.changed();
  }

  private changed(): void {
    this.scheduleExpiry();
    this.emit('changed', this.pendingCount());
  }

  /** Drops the next unanswered request when its time is up, so the dashboard hears of it then. */
  private scheduleExpiry(): void {
    clearTimeout(this.expiry);
    const pending = [...this.entries.values()].filter((entry) => entry.state === 'pending');
    if (pending.length === 0) return;
    const next = Math.min(...pending.map((entry) => entry.expiresAt)) - this.now();
    this.expiry = setTimeout(
      () => {
        this.prune();
        this.scheduleExpiry();
      },
      Math.max(next, 0) + 50,
    );
    this.expiry.unref();
  }
}

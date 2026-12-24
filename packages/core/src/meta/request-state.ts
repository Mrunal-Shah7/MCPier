import { createHmac, timingSafeEqual } from 'node:crypto';
import { DEFAULT_PROFILE } from '@mcpier/shared';

/** How long a wrapped `requestState` stays valid. */
export const REQUEST_STATE_TTL_MS = 15 * 60_000;

const PREFIX = 'mcpier1';

/** What MCPier's own `requestState` carries. */
export interface WrappedState {
  /** Server name. */
  server: string;
  /** Full tool name the state was issued for. */
  tool: string;
  /** The upstream's `requestState`, opaque: never parsed, logged or recorded. */
  upstream?: string;
  /** The profile the state was issued on (`default` when absent, as in states issued by 1.1.0). */
  profile?: string;
  /**
   * MCPier's own approval step (absent in states issued before it): the hash of the arguments
   * the user is asked about, and whether they already approved them (then the state is the
   * upstream's own `input_required` round, and the call runs without asking again). `account` is
   * the one asked about, for a server with more than one (absent in states issued before it).
   */
  approval?: { args: string; approved: boolean; round?: string; account?: string };
  /**
   * MCPier asked the user to sign in to the server (a URL elicitation); the retry carries no
   * upstream state or answers (absent in states issued before in-chat sign-in).
   */
  signIn?: boolean;
  /** Expiry, ms since the epoch. */
  expiresAt: number;
}

export type StateCheck =
  | { ok: true; state: WrappedState }
  | { ok: false; reason: 'malformed' | 'signature' | 'expired' | 'tool_mismatch' | 'profile_mismatch' };

/**
 * Signs and checks MCPier's `requestState` for `input_required` pass-through (SPEC 4.3):
 * `mcpier1.<base64url JSON>.<base64url HMAC-SHA256>`, keyed by the `state-key` file. Nothing
 * is stored: the state itself carries the server, tool, upstream state and expiry.
 */
export class RequestStateSigner {
  constructor(
    private readonly key: Buffer,
    private readonly now: () => number = Date.now,
    private readonly ttlMs = REQUEST_STATE_TTL_MS,
  ) {}

  private mac(body: string): Buffer {
    return createHmac('sha256', this.key).update(`${PREFIX}.${body}`).digest();
  }

  sign(state: Omit<WrappedState, 'expiresAt'>): string {
    // The default profile is left out, so a state looks exactly as 1.1.0 issued it.
    const profile =
      state.profile !== undefined && state.profile !== DEFAULT_PROFILE ? state.profile : undefined;
    const payload = {
      s: state.server,
      t: state.tool,
      u: state.upstream,
      p: profile,
      ...(state.approval
        ? {
            a: state.approval.args,
            ap: state.approval.approved ? 1 : 0,
            ...(state.approval.round ? { ar: state.approval.round } : {}),
            ...(state.approval.account ? { ac: state.approval.account } : {}),
          }
        : {}),
      ...(state.signIn ? { si: 1 } : {}),
      e: this.now() + this.ttlMs,
    };
    const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    return `${PREFIX}.${body}.${this.mac(body).toString('base64url')}`;
  }

  /**
   * Signature first (constant time), then expiry, then that it belongs to `tool`, then that it
   * was issued on `profile` (a state from another profile path counts as foreign).
   */
  verify(token: unknown, tool: string, profile: string = DEFAULT_PROFILE): StateCheck {
    if (typeof token !== 'string') return { ok: false, reason: 'malformed' };
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== PREFIX || !parts[1] || !parts[2])
      return { ok: false, reason: 'malformed' };
    const expected = this.mac(parts[1]);
    const given = Buffer.from(parts[2], 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      return { ok: false, reason: 'signature' };
    }
    let payload: {
      s?: unknown;
      t?: unknown;
      u?: unknown;
      p?: unknown;
      a?: unknown;
      ap?: unknown;
      ar?: unknown;
      ac?: unknown;
      si?: unknown;
      e?: unknown;
    };
    try {
      payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    } catch {
      return { ok: false, reason: 'malformed' };
    }
    if (typeof payload.s !== 'string' || typeof payload.t !== 'string' || typeof payload.e !== 'number') {
      return { ok: false, reason: 'malformed' };
    }
    if (payload.e <= this.now()) return { ok: false, reason: 'expired' };
    if (payload.t !== tool) return { ok: false, reason: 'tool_mismatch' };
    const issuedOn = typeof payload.p === 'string' ? payload.p : DEFAULT_PROFILE;
    if (issuedOn !== profile) return { ok: false, reason: 'profile_mismatch' };
    return {
      ok: true,
      state: {
        server: payload.s,
        tool: payload.t,
        ...(typeof payload.u === 'string' ? { upstream: payload.u } : {}),
        profile: issuedOn,
        ...(typeof payload.a === 'string'
          ? {
              approval: {
                args: payload.a,
                approved: payload.ap === 1,
                ...(typeof payload.ar === 'string' ? { round: payload.ar } : {}),
                ...(typeof payload.ac === 'string' ? { account: payload.ac } : {}),
              },
            }
          : {}),
        ...(payload.si === 1 ? { signIn: true } : {}),
        expiresAt: payload.e,
      },
    };
  }
}

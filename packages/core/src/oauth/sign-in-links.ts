// Sign-in links the model can hand to the user (in-chat sign-in). A link names one OAuth server,
// works once and for 10 minutes, and only starts that server's own sign-in: opening it redirects
// the browser to the authorization server, exactly as the dashboard's Sign in button does. Codes
// live in memory only, travel in the query string (so the request log never records them), and
// are compared in constant time.
import { randomBytes } from 'node:crypto';
import { tokensMatch } from '../admin-token.js';

export const SIGN_IN_LINK_TTL_MS = 10 * 60_000;
/** The most links live at once; the oldest goes first. */
const MAX_LINKS = 200;

export class SignInLinks {
  private readonly codes = new Map<string, { server: string; expiresAt: number }>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly ttlMs = SIGN_IN_LINK_TTL_MS,
  ) {}

  /** A fresh code for `server`: 32 random bytes, base64url. */
  issue(server: string): string {
    this.prune();
    while (this.codes.size >= MAX_LINKS) this.codes.delete(this.codes.keys().next().value!);
    const code = randomBytes(32).toString('base64url');
    this.codes.set(code, { server, expiresAt: this.now() + this.ttlMs });
    return code;
  }

  /** The server a live code was issued for, using the code up; undefined for anything else. */
  consume(candidate: unknown): string | undefined {
    this.prune();
    if (typeof candidate !== 'string' || candidate.length === 0 || candidate.length > 200) return undefined;
    let found: string | undefined;
    for (const code of this.codes.keys()) if (tokensMatch(candidate, code)) found = code;
    if (found === undefined) return undefined;
    const { server } = this.codes.get(found)!;
    this.codes.delete(found);
    return server;
  }

  /** Live codes (tests). */
  get size(): number {
    this.prune();
    return this.codes.size;
  }

  private prune(): void {
    const now = this.now();
    for (const [code, entry] of this.codes) if (entry.expiresAt <= now) this.codes.delete(code);
  }
}

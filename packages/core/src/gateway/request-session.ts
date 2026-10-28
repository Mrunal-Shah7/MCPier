import type { Context } from 'hono';
import type { SessionRecord } from '../sessions.js';

/** The browser session each request was authorized with (absent for the bearer token). */
const requestSessions = new WeakMap<Request, SessionRecord>();

/** Called by the auth check when a request's session cookie is valid. */
export function setRequestSession(c: Context, session: SessionRecord): void {
  requestSessions.set(c.req.raw, session);
}

/** The session of the request, when it came with a valid session cookie. */
export function sessionOf(c: Context): SessionRecord | undefined {
  return requestSessions.get(c.req.raw);
}

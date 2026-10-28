// Signed-in browsers (Sprint 9, decision record D-094): list them, sign one out, sign out every
// other one, and sign the calling browser out. Under /api, so the Host/Origin checks and the token
// or session check run first. Answers carry public ids, labels and times: never a hash or token.
import type { Hono } from 'hono';
import { deleteCookie } from 'hono/cookie';
import {
  SESSION_API_PATHS,
  SESSION_COOKIE_NAME,
  type SessionListResponse,
  type SessionRevokeResponse,
} from '@mcpier/shared';
import { InvalidRequestError, NotFoundError } from '../manager/errors.js';
import { sessionInfo } from '../sessions.js';
import type { AppServices } from './app.js';
import { sessionOf } from './request-session.js';

const clearSessionCookie = (c: Parameters<typeof deleteCookie>[0]) =>
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/', httpOnly: true, sameSite: 'Strict' });

export function registerSessionRoutes(app: Hono, services: Pick<AppServices, 'sessions'>): void {
  const { sessions } = services;

  app.get(SESSION_API_PATHS.list, (c) => {
    const current = sessionOf(c)?.id;
    c.header('cache-control', 'no-store');
    return c.json({
      sessions: sessions.list().map((session) => sessionInfo(session, current)),
    } satisfies SessionListResponse);
  });

  app.post(SESSION_API_PATHS.revokeOthers, (c) => {
    // With the token there is no session of the caller's own: every browser is signed out.
    const revoked = sessions.revokeAll(sessionOf(c)?.id);
    return c.json({ revoked } satisfies SessionRevokeResponse);
  });

  app.post(SESSION_API_PATHS.signout, (c) => {
    const own = sessionOf(c);
    if (!own) throw new InvalidRequestError('This request was not made by a signed-in browser.');
    sessions.revoke(own.id);
    clearSessionCookie(c);
    return c.json({ revoked: [own.id] } satisfies SessionRevokeResponse);
  });

  app.delete(SESSION_API_PATHS.session(':id'), (c) => {
    const id = c.req.param('id') ?? '';
    if (!sessions.revoke(id)) throw new NotFoundError('No signed-in browser has that id.');
    if (sessionOf(c)?.id === id) clearSessionCookie(c);
    return c.json({ revoked: [id] } satisfies SessionRevokeResponse);
  });
}

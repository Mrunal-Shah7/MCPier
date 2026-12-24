// Sprint 9, Phase 2: signing in a browser lasts. The session cookie and its attributes, what the
// admin API accepts (a session or the bearer token, never the old admin cookie), the hand-off
// renewing a session, the localhost redirect, and the session routes with their event.
import { request as httpGet } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ADMIN_COOKIE_NAME,
  AUTH_PATHS,
  DASHBOARD_API_PATHS,
  SESSION_API_PATHS,
  SESSION_COOKIE_NAME,
  type SessionCodeResponse,
  type SessionListResponse,
} from '@mcpier/shared';
import { startTestGateway, type TestGateway } from '../../../test/helpers/gateway.js';

let t: TestGateway;
let clock = Date.parse('2026-10-28T10:00:00.000Z');
const events: { type: string; data: string }[] = [];
const tokens: string[] = [];

beforeAll(async () => {
  const webRoot = mkdtempSync(join(tmpdir(), 'mcpier-web-'));
  mkdirSync(join(webRoot, 'assets'));
  writeFileSync(join(webRoot, 'index.html'), '<!doctype html><title>dashboard</title>');
  t = await startTestGateway({ webRoot, extra: { now: () => clock } });
  t.gateway.events.on('event', (event) =>
    events.push({ type: event.type, data: JSON.stringify(event.data) }),
  );
});

afterAll(async () => {
  await t.gateway.stop('test end');
  // No session token reaches the log, sessions.json or an event.
  const log = readFileSync(t.home.paths.gatewayLog, 'utf8');
  const stored = readFileSync(t.home.paths.sessionsFile, 'utf8');
  expect(tokens.length).toBeGreaterThan(3);
  for (const token of tokens) {
    expect(log).not.toContain(token);
    expect(stored).not.toContain(token);
    for (const event of events) expect(event.data).not.toContain(token);
  }
  expect(stored).not.toContain(t.token);
  await t.cleanup();
});

const url = (path: string) => `${t.gateway.url}${path}`;

/** Signs a "browser" in through the hand-off; answers its cookie value. */
async function signIn(headers: Record<string, string> = {}): Promise<{ cookie: string; setCookie: string }> {
  const code = (await (
    await fetch(url(DASHBOARD_API_PATHS.sessionCode), {
      method: 'POST',
      headers: { authorization: `Bearer ${t.token}` },
    })
  ).json()) as SessionCodeResponse;
  const response = await fetch(url(`${AUTH_PATHS.handoff}?code=${code.code}`), {
    redirect: 'manual',
    headers,
  });
  expect(response.status).toBe(302);
  const setCookie = response.headers
    .getSetCookie()
    .find((value) => value.startsWith(`${SESSION_COOKIE_NAME}=`))!;
  const cookie = setCookie.split(';')[0]!;
  tokens.push(cookie.slice(SESSION_COOKIE_NAME.length + 1));
  return { cookie, setCookie };
}

const status = (cookie: string) => fetch(url('/api/status'), { headers: { cookie } });
const list = async () =>
  (await (
    await fetch(url(SESSION_API_PATHS.list), { headers: { authorization: `Bearer ${t.token}` } })
  ).json()) as SessionListResponse;

/** A GET with a raw Host header (fetch does not let a test set Host). */
function getWithHost(path: string, host: string): Promise<{ status: number; location?: string }> {
  return new Promise((resolve, reject) => {
    const req = httpGet({ host: '127.0.0.1', port: t.port, path, headers: { host } }, (res) => {
      res.resume();
      resolve({
        status: res.statusCode ?? 0,
        ...(res.headers.location ? { location: res.headers.location } : {}),
      });
    });
    req.on('error', reject);
    req.end();
  });
}

describe('the session cookie', () => {
  it('is HTTP-only, SameSite=Strict, path /, not Secure, with a 30-day Max-Age; the cookie alone signs in', async () => {
    const { cookie, setCookie } = await signIn();
    const attributes = setCookie.split(';').map((part) => part.trim().toLowerCase());
    expect(attributes).toEqual(
      expect.arrayContaining(['httponly', 'samesite=strict', 'path=/', `max-age=${30 * 86_400}`]),
    );
    expect(attributes).not.toContain('secure');
    expect(setCookie).not.toContain(t.token);
    expect((await status(cookie)).status).toBe(200);
  });

  it('an unknown, expired or revoked session gets 401', async () => {
    expect((await status(`${SESSION_COOKIE_NAME}=${'A'.repeat(43)}`)).status).toBe(401);
    expect((await status(`${SESSION_COOKIE_NAME}=nonsense`)).status).toBe(401);

    const expiring = await signIn();
    clock += 30 * 86_400_000 + 1;
    expect((await status(expiring.cookie)).status).toBe(401);

    const revoked = await signIn();
    const id = (await list()).sessions.at(-1)!.id;
    const answer = await fetch(url(SESSION_API_PATHS.session(id)), {
      method: 'DELETE',
      headers: { authorization: `Bearer ${t.token}` },
    });
    expect(answer.status).toBe(200);
    expect((await status(revoked.cookie)).status).toBe(401);
  });

  it('the old mcpier_admin cookie gets 401 and an answer that clears it; the bearer token still works', async () => {
    const old = await fetch(url('/api/status'), { headers: { cookie: `${ADMIN_COOKIE_NAME}=${t.token}` } });
    expect(old.status).toBe(401);
    expect(old.headers.getSetCookie()).toContain(
      `${ADMIN_COOKIE_NAME}=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict`,
    );
    // A dashboard page with it is answered too (the page then shows the signed-out page).
    const page = await fetch(url('/servers'), { headers: { cookie: `${ADMIN_COOKIE_NAME}=${t.token}` } });
    expect(page.headers.getSetCookie().some((value) => value.startsWith(`${ADMIN_COOKIE_NAME}=;`))).toBe(
      true,
    );
    expect(
      (await fetch(url('/api/status'), { headers: { authorization: `Bearer ${t.token}` } })).status,
    ).toBe(200);
  });

  it('slides with use: the record is written and the cookie sent again at most once an hour', async () => {
    const { cookie } = await signIn();
    const first = await status(cookie);
    expect(first.headers.getSetCookie().some((value) => value.startsWith(`${SESSION_COOKIE_NAME}=`))).toBe(
      false,
    );
    clock += 3_600_000 + 1;
    const later = await status(cookie);
    const resent = later.headers.getSetCookie().find((value) => value.startsWith(`${SESSION_COOKIE_NAME}=`));
    expect(resent).toMatch(/Max-Age=2592000/);
    expect(resent!.split(';')[0]).toBe(cookie);
  });

  it('the hand-off renews the session a browser already has on the same host', async () => {
    const before = (await list()).sessions.length;
    const first = await signIn();
    const again = await signIn({ cookie: first.cookie });
    expect(again.cookie).toBe(first.cookie);
    expect((await list()).sessions.length).toBe(before + 1);
  });
});

describe('one host name for the dashboard', () => {
  it('dashboard pages on localhost redirect to the same path on 127.0.0.1', async () => {
    const answer = await getWithHost('/servers/files?tab=tools', `localhost:${t.port}`);
    expect(answer).toEqual({ status: 302, location: `http://127.0.0.1:${t.port}/servers/files?tab=tools` });
    expect((await getWithHost('/', `127.0.0.1:${t.port}`)).status).toBe(200);
  });

  it('the API, /mcp, the hand-off and the OAuth callback are never redirected', async () => {
    const host = `localhost:${t.port}`;
    expect((await getWithHost('/api/status', host)).status).toBe(401);
    expect((await getWithHost('/healthz', host)).status).toBe(200);
    for (const path of ['/mcp', `${AUTH_PATHS.handoff}?code=x`, '/oauth/callback?state=x']) {
      const answer = await getWithHost(path, host);
      expect(answer.location, path).toBeUndefined();
    }
  });
});

describe('the session routes', () => {
  it('a code asked for by a signed-in browser signs another browser in', async () => {
    const before = (await list()).sessions.length;
    const first = await signIn();
    // Settings → Sign in another browser: the dashboard asks with its session cookie, no token.
    const asked = await fetch(url(DASHBOARD_API_PATHS.sessionCode), {
      method: 'POST',
      headers: { cookie: first.cookie, origin: t.gateway.url },
    });
    expect(asked.status).toBe(200);
    expect(asked.headers.get('cache-control')).toBe('no-store');
    const code = (await asked.json()) as SessionCodeResponse;
    expect(code.path).toBe(`${AUTH_PATHS.handoff}?code=${encodeURIComponent(code.code)}`);
    // The other browser, with no cookie, opens the link.
    const opened = await fetch(url(code.path), { redirect: 'manual' });
    expect(opened.status).toBe(302);
    const setCookie = opened.headers
      .getSetCookie()
      .find((value) => value.startsWith(`${SESSION_COOKIE_NAME}=`))!;
    const second = setCookie.split(';')[0]!;
    tokens.push(second.slice(SESSION_COOKIE_NAME.length + 1));
    expect(second).not.toBe(first.cookie);
    expect((await status(second)).status).toBe(200);
    expect((await status(first.cookie)).status).toBe(200);
    expect((await list()).sessions.length).toBe(before + 2);
  });

  it('list: id, label, host, times and which is the caller; never the hash', async () => {
    const { cookie } = await signIn({ 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Firefox/140.0' });
    const answer = (await (
      await fetch(url(SESSION_API_PATHS.list), { headers: { cookie } })
    ).json()) as SessionListResponse;
    const own = answer.sessions.find((session) => session.current)!;
    expect(own).toMatchObject({ label: 'Firefox on Windows', host: `127.0.0.1:${t.port}` });
    expect(Object.keys(own).sort()).toEqual([
      'createdAt',
      'current',
      'expiresAt',
      'host',
      'id',
      'label',
      'lastUsedAt',
    ]);
    expect(answer.sessions.filter((session) => session.current)).toHaveLength(1);
    expect(JSON.stringify(answer)).not.toMatch(/[0-9a-f]{64}/);
  });

  it('revoking a session closes its event stream, and the event carries ids only', async () => {
    const { cookie } = await signIn();
    const id = (
      (await (
        await fetch(url(SESSION_API_PATHS.list), { headers: { cookie } })
      ).json()) as SessionListResponse
    ).sessions.find((s) => s.current)!.id;
    const stream = await fetch(url(DASHBOARD_API_PATHS.events), { headers: { cookie } });
    expect(stream.status).toBe(200);
    const reader = stream.body!.getReader();
    await reader.read(); // the snapshot
    const seen = events.length;
    await fetch(url(SESSION_API_PATHS.session(id)), {
      method: 'DELETE',
      headers: { authorization: `Bearer ${t.token}` },
    });
    // The stream ends; the page's reconnect then gets 401 (the signed-out page).
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
    }
    expect((await fetch(url(DASHBOARD_API_PATHS.events), { headers: { cookie } })).status).toBe(401);
    const change = events.slice(seen).find((event) => event.type === 'sessions_changed')!;
    const data = JSON.parse(change.data) as { ids: string[]; removed: string[] };
    expect(Object.keys(data).sort()).toEqual(['ids', 'removed']);
    expect(data.removed).toEqual([id]);
  });

  it('revoke all others keeps only the caller; with the token, every browser goes', async () => {
    const mine = await signIn();
    await signIn();
    const answer = await fetch(url(SESSION_API_PATHS.revokeOthers), {
      method: 'POST',
      headers: { cookie: mine.cookie },
    });
    expect(answer.status).toBe(200);
    const left = (await list()).sessions;
    expect(left).toHaveLength(1);
    expect((await status(mine.cookie)).status).toBe(200);
    await fetch(url(SESSION_API_PATHS.revokeOthers), {
      method: 'POST',
      headers: { authorization: `Bearer ${t.token}` },
    });
    expect((await list()).sessions).toHaveLength(0);
  });

  it("sign out ends the caller's own session and clears its cookie", async () => {
    const { cookie } = await signIn();
    const answer = await fetch(url(SESSION_API_PATHS.signout), { method: 'POST', headers: { cookie } });
    expect(answer.status).toBe(200);
    expect(
      answer.headers.getSetCookie().find((value) => value.startsWith(`${SESSION_COOKIE_NAME}=`)),
    ).toMatch(/Max-Age=0/i);
    expect((await status(cookie)).status).toBe(401);
    // With the token there is no session to sign out.
    expect(
      (
        await fetch(url(SESSION_API_PATHS.signout), {
          method: 'POST',
          headers: { authorization: `Bearer ${t.token}` },
        })
      ).status,
    ).toBe(400);
    // The public sign-out route ends the session too.
    const other = await signIn();
    await fetch(url(AUTH_PATHS.signout), {
      method: 'POST',
      headers: { cookie: other.cookie },
      redirect: 'manual',
    });
    expect((await status(other.cookie)).status).toBe(401);
  });

  it('every session route needs the token or a session', async () => {
    for (const [method, path] of [
      ['GET', SESSION_API_PATHS.list],
      ['POST', SESSION_API_PATHS.revokeOthers],
      ['POST', SESSION_API_PATHS.signout],
      ['DELETE', SESSION_API_PATHS.session('abc')],
    ] as const) {
      expect((await fetch(url(path), { method })).status, `${method} ${path}`).toBe(401);
    }
  });
});

import { join } from 'node:path';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import {
  DEFAULT_ACCOUNT,
  parseConnectionName,
  ADMIN_COOKIE_NAME,
  AUTH_PATHS,
  apiError,
  HEALTH_PATH,
  OAUTH_CALLBACK_PATH,
  OAUTH_SCRIPT_PATH,
  OAUTH_STYLE_PATH,
  SERVICE_ID,
  SESSION_COOKIE_NAME,
  type ApiErrorCode,
  type AutostartStatus,
  type HealthResponse,
  type InstallInfo,
  type ShutdownResponse,
  type StatusResponse,
} from '@mcpier/shared';
import { tokensMatch } from '../admin-token.js';
import type { ConfigService } from '../config-service.js';
import type { Logger } from '../logger.js';
import type { ServerManager } from '../manager/manager.js';
import type { MetaToolContext } from '../meta/meta-tools.js';
import type { CallbackOutcome, OAuthService } from '../oauth/service.js';
import type { SignInLinks } from '../oauth/sign-in-links.js';
import type { CallLog } from '../store/call-log.js';
import type { SecretStore } from '../platform/index.js';
import type { GatewayEventHub } from './events.js';
import { safeNextPath, type HandoffCodes } from './handoff.js';
import { registerCallLogRoutes } from './call-log-routes.js';
import { registerDashboardRoutes } from './dashboard-routes.js';
import { errorToResponse, registerApiRoutes } from './routes.js';
import { MCP_PATH, MCP_SUBPATHS } from './mcp-endpoint.js';
import {
  CALLBACK_CSS,
  CALLBACK_SCRIPT,
  callbackPage,
  LINK_INVALID_PAGE,
  OAUTH_PAGE_HEADERS,
  SIGN_IN_LINK_INVALID_PAGE,
  SIGNED_IN_PAGE_HEADERS,
} from './oauth-page.js';
import { registerOAuthRoutes } from './oauth-routes.js';
import { registerProfileRoutes } from './profile-routes.js';
import { registerApprovalRoutes } from './approval-routes.js';
import { registerChangeRoutes } from './change-routes.js';
import type { OwnSkills } from '../skills/own.js';
import { registerOwnSkillRoutes } from './own-skill-routes.js';
import { registerSkillRoutes } from './skill-routes.js';
import { registerMetaTextRoutes } from './meta-text-routes.js';
import { serveWeb } from './web.js';
import type { IconService } from '../icons/service.js';
import type { SelfUpdate } from '../self-update.js';
import type { UpdateChecker } from '../update.js';
import { SESSION_MAX_AGE_SECONDS, type BrowserSessions } from '../sessions.js';
import { registerSessionRoutes } from './session-routes.js';
import { registerClientRoutes } from './client-routes.js';
import type { ClientService } from '../clients/service.js';
import type { RegistryService } from '../registry/service.js';
import { registerRegistryRoutes } from './registry-routes.js';
import { registerBackupRoutes } from './backup-routes.js';
import { registerAccountRoutes } from './account-routes.js';
import type { BackupService } from '../backup/service.js';
import { setRequestSession } from './request-session.js';

export interface AppOptions {
  port: number;
  version: string;
  /** The admin token. Only ever compared, never logged or echoed. */
  token: string;
  webRoot: string;
  logger: Logger;
  status: () => StatusResponse;
  /** Called after the shutdown response has been sent. */
  requestShutdown: () => void;
  services: AppServices;
  /** The client endpoint (/mcp and /mcp/p/<profile>). No admin token: it is for MCP clients (SPEC 7.3). */
  mcp: { fetch(request: Request): Promise<Response>; fetchPath(request: Request): Promise<Response> };
}

/** What the admin API routes work with. */
export interface AppServices {
  manager: ServerManager;
  config: ConfigService;
  secrets: SecretStore;
  /** The data directory's `logs` folder (server logs live there). */
  logsDir: string;
  /** Aborted when the gateway begins shutting down. */
  closing: AbortSignal;
  /** The meta-tools' search, for `GET /api/tools/search`. */
  meta: MetaToolContext;
  /** Live changes for the dashboard's event stream. */
  events: GatewayEventHub;
  /** One-time codes for the sign-in hand-off. */
  handoff: HandoffCodes;
  /** OAuth sign-in for remote servers. */
  oauth: OAuthService;
  /** One-time sign-in links handed to the user by the model (in-chat sign-in). */
  signInLinks?: SignInLinks;
  /** The call and search log (absent when `mcpier.db` could not be used). */
  callLog?: CallLog;
  /** Server logos (the icon route and the refresh action). */
  icons: IconService;
  /** The daily update check (the update routes). */
  updates: UpdateChecker;
  /** Installing a newer MCPier when the user asks for it (change 049). */
  selfUpdate: SelfUpdate;
  /** Browser sign-in sessions (the session cookie, Settings → Signed-in browsers). */
  sessions: BrowserSessions;
  /** Apply to client, Import, Undo and Restore (Sprint 10). */
  clients: ClientService;
  /** The MCP registry: search, prefill, pinned updates (Sprint 10). */
  registry: RegistryService;
  /** Backup and restore of servers, profiles, settings and their secrets. */
  backup: BackupService;
  /** The owner's own skills. */
  ownSkills?: OwnSkills;
  /** Heartbeat interval on the event stream (tests shorten it). */
  heartbeatMs: number;
  /** The port the gateway listens on (for the connect snippets). */
  port: number;
  /** Paths for the stdio snippets; absent when the CLI did not start this gateway. */
  launch?: { nodePath: string; cliEntry: string };
  /** How MCPier was installed (the bridge snippets' command form, About, doctor). */
  install: InstallInfo;
  /** The gateway's own status (for the event stream's snapshot). */
  status: () => StatusResponse;
  /** The autostart logon task's status (read-only). */
  autostart: () => Promise<AutostartStatus>;
}

type ErrorStatus = 401 | 403 | 404 | 405 | 500;

function errorResponse(c: Context, status: ErrorStatus, code: ApiErrorCode, message: string) {
  return c.json(apiError(code, message), status);
}

/**
 * Host and Origin checks for every route, before any route logic. They block DNS-rebinding
 * attacks: a web page on another origin cannot get a browser to talk to this server.
 */
function localOnly(port: number): MiddlewareHandler {
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const origins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
  return async (c, next) => {
    const host = c.req.header('host')?.toLowerCase();
    if (!host || !hosts.has(host)) {
      return errorResponse(c, 403, 'forbidden_host', 'Requests must be addressed to 127.0.0.1 or localhost.');
    }
    const origin = c.req.header('origin');
    if (origin !== undefined && !origins.has(origin.toLowerCase())) {
      return errorResponse(c, 403, 'forbidden_origin', 'Cross-origin requests are not allowed.');
    }
    await next();
  };
}

/** The cookie attributes of a browser session (SPEC 7.3): never `Secure` (plain HTTP on loopback). */
const SESSION_COOKIE = {
  path: '/',
  httpOnly: true,
  sameSite: 'Strict',
  maxAge: SESSION_MAX_AGE_SECONDS,
} as const;

/**
 * Accepts the admin token as `Authorization: Bearer <token>` (the CLI) or a valid browser session
 * cookie (the dashboard); nothing else. The old `mcpier_admin` cookie is never accepted. A used
 * session slides its expiry, and its cookie is sent again with a fresh Max-Age, at most once an hour.
 */
function requireAuth(token: string, sessions: BrowserSessions): MiddlewareHandler {
  return async (c, next) => {
    const bearer = /^Bearer\s+(\S+)\s*$/i.exec(c.req.header('authorization') ?? '');
    if (bearer?.[1] && tokensMatch(bearer[1], token)) {
      await next();
      return;
    }
    const cookie = getCookie(c, SESSION_COOKIE_NAME);
    const session = sessions.find(cookie);
    if (!session || cookie === undefined) {
      c.header('WWW-Authenticate', 'Bearer');
      return errorResponse(c, 401, 'unauthorized', 'Missing or invalid admin token.');
    }
    setRequestSession(c, session);
    if (sessions.touch(session)) setCookie(c, SESSION_COOKIE_NAME, cookie, SESSION_COOKIE);
    await next();
  };
}

/**
 * The cookie that carried the admin token up to 1.2.0 is never accepted again: any request that
 * still carries it gets an answer that clears it.
 */
const clearOldCookie: MiddlewareHandler = async (c, next) => {
  const old = getCookie(c, ADMIN_COOKIE_NAME) !== undefined;
  await next();
  if (old) {
    c.res.headers.append('set-cookie', `${ADMIN_COOKIE_NAME}=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict`);
  }
};

/** Logs each admin request with explicit fields only: never headers, cookies or query strings. */
function logAdminRequests(logger: Logger): MiddlewareHandler {
  return async (c, next) => {
    const started = performance.now();
    await next();
    logger.info(
      {
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        durationMs: Math.round((performance.now() - started) * 10) / 10,
      },
      'admin request',
    );
  };
}

function isApiPath(path: string): boolean {
  return path === '/api' || path.startsWith('/api/');
}

function isAuthPath(path: string): boolean {
  return path === '/auth' || path.startsWith('/auth/');
}

function isOAuthPath(path: string): boolean {
  return path === '/oauth' || path.startsWith('/oauth/');
}

function onlyForApi(middleware: MiddlewareHandler): MiddlewareHandler {
  return (c, next) => (isApiPath(c.req.path) ? middleware(c, next) : next());
}

/**
 * Headers on every dashboard page and asset (SPEC 7.3): scripts, styles, images, fonts and
 * connections from the dashboard's own origin only, no inline scripts or styles, no framing.
 */
export const DASHBOARD_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'content-security-policy': [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "font-src 'self'",
    "connect-src 'self'",
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
};

/** The hand-off and sign-out answers are never cached and never leak a referrer. */
const AUTH_HEADERS = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } as const;

function withHeaders(response: Response, headers: Readonly<Record<string, string>>): Response {
  const out = new Response(response.body, response);
  for (const [name, value] of Object.entries(headers)) out.headers.set(name, value);
  return out;
}

export function createApp(options: AppOptions): Hono {
  const app = new Hono();

  // Order matters: admin requests are logged whatever the outcome, the Host/Origin checks
  // run before any route logic, and the token check guards everything under /api. The
  // hand-off and OAuth callback routes are logged too, by path only (codes and `state` are
  // in their query strings).
  app.use('*', (c, next) =>
    isApiPath(c.req.path) || isAuthPath(c.req.path) || isOAuthPath(c.req.path)
      ? logAdminRequests(options.logger)(c, next)
      : next(),
  );
  app.use('*', localOnly(options.port));
  app.use('*', clearOldCookie);
  app.use('*', onlyForApi(requireAuth(options.token, options.services.sessions)));

  app.get(HEALTH_PATH, (c) => {
    const body: HealthResponse = { service: SERVICE_ID, version: options.version, status: 'ok' };
    return c.json(body);
  });

  app.get('/api/status', (c) => c.json(options.status()));

  app.post('/api/shutdown', (c) => {
    // Shut down only after this response has gone out.
    setImmediate(options.requestShutdown);
    const body: ShutdownResponse = { status: 'shutting_down' };
    return c.json(body);
  });

  registerApiRoutes(app, options.services, options.logger);
  registerDashboardRoutes(app, options.services, options.logger);
  registerOAuthRoutes(app, options.services, options.logger);
  registerCallLogRoutes(app, options.services, options.logger);
  registerProfileRoutes(app, options.services, options.logger);
  registerApprovalRoutes(app, options.services, options.logger);
  registerSessionRoutes(app, options.services);
  registerClientRoutes(app, options.services);
  registerRegistryRoutes(app, options.services);
  registerBackupRoutes(app, options.services);
  registerAccountRoutes(app, options.services);
  registerChangeRoutes(app, options.services);
  if (options.services.meta.skills) registerSkillRoutes(app, options.services, options.services.meta.skills);
  if (options.services.ownSkills) registerOwnSkillRoutes(app, options.services.ownSkills);
  registerMetaTextRoutes(app, options.services, options.logger);

  // ---- OAuth callback (public, outside /api; the Host/Origin checks still apply). A browser
  // arriving here from the authorization server is a top-level navigation: no Origin header.

  app.get(OAUTH_CALLBACK_PATH, async (c) => {
    let outcome: CallbackOutcome;
    try {
      outcome = await options.services.oauth.completeSignIn(new URL(c.req.url).searchParams);
    } catch (error) {
      // A backstop: every outcome gets the same page and headers, never the JSON error shape.
      options.logger.error({ kind: (error as Error)?.name ?? 'unknown' }, 'OAuth callback failed');
      outcome = {
        ok: false,
        reason:
          'The sign-in could not be finished because of an internal error. The gateway log has details.',
        next: 'Start the sign-in again from the MCPier dashboard or with: mcpier auth login <server>',
      };
    }
    return outcome.ok
      ? c.html(callbackPage(outcome), 200, SIGNED_IN_PAGE_HEADERS)
      : c.html(callbackPage(outcome), 400, OAUTH_PAGE_HEADERS);
  });

  app.get(OAUTH_STYLE_PATH, (c) =>
    c.body(CALLBACK_CSS, 200, { ...OAUTH_PAGE_HEADERS, 'content-type': 'text/css; charset=utf-8' }),
  );

  app.get(OAUTH_SCRIPT_PATH, (c) =>
    c.body(CALLBACK_SCRIPT, 200, {
      ...OAUTH_PAGE_HEADERS,
      'content-type': 'text/javascript; charset=utf-8',
    }),
  );

  // ---- Sign-in hand-off (public, outside /api; the Host/Origin checks still apply).

  app.get(AUTH_PATHS.handoff, (c) => {
    for (const [name, value] of Object.entries(AUTH_HEADERS)) c.header(name, value);
    if (!options.services.handoff.consume(c.req.query('code'))) {
      // Unknown, used, expired or malformed: one answer for all of them.
      // The same static page and policy as the OAuth callback: own stylesheet, no script.
      return c.html(LINK_INVALID_PAGE, 400, { ...AUTH_HEADERS, ...OAUTH_PAGE_HEADERS });
    }
    // A browser already signed in on this host keeps its session, renewed; any other gets a new one.
    const { sessions } = options.services;
    const host = (c.req.header('host') ?? '').toLowerCase();
    const cookie = getCookie(c, SESSION_COOKIE_NAME);
    const existing = sessions.find(cookie);
    const renewed = existing && existing.host === host ? sessions.renew(existing) : undefined;
    if (renewed && cookie !== undefined) {
      setCookie(c, SESSION_COOKIE_NAME, cookie, SESSION_COOKIE);
      options.logger.info({ session: renewed.id }, 'Dashboard sign-in renewed');
    } else {
      const created = sessions.create(host, c.req.header('user-agent'));
      setCookie(c, SESSION_COOKIE_NAME, created.token, SESSION_COOKIE);
      options.logger.info({ session: created.session.id }, 'Dashboard signed in');
    }
    return c.redirect(safeNextPath(c.req.query('next')), 302);
  });

  // ---- In-chat sign-in (public, outside /api; the Host/Origin checks still apply). A link the
  // model handed to the user starts that server's sign-in, as the dashboard's Sign in does. It
  // works once; the code is in the query string, which the request log never records.
  app.get(AUTH_PATHS.connect, async (c) => {
    const server = options.services.signInLinks?.consume(c.req.query('code'));
    if (!server) return c.html(SIGN_IN_LINK_INVALID_PAGE, 400, { ...AUTH_HEADERS, ...OAUTH_PAGE_HEADERS });
    try {
      const started = await options.services.oauth.startSignIn(server);
      options.logger.info({ server }, 'Sign-in started from a link in a chat');
      return new Response(null, {
        status: 302,
        headers: { location: started.authorizationUrl, ...AUTH_HEADERS },
      });
    } catch (error) {
      const reason = (error as Error)?.message ?? 'The sign-in could not be started.';
      // The link may be for one of the server's accounts (`server@account`).
      const parsed = parseConnectionName(server);
      const login = `mcpier auth login ${parsed.server}${parsed.account === DEFAULT_ACCOUNT ? '' : ` --account ${parsed.account}`}`;
      return c.html(
        callbackPage({
          ok: false,
          server,
          reason: options.services.manager.has(parsed.server)
            ? options.services.manager.redactFor(parsed.server, reason, parsed.account)
            : reason,
          next: `Sign in from the MCPier dashboard, or with: ${login}`,
        }),
        400,
        { ...AUTH_HEADERS, ...OAUTH_PAGE_HEADERS },
      );
    }
  });

  // Signs the calling browser out: its session ends and its cookie is cleared. Public, so a browser
  // whose session already ended can still clear its cookie; the dashboard uses the API route.
  app.post(AUTH_PATHS.signout, (c) => {
    for (const [name, value] of Object.entries(AUTH_HEADERS)) c.header(name, value);
    const session = options.services.sessions.find(getCookie(c, SESSION_COOKIE_NAME));
    if (session) options.services.sessions.revoke(session.id);
    deleteCookie(c, SESSION_COOKIE_NAME, { path: '/', httpOnly: true, sameSite: 'Strict' });
    return c.redirect('/', 303);
  });

  // After the Host/Origin checks; the token check only covers /api. Profile paths get exactly
  // the same checks; everything else under /mcp/ is a JSON-RPC 404, never the dashboard.
  app.all(MCP_PATH, (c) => options.mcp.fetch(c.req.raw));
  app.all(MCP_SUBPATHS, (c) => options.mcp.fetchPath(c.req.raw));

  app.all('*', (c) => {
    if (isApiPath(c.req.path)) {
      return errorResponse(c, 404, 'not_found', `No admin API route ${c.req.method} ${c.req.path}.`);
    }
    if (c.req.method === 'GET' || c.req.method === 'HEAD') {
      // One host name for the dashboard: 127.0.0.1 and localhost keep separate cookies, so pages
      // on localhost move to 127.0.0.1. The API, /mcp, the hand-off and the OAuth callback never
      // reach this catch-all.
      if (c.req.header('host')?.toLowerCase() === `localhost:${options.port}`) {
        const url = new URL(c.req.url);
        const location = `http://127.0.0.1:${options.port}${url.pathname}${url.search}`;
        return withHeaders(
          new Response(null, { status: 302, headers: { location } }),
          DASHBOARD_SECURITY_HEADERS,
        );
      }
      return withHeaders(serveWeb(options.webRoot, c.req.path), DASHBOARD_SECURITY_HEADERS);
    }
    return errorResponse(c, 405, 'method_not_allowed', `${c.req.method} is not allowed here.`);
  });

  app.onError((error, c) =>
    errorToResponse(c, error, options.logger, join(options.services.logsDir, 'gateway.log')),
  );

  return app;
}

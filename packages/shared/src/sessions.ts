// Browser sign-in sessions (Sprint 9, decision record D-094): each browser signed in through the
// hand-off has its own session, kept for 30 days after its last use. The admin token stays the
// CLI's credential and is never put in a cookie.

/** The session cookie: HTTP-only, SameSite=Strict, path `/`, not Secure, Max-Age 30 days. */
export const SESSION_COOKIE_NAME = 'mcpier_session';

/** A session ends this many days after it was last used (sliding). */
export const SESSION_IDLE_DAYS = 30;

/** Most sessions at once; a new one replaces the one used longest ago. */
export const SESSION_LIMIT = 20;

/** One signed-in browser, as the admin API shows it. Never the token or its hash. */
export interface BrowserSessionInfo {
  /** A short public id: what revoking uses. */
  id: string;
  /** From the browser's User-Agent ("Edge on Windows"), or "Browser". */
  label: string;
  /** The host name it was issued for (`127.0.0.1:47800`). */
  host: string;
  /** ISO 8601. */
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  /** The session of the request that asked (the dashboard's own browser). */
  current: boolean;
}

/** `GET /api/sessions` */
export interface SessionListResponse {
  sessions: BrowserSessionInfo[];
}

/** `DELETE /api/sessions/:id`, `POST /api/sessions/revoke-others`, `POST /api/sessions/signout` */
export interface SessionRevokeResponse {
  /** The ids signed out. */
  revoked: string[];
}

/** Session routes under /api (token or session cookie). */
export const SESSION_API_PATHS = {
  /** `GET`: every signed-in browser. */
  list: '/api/sessions',
  /** `DELETE`: sign one browser out; its event streams close. */
  session: (id: string) => `/api/sessions/${id.startsWith(':') ? id : encodeURIComponent(id)}`,
  /** `POST`: sign out every browser except the caller's own (with the token: every browser). */
  revokeOthers: '/api/sessions/revoke-others',
  /** `POST`: sign the calling browser out and clear its cookie. */
  signout: '/api/sessions/signout',
} as const;

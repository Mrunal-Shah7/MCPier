# Plan: Sign in another browser from the dashboard

**Status:** Merged (PR 38; agreed by the owner, 2026-12-24)
**Triage:** [TR-057](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `feature/sign-in-another-browser` from `main`
**EGM review:** plan 2026-12-24: 2 blocker, 12 major, 3 nit; 15 fixed, 0 contested, 2 escalated, 0 declined

## Detailed Implementation Plan

### What exists and is reused

- `POST /api/session/code` (`DASHBOARD_API_PATHS.sessionCode`, `packages/core/src/gateway/dashboard-routes.ts`)
  answers `SessionCodeResponse` (`packages/shared/src/dashboard-api.ts`): `{ code, path, expiresInSeconds }`, where
  `path` is `/auth/handoff?code=<code>`, relative to the gateway's origin. Every `/api` route accepts the browser's
  session cookie as well as the token (`requireAuth` in `app.ts`), so the dashboard may call it.
- Dashboard pages asked for on `localhost` redirect to `127.0.0.1` (`app.ts`), so in the dashboard
  `window.location.origin` is always `http://127.0.0.1:<port>`. The link is `window.location.origin + path`.
- A new session raises `sessions_changed`, and the dashboard refetches the list (`lib/queries.ts`): the list
  updates live with no change.
- The request log records the path only, never the query string (`logAdminRequests` in `app.ts`), so the code is
  not logged.
- `CopyButton` (`components/common.tsx`) and `Dialog`, `DialogContent`, `DialogHeader`, `DialogTitle`,
  `DialogDescription` (`components/ui/dialog.tsx`).

### Files that change

| File | Change |
|---|---|
| `apps/web/src/components/common.tsx` | edited: `CopyButton` gains an optional `copiedText?: string` (default `'Copied'`) used in place of the fixed `'Copied'`; existing callers are unchanged. |
| `apps/web/src/components/sign-in-link-dialog.tsx` | new: `export function SignInLinkDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void })`, details below. |
| `apps/web/src/components/signed-in-browsers.tsx` | edited: the button, the InfoTip text and the doc comment, details below. |
| `apps/web/test/sessions.test.tsx` | edited: three tests, below. |
| `packages/core/test/sessions-api.test.ts` | edited: one test, below. |
| `docs/system-review/10-platform.md` | edited: a "Planned changes" row `023 \| full \| Sign in another browser from Settings → Security \| TR-057 \| building`; the "Dashboard sign-in" bullet gains ", or the dashboard's Sign in another browser dialog (`components/sign-in-link-dialog.tsx`), which asks for the same code with the browser's session". |
| `README.md` | edited: the paragraph that starts "Bookmark **`http://127.0.0.1:47800/`**" gains: "To sign in another browser or a private window, use Settings → Security → **Sign in another browser** and paste the link there." |
| `docs/triage.md`, `docs/handover.md`, `docs/README.md` | edited: TR-057's state; the "In progress" line for the branch; the change index line. |
| `docs/changes/023-sign-in-another-browser/plan.md`, `build.md` | this plan's status and "Decided while building"; the build note (new). |

Migrations: none.

### The dialog

- Built on `Dialog`. Title "Sign in another browser"; description "Open this link in another browser or a private
  window on this computer. It works once, for the next 60 seconds."
- The code is asked for with `useMutation({ mutationFn: () => api.post<SessionCodeResponse>(DASHBOARD_API_PATHS.sessionCode) })`,
  called from the **Sign in another browser** button's click (in `signed-in-browsers.tsx`, which then opens the
  dialog) and from **New link**, never from an effect (React StrictMode runs effects twice in development, which
  would make two codes). The link is kept in the mutation's state only: no query cache, no URL, no `console`.
- When the answer arrives the dialog sets a deadline, `Date.now() + expiresInSeconds * 1000`, and a 1-second
  `setInterval` that re-reads `Date.now()`; the interval is cleared when the remaining time reaches 0 and in the
  effect's cleanup (the dialog content unmounts when it closes).
- While pending: the field shows "Making a link…", Copy and New link are disabled. On error: the field is empty,
  the error's `describeError(error).message` shows in the dialog below the field (`role="alert"`), New link stays
  enabled, no countdown.
- With a link: a read-only `Input` (label "Sign-in link", visually hidden) holding the full link; `CopyButton` with
  `label="Copy the sign-in link"` and `copiedText="Link copied"`; the text "Expires in m:ss" (seconds
  zero-padded, starting at "Expires in 1:00", `aria-live="polite"` updated once a second).
- Expired (remaining time 0 or less): the input is `disabled` with an empty value and `aria-describedby` pointing at
  the text "This link has expired"; the Copy button is not shown.
- **New link** (`variant="outline"`) is shown at all times; it asks for a new code, replaces the link and restarts
  the countdown.

### The panel

- The InfoTip text becomes: "Each browser stays signed in for 30 days after it was last used. To sign in another
  browser or a private window, use Sign in another browser below, or run: mcpier open". The doc comment says the
  same.
- The lone "Sign out all other browsers" button (rendered only when another browser is signed in) is wrapped in
  `<div className="flex flex-wrap gap-2">` together with a new `Button variant="outline" size="sm"` **Sign in
  another browser**, which comes first and is always shown.

### Order of work

1. API test (below). It should pass with no code change, since `/api/session/code` accepts a session cookie. If
   it fails, stop and ask the owner: the spec says no API change.
2. `CopyButton`'s `copiedText` and the dialog, with the three web tests; then `pnpm typecheck` and
   `pnpm exec vitest run apps/web/test/sessions.test.tsx`.
3. The panel's button and InfoTip; the same checks.
4. Docs, README, build note; the full checks; the walk.

### Tests

- `packages/core/test/sessions-api.test.ts`, in `describe('the session routes')`: "a code asked for by a signed-in
  browser signs another browser in": `before = (await list()).sessions.length`; `first = await signIn()`; POST
  `/api/session/code` with only `cookie: first.cookie` (no `Authorization`) answers 200 with `cache-control:
  no-store`; GET its `path` with no cookie and `redirect: 'manual'` answers 302 with a new `mcpier_session` cookie
  different from the first (pushed into `tokens`, so the file's leak check covers it); `/api/status` with the new
  cookie answers 200; the list then has `before + 2` sessions, the first still among them.
- `apps/web/test/sessions.test.tsx` (each with `vi.useFakeTimers({ shouldAdvanceTime: true })`,
  `const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })`, `vi.useRealTimers()` in `afterEach`,
  `vi.stubGlobal('location', { ...window.location, origin: 'http://127.0.0.1:47800' })`, and a route
  `'POST /api/session/code'` that answers `{ code: 'c0de<n>', path: '/auth/handoff?code=c0de<n>', expiresInSeconds: 60 }`
  with a counter `n`):
  - "Sign in another browser shows a one-time link with Copy and a countdown" (AC-1): the field's value is
    `http://127.0.0.1:47800/auth/handoff?code=c0de1`; "Expires in 1:00"; New link is shown; clicking Copy puts the
    link on the clipboard and the button reads "Link copied"; the button is there with one browser signed in.
  - "the link expires after 60 seconds and New link makes another" (AC-4): after `act(() =>
    vi.advanceTimersByTime(60_000))` the field is disabled and "This link has expired" shows; New link makes a
    second POST and the field holds `…code=c0de2`.
  - "closing the dialog stops its countdown": open, close (Escape), advance 60 seconds: `vi.getTimerCount()` is 0
    and there was one POST (Copy is not clicked here, so its 2-second timer does not count).

### Risks

- **The code ends up somewhere it should not:** the dialog never writes it to the dashboard's URL (no route,
  query or hash change) and never passes it to `console`; the gateway logs paths without query strings. The walk
  searches the test gateway's log for the code. Riskiest step: 2 (the only new code that handles the code).
- **A timer left running after the dialog closes:** covered by "closing the dialog stops its countdown".
- **The spec says opening the link in the same browser makes "a new session"**: the code renews that browser's
  session instead (`app.ts`, the hand-off; test "the hand-off renews the session…" in `sessions-api.test.ts`), so
  no new row appears. No code change; the spec was corrected (owner, 2026-12-24).
- **The spec calls the page for a used or expired link "the sign-in page"**: it is the "link no longer valid"
  page (`LINK_INVALID_PAGE`), which tells the user to run `mcpier open`. No code change; the spec was corrected (owner, 2026-12-24).

### Proof

| Criterion | Shown by |
|---|---|
| AC-1 | `sessions.test.tsx`: "Sign in another browser shows a one-time link with Copy and a countdown" |
| AC-2 | `sessions-api.test.ts`: "a code asked for by a signed-in browser signs another browser in"; the walk (Chrome private window) |
| AC-3 | `dashboard-auth.test.ts`: "a used, expired, unknown or malformed code gets the same page" (existing) |
| AC-4 | `sessions.test.tsx`: "the link expires after 60 seconds and New link makes another" |

Commands: `pnpm typecheck`, `pnpm lint`, `pnpm format:check` (the untracked `MCPier-redesign.html` is the known
exception), `pnpm test`, `node scripts/check-docs.mjs`.

Walk: a test gateway with `MCPIER_HOME=<temp>`, `MCPIER_PORT=47811`, `MCPIER_TEST_FORBIDDEN_HOME` set to the real
data directory and `MCPIER_TEST_CLIENT_ROOT=<temp>`, started with `node apps/cli/dist/mcpier.js start --no-open`.
Make a link, open it in a Chrome private window, see the new session listed live, sign it out from the first
browser (the way back). Let a link expire and make a new one. Open a link in the first browser (its session is
renewed). Restart the gateway with the dialog open, then New link. Search `<MCPIER_HOME>/logs` for the code (not
found).

### Rejected alternatives

- **A new API that returns a full URL:** the dashboard already knows its origin; the existing endpoint is enough.
- **Asking for the code when the dialog mounts:** StrictMode would ask twice in development.

## Decided while building

- `SignInLinkDialog` takes no props and renders its own **Sign in another browser** button, which opens the
  dialog and asks for the code in the same click (the plan had the panel hold the button and pass `open` and
  `onOpenChange`). It keeps the code request on the click and the mutation's state inside one component.

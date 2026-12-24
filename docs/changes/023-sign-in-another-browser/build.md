# Build note: Sign in another browser from the dashboard (TR-057)

Branch `feature/sign-in-another-browser`, from `main` at `adca040`. Built 2026-12-24; merged in PR 38, released in 2.4.0.

## Problem

The dashboard opened signed in only in the default browser (`mcpier open`). Another browser or a private window
needed `mcpier open --print-url` in a terminal.

## Cause

Not a bug: the dashboard had no way to make a sign-in link.

## Change

- Settings → Security → Signed-in browsers has **Sign in another browser** (always shown, before "Sign out all
  other browsers"). It opens a dialog with a one-time `http://127.0.0.1:<port>/auth/handoff?code=…` link, **Copy**
  ("Link copied"), "Expires in m:ss", "This link has expired" at zero, and **New link** at all times.
- The dialog asks `POST /api/session/code` with the browser's session, the endpoint `mcpier open` uses; no gateway
  change. The code is requested on the click only and kept in the component.
- `CopyButton` gained `copiedText`. The panel's InfoTip, the README and the platform review mention the button.
- Spec revised by the owner (from the plan's EGM review): the same browser's session is renewed, not a new one;
  AC-3's page is the "link no longer valid" page. Both are what the code already did.

## How it was checked

- `packages/core/test/sessions-api.test.ts`: "a code asked for by a signed-in browser signs another browser in"
  (AC-2): passed without any gateway change, as the plan expected.
- `apps/web/test/sessions.test.tsx`: the link with Copy and countdown (AC-1), expiry and New link (AC-4), closing
  stops the countdown. AC-3: the existing `dashboard-auth.test.ts` case.
- `pnpm test:only`: 1690 passed, 5 skipped, 3 failed (`account-commands.test.ts`, `sessions-start.test.ts`,
  `tester.test.tsx`); all three files pass when run alone (30 passed): the known timing failures under load
  (TR-016). `pnpm typecheck`, lint, Prettier on the changed files and the docs check: clean.
- Walk on a test gateway (temporary `MCPIER_HOME`, port 47811, both test guards), in the app's built-in browser:
  the dialog showed the link and "Expires in 0:58"; the link opened by a second, cookie-less client (curl, as
  Firefox) answered 302 and its cookie worked; the list showed "Firefox on Windows" live; using the link again
  answered 400; that session was signed out from the first browser (the way back); a link left open expired
  ("This link has expired", field empty, no Copy); with the dialog open the gateway was stopped and started, and
  New link made a working link; opening a link in the same browser left one session listed (renewed); the code
  did not appear in the gateway log.

## Found while building

- `SignInLinkDialog` renders its own trigger button instead of taking `open` from the panel (recorded in the
  plan's "Decided while building").

## Not checked

- A real second browser or a Chrome private window: the walk used the built-in browser and a cookie-less client,
  because signing a test gateway in through Chrome would sign the owner's own dashboard out (TR-051, the cookie is
  per host).
- Light mode and a phone-width window for the dialog.

## Way back

Revert the branch's commits; no data, setting or API changes.

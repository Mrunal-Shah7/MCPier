# 10. Platform

_2026-12-10. Made from the code, SPEC.md (2.0.0, sections 3, 6.4, 7.3 and 9) and README.md. Marks: see
[README.md](README.md)._

## Planned changes

| Change | Kind | What will change | Triage | State |
|---|---|---|---|---|
| [049](../changes/049-update-from-dashboard/spec.md) | full | Update now in the dashboard, `mcpier update` | TR-101 | built (`feature/update-and-registry`) |
| [040](../changes/040-add-skill-dialog/build.md) | light | A dialog is never taller than the window; its buttons stay in sight | TR-093 | merged (PR 49) |
| [031](../changes/031-linux/spec.md) | full | MCPier on Linux | TR-075 | merged (PR 44) |
| [034](../changes/034-own-skills/spec.md) | full | A Skills page; `skills` in `config.json`; files in `<data>/skills/` | TR-079 | merged (PR 44) |
| [028](../changes/028-server-skills/spec.md) | full | A Skills tab; migration 9; three routes; the drawer's section is called Changes | TR-071 | merged (PR 44) |
| [033](../changes/033-meta-tool-texts/spec.md) | full | Settings → Tools & search gets Texts for the model; one new route | TR-078, TR-080 | merged (PR 44) |
| [032](../changes/032-mcp-sdk-2-6/build.md) | light | MCP SDK 2.6.0 | TR-077 | merged (PR 44) |
| [029](../changes/029-tool-change-review/spec.md) | full | Migration 8 (`seen_lists`, `seen_versions`); a Tool changes section in the notifications drawer | TR-073 | merged (PR 44) |
| [025](../changes/025-debug-run-fixes/build.md) | light | The debug run's bugs | TR-059 to TR-066 | built (`fix/debug-run-59`) |
| [005](../changes/005-ui-review-fixes/spec.md) | full | 500s name the cause and log; sidebar from 1024 px; palette actions and tools | TR-024, TR-029, TR-033 | merged (PR 22) |
| [010](../changes/010-official-logo/build.md) | light | The logo (`Logo.png`) as favicon, sidebar brand, sign-in and status pages' mark, README header | TR-042 | merged (PR 28) |
| [009](../changes/009-images-in-results/spec.md) | full | A new admin route serving a call's stored images | TR-043 | merged (PR 28) |
| [012](../changes/012-redesign/build.md) | light | The owner's redesign: violet theme, Geist fonts, new shell (sidebar search, gateway card, header breadcrumb, sidebar toggle), Servers overview tiles, and the new SVG mark as logo | TR-045 | merged (PR 31) |
| [013](../changes/013-redesign-features/build.md) | full | The prototype's new features: Servers grid and search, the notifications drawer (replacing the header pills), Refresh, Settings and Clients as tabs; no screen index (owner) | TR-046 | merged (PR 31) |
| [017](../changes/017-dashboard-polish/build.md) | light | Sidebar width per the design, one animation system for overlays (Motion), the hand cursor on every control, a solid header | TR-050 | merged (PR 33) |
| [023](../changes/023-sign-in-another-browser/build.md) | full | Sign in another browser from Settings → Security | TR-057 | merged (PR 38) |

## What it is for

Everything the other modules stand on: the gateway process and its lifecycle, the data directory, the admin API
and its protection, dashboard sign-in, the stdio bridge, settings, autostart, the update check, `doctor`, and the
npm package.

## Who uses it, and where

- **People:** the user; MCP clients that launch the stdio bridge.
- **Screens:** the dashboard shell (`apps/web/src/components/layout.tsx`), `/settings`
  (`apps/web/src/pages/settings.tsx`, `components/signed-in-browsers.tsx`), the not-signed-in page
  (`pages/not-signed-in.tsx`) [code]
- **CLI:** `mcpier start|stop|status|open|stdio|bridge|autostart|sessions|settings|doctor`
  (`apps/cli/src/commands/`, `apps/cli/src/doctor/`) [code]
- **Backend:** `packages/core/src/gateway/` (gateway, app, main, events, handoff, dashboard-routes,
  session-routes, web), `sessions.ts`, `admin-token.ts`, `data-dir.ts`, `pid-file.ts`, `update.ts`, `autostart.ts`,
  `install.ts`, `logger.ts`, `platform/` (windows and fake); packaging in `scripts/` [code]

## How it works

- **One process:** the CLI build is also the gateway entry; `mcpier start` runs it in the background (or
  `--foreground`), bound to `127.0.0.1` (`BIND_ADDRESS`), port 47800 by default (`DEFAULT_PORT`); overrides
  `MCPIER_PORT`, `MCPIER_HOME`, or `start --port/--home` [code]. Run on 2026-12-10 with a temporary home and port
  47801: started, `status` and `/healthz` answered [observed].
- **Data directory:** `MCPIER_HOME`, else `%LOCALAPPDATA%\MCPier`; on creation, inherited permissions are removed
  and access granted only to the user and SYSTEM [code; SPEC.md 3.3].
- **Admin API** (`/api`): the admin token from the `admin-token` file as `Authorization: Bearer`, or a browser
  session cookie; one error shape `{ error: { code, message } }` [code].
- **Dashboard sign-in:** `mcpier open` gets a one-time code (`POST /api/session/code`) and opens
  `/auth/handoff?code=…`, or the dashboard's Sign in another browser dialog
  (`components/sign-in-link-dialog.tsx`), which asks for the same code with the browser's session; the browser gets cookie `mcpier_session`, 30 days after last use
  (`SESSION_IDLE_DAYS`), at most 20 sessions (`SESSION_LIMIT`), stored as a SHA-256 hash in `sessions.json`
  [code]. Sign out: `/auth/signout`, `/api/sessions/*`, `mcpier sessions revoke` [code].
- **Public routes** (outside `/api`): `/healthz`, `/mcp` and everything under `/mcp/`, `/auth/handoff`,
  `/auth/signout`, `/auth/connect`, `/oauth/callback` and its stylesheet, and the dashboard files [code].
- **Dashboard responses** carry a strict CSP (`default-src 'none'; script-src 'self'; style-src 'self'; …`),
  `nosniff`, `no-referrer`, `X-Frame-Options: DENY` (`gateway/app.ts`) [code]. The status pages (OAuth callback,
  used sign-in links) allow only their stylesheet and the gateway's own images (`img-src 'self'`, for the logo and
  favicon; `gateway/oauth-page.ts`) [code].
- **Logo:** the owner's redesign mark (TR-045). The dashboard draws it inline in theme colours
  (`apps/web/src/components/brand.tsx`, with the sidebar's gateway drawing); `apps/web/public/` holds
  `favicon.svg` (the mark on a violet tile) and `favicon.ico`, `favicon.png`, `apple-touch-icon.png` and
  `logo.png` rendered from it; `assets/logo.png` is the tile at 512 px for the README [code].
- **Look:** theme tokens in `apps/web/src/index.css` (violet accent, Geist and Geist Mono bundled through
  `@fontsource-variable`, light and dark); the shell in `components/layout.tsx`: sidebar with Quick search
  (Ctrl K), grouped navigation, the gateway card (status, endpoint copy, version) and Sign out; header with a
  sidebar toggle (not stored), breadcrumb, live status, Refresh (`components/refresh-button.tsx`: refetches
  the active queries), the notifications bell and drawer (`components/notifications.tsx`: approvals, sign-ins,
  servers not running, config problems, the update notice, the gateway's state) and the theme switch. Settings
  is in five tabs (`?tab=tools|security|backups|system`) over one form [code].
  The sidebar is `--sidebar-width` (202, 224 or 245 px by window width). Overlays are animated by Animate UI's
  Motion only, never also by tw-animate classes; sheets carry `data-side`. Every enabled control shows the
  hand cursor (a base rule in `index.css`) [walked, TR-050].
- **Live updates:** one SSE stream `GET /api/events` (snapshot, then typed events, 25-second heartbeat) [code;
  SPEC.md 8].
- **Settings:** `GET|PATCH /api/settings`, unknown keys kept; `mcpier settings set <key> <value>` [code].
- **stdio bridge:** `mcpier stdio` starts the gateway if needed and relays a client's stdio to `/mcp` (or a
  profile's path) (`apps/cli/src/bridge.ts`) [code].
- **Autostart:** a hidden logon task through Task Scheduler; refused under npx (`platform/windows/task-scheduler.ts`,
  `GET /api/autostart`) [code].
- **Update check:** once a day, `https://registry.npmjs.org/mcpier-gateway`, gateway only, off with
  `updateCheck: false`; never under the test guard (`packages/core/src/update.ts`); `GET /api/update`,
  `POST /api/update/{check|dismiss}` [code].
- **Updating:** `POST /api/update/install` (Update now) and `mcpier update` install the version that the check found, with npm, into the
  folder MCPier runs from, while it runs (`packages/core/src/self-update.ts`). The new version must answer `--version`; its hidden
  `mcpier finish-update` then stops MCPier, starts it again and puts the old version back when it does not come up within a
  minute (`apps/cli/src/commands/update.ts`). The result is in `update-result.json`. The helper is nobody's child, so that a forced stop
  does not end it (`platform/orphan.ts`). Only for `npm install -g` in a folder the user may write to, not in the foreground; elsewhere the reason and the command are shown [tested: `self-update.test.ts`, `update.test.tsx`; walked:
  `scripts/smoke-update.mjs`, TR-101].
- **doctor:** install, environment, data directory, gateway, secrets and OAuth, servers and clients checks, each
  with a fix; works without a running gateway (`apps/cli/src/doctor/checks.ts`) [code].
- **Package:** `pnpm package:pack` bundles CLI and gateway with rolldown into `dist/package` and packs
  `dist/mcpier-gateway-<version>.tgz`; install modes `repo`, `global`, `npx` (`scripts/build-package.mjs`,
  `packages/core/src/install.ts`) [code].
  npm shows the one description of the project and links to <https://mcpier.mrunal.tech/> (change 036; from the
  release after 2.5.0) [tested: `test/package.test.ts`].

## Rules it enforces

- MCPier updates itself only by a click or a command, one at a time, and only to the version it found itself [tested: `self-update.test.ts`].
- Host and Origin are checked on every request before any route logic; a test walks every registered route and
  fixes the list of public routes (`packages/core/test/security-review.test.ts`) [tested].
- The admin token never appears in a URL, cookie, browser storage or log [code; SPEC.md 7.3].
- Tests refuse the real data directory (`MCPIER_TEST_FORBIDDEN_HOME`, `test/setup.ts`) [code].
- Code of one system stays in `packages/core/src/platform/windows` or `platform/linux` [tested: `platform.test.ts`].

## Since change 025

- All of a browser's dashboard tabs share one event stream; another tab takes over when the one holding it closes [tested:
  `debug-run.test.tsx`; observed with eight tabs].
- An error while drawing a page shows a message there and leaves the sidebar [tested: `debug-run.test.tsx`].
- The CLI finds the gateway on the port it really uses after the setting changed [tested: `port-change.test.ts`].

## Since change 029

- `mcpier.db` is at version 8. The migration reads the tool cache; a row it cannot read is skipped, so it does not set the
  database aside [tested: `migration-8.test.ts`; walked from 2.5.0].
- The notifications drawer has a section for changes (Tool changes, now Changes), one line for each server that is not silenced [tested:
  `notifications.test.tsx`; walked].

## Since change 033

- Settings → Tools & search has the panel **Texts for the model** (`components/meta-texts.tsx`): each text has its own
  Save, apart from the page's save bar; leaving with a changed one asks, once for both [tested: `meta-texts.test.tsx`].
- `metaDescriptions` is the one setting `PATCH /api/settings` merges, text by text (`null` removes one); every other
  setting is replaced whole [tested: `meta-texts.test.ts`].
- `mcpier settings` and the `--json` of `settings set` and `restore` write out invisible and control characters
  (`printJsonSafe`, `apps/cli/src/format.ts`) [tested: `exec.test.ts`, `backup-commands.test.ts`].

## Since change 028

- `mcpier.db` is at version 9: `calls.skill`, `seen_versions.earlier_warning`, `skill_cache`, `skill_findings` [tested:
  `migration-9.test.ts`].
- The server's page has the tab Skills; the drawer's section is now Changes, with one line a server for tools, skills and
  instructions [tested: `server-skills.test.tsx`, `notifications.test.tsx`].

## Since change 034

- The page Skills (`/skills`) shows the owner's skills and, below, the servers'. API: `GET|POST /api/skills`, `POST /api/skills/preview`,
  `POST /api/skills/check`, `PATCH|DELETE /api/skills/:name`, `GET …/file?file=` [tested: `own-skills.test.ts`, `skills-page.test.tsx`].
- `config.json` has an entry for each; its files are in `<data>/skills/skill-<name>.json`. No path of a skill becomes a path on this
  computer [tested: `own-skills.test.ts`].
- GitHub is asked at two fixed hosts, never through a redirect to another; daily while the update check is on [tested: `own-skills.test.ts`].

## Since change 031 (Linux)

- What differs between the systems is behind `platform/types.ts`: processes, files, secrets, autostart, and the rules for
  commands, paths, environment and client folders (`SystemRules`). `getPlatform` refuses any other system [tested:
  `platform.test.ts`].
- **Processes:** each stdio server leads a session of its own; that session and its descendants are the server. They are
  told from another process with the same id by their start in clock ticks. A process that leads no session is ended without
  its session [tested: `linux-processes.test.ts`]. The guard is `sentinel-linux.js` [tested: `orphans.test.ts`].
- **Data directory:** `~/.local/share/mcpier`, 700, restricted again at every start; when that fails MCPier does not start
  [tested: `linux-files.test.ts`].
- **Autostart** is the systemd user service `mcpier`. `enable` first asks systemd whether it answers, then stops what runs and
  starts the service; when it does not come up, what was installed and what ran are put back. `start` and the bridge use the service of their data directory; `stop` asks MCPier first
  [tested: `linux-service.test.ts`, `service-commands.test.ts`, both also with a real test service].
- **No browser:** `start`, `open` and `auth login` print an `ssh -L` command and the link [tested: `tunnel.test.ts`].
- **Root** is a warning at `start`, in `doctor` and in the log.
- `/api/status` has `system`; the dashboard's words follow it. The page for a browser that is not signed in names neither.
- **doctor** on Linux has `secret-store`, `secret-key`, `service`, `service-state`, `linger`, `service-path`, `root` [tested:
  `doctor.test.ts`].

## Problems found

| # | Problem | Status |
|---|---|---|
| 1 | Two CLI tests could not start a gateway (`listen EACCES` on a random port) on 2026-12-10 (TR-003) | open |
| 2 | Seven end-to-end steps in `test/e2e/dashboard.test.ts` fail, apparently after the dashboard redesign (TR-002) | fixed, change 003 |
| 3 | Errors shown as "Internal error. See the gateway log" without the cause (TR-024) [observed] | fixed, change 005 |
| 4 | Header and Servers table crowd at 768 px (TR-029) [observed] | fixed, change 005 |
| 5 | The command palette has no actions or tools (TR-033) [observed] | fixed, change 005 |

## Questions

None yet.

## How to test it

Checklist: [00-smoke.md](checklists/00-smoke.md) rows S-01, S-02 and S-16. Tests:
`packages/core/test/gateway.test.ts`, `admin-api.test.ts`, `dashboard-auth.test.ts`, `dashboard-routes.test.ts`,
`dashboard-events.test.ts`, `sessions.test.ts`, `sessions-api.test.ts`, `security-review.test.ts`,
`data-dir.test.ts`, `autostart.test.ts`, `update.test.ts`, `platform.test.ts`, `apps/cli/test/*`, `test/package.test.ts`,
`test/safety.test.ts`, `test/e2e/dashboard.test.ts`.

## Not yet checked

Start, sign-in, sign-out and stop walked by the smoke checklist on 2026-12-10 ([run](../runs/2026-12-10-smoke.md)) [observed]. The command palette (Ctrl K, `apps/web/src/components/command-palette.tsx`) is not described yet.
`pnpm package:pack` and `scripts/smoke-install.mjs` not run in this setup; autostart not tried on the real account.

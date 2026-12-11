# Build note: Fix what the dashboard review found (TR-019 to TR-034, TR-007 to TR-010, TR-015)

Branch `fix/ui-review`, from `main` (`b1d6b1b`). Built 2026-12-11. Merged as PR 22 (merge `e18fa9e`).

## Problem

The 2026-12-11 review of every dashboard screen ([run log](../../runs/2026-12-11-ui-review.md)) found TR-019 to
TR-033; the owner added TR-034 (Tools and Try a tool start blank) and asked for every found bug up to TR-033 to be
fixed, which also takes in the open TR-007 to TR-010 and TR-015.

## Change

What each item now does is in [spec.md](spec.md); where it is in the code is in [plan.md](plan.md). In short:

- **Dashboard:** Tools → Search and Try a tool list every tool, with a server filter (TR-034); Try a tool does not
  run a form with problems and keeps the schema dump behind Raw response (TR-025); Add server names what is
  required, offers a slug and Split it (TR-020, TR-021); Paste JSON offers a free name (TR-022); the server page
  and the Servers attention row drop Restart and Try again for a missing command (TR-023) and the duplicate Quick
  actions (TR-031); the sidebar shows from 1024 px (TR-029); the palette finds actions and tools (TR-033); short
  client paths, a wide profile picker, a wrapping endpoint (TR-030); wording (TR-032); the dialog background
  colour (TR-007); "just now" (TR-010); the Settings port note (TR-009); suggested registry searches and two icons
  at a time (TR-019, TR-028).
- **Gateway:** a missing command is a permanent `error` (TR-023); a 500 names its cause and the log
  (TR-024); Calls stats count like Usage (TR-026, TR-008); `search_tools` cuts weak matches, "did you mean" does
  not (TR-027); registry search ranks the first 300 matches (TR-028); an icon waits at most 2.5 s (TR-019); stdio
  snippets carry `--home` and `--port`, and `mcpier stdio` accepts them (TR-009); the approval message uses the
  port in use (TR-009); TR-015's five fixes.
- **Tests that were already broken on `main`:** `apps/cli/test/cli.test.ts` and `packages/core/test/gateway.test.ts`
  expected version 2.0.0 since the 2.1.0 release (PR 21); they now read the version from `package.json`.

## Decided while building

- Every choice the review left open is in spec.md, "Assumptions" (A-1 to A-6). The owner has not seen them.
- The search cutoff (A-2) also hid "Did you mean" suggestions (`profiles-scope.test.ts`); suggestions now use a
  loose ranking.
- Paste JSON offers rename and edit, not replace (A-4).
- The spec and plan were written with the build, on the owner's instruction to fix everything; their EGM reviews
  were skipped and are offered with the pull request.

## How it was checked

- **Commands** (2026-12-11, this branch): `pnpm typecheck` clean; `pnpm lint` clean; `pnpm format:check` "All
  matched files use Prettier code style!"; full `pnpm test`: 130 files passed, 1 skipped; 1644 tests passed, 5
  skipped, none failed (the Edge end-to-end test included).
- **Failed before the fix, pass after** (each run against the old code with the new test): TR-023
  (`manager.test.ts`: 4 retries before, 0 after), TR-026 (`call-log.test.ts`), TR-027 (`meta-search.test.ts`, two
  tests), TR-015 (`approvals.test.ts` late approval; `backup.test.ts` short tag). The other new tests cover new
  behaviour: `add-server.test.tsx` (required fields, Split it, Import it as files-2, helpers), `tester.test.tsx`
  (picker, server filter, blocked run, schema behind Raw response), `pages.test.tsx` (Search list, palette, short
  paths, attention row, "just now"), `server-detail.test.tsx`, `authorization.test.tsx`, `code-mode.test.tsx`,
  `registry.test.ts` (ranking), `registry-api.test.ts` (slow icon: 503 then 200), `admin-api.test.ts`
  (`internalErrorMessage`), `backup.test.ts` (`keepStricter`), `packages/shared/test/connect.test.ts` (bridge
  arguments), `connectors.test.ts` (permanent).
- **Hands-on:** [walk of change 005](../../runs/2026-12-11-ui-review-fixes.md) in the owner's Chrome and the
  built-in browser at 768 px: 11 rows pass, 1 blocked. Two slips found there were fixed and walked again (the
  attention row's Restart, the client path ending cut off). The way back: Add server cancelled, a delete cancelled.

## Found while building

- TR-035: once, dashboard requests waited 31-41 s in the browser while the gateway answered in milliseconds.
- The version tests above, broken since PR 21 (the release was checked with the smoke install, not `pnpm test`).

## Not checked

- Paste JSON's rename in the running product (the preview needs Credential Manager, refused under the test guard);
  covered by `add-server.test.tsx` only.
- Registry icons from real websites, and the stall TR-019 described with them: the fix is tested against a slow
  fake host (`registry-api.test.ts`); the dashboard's two-at-a-time limit has no automated test.
- The icon limiter hand-over (TR-015, `registry/icons.ts`): no test reproduces the race; read only.
- A restore that hits `keepStricter` or skips a bad profile name, end to end (unit-tested only).
- `mcpier stdio --home --port` launched by a real client app.
- Light theme and phone width for the changed screens.

## Way back

Revert the merge commit. No data or config format changed; a stored backup or config reads the same.

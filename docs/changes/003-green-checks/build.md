# Build note: Make the checks pass (TR-002, TR-004, TR-005)

Branch `fix/green-checks`, from `main`. Built 2026-12-11. Merged as PR 20 (merge `4e0fe80`).

## Problem

On `main`, `pnpm lint`, `pnpm format:check` and `pnpm test` failed, so none of them could tell a new problem from
the old ones.

## Cause

- **TR-002:** the Edge end-to-end test (`test/e2e/dashboard.test.ts`) was not updated for the dashboard redesign of
  PRs 7 to 17: the sidebar link "Call log" became "Calls"; dropdowns are drawn comboboxes, not `<select>`; the call
  detail's "Open in Tester" became "Run again in Try a tool" (opening `/tools?tab=try`); the Clients page's Manual
  setup shows one app per tab; the client card's "Import…" became "Import N servers…"; the Calls page keeps the
  profile filter under "More filters"; a registry result opens with its "More details" button.
- **TR-004:** `eslint .` linted the cycle kit's `scripts/check-docs.mjs` (two empty `catch {}` blocks).
- **TR-005:** `core.autocrlf=true` checks files out with CRLF line endings while Prettier expected LF; the kit's
  markdown and scripts were also checked; two test files merged in PR 17 were not formatted.

## Change

- **Tests:** `test/e2e/dashboard.test.ts`: the new names and controls above, a `choose()` helper for the drawn
  dropdowns, and the final console check allows the registry icon's 404 on the registry tab (see "Decided while
  building").
- **Config:** `.prettierrc.json` `endOfLine: "auto"`; `.prettierignore` and `eslint.config.js` leave out the cycle
  kit's documents and scripts (they keep the kit's own format, as `SPEC.md` already was).
- **Formatting:** `apps/cli/test/backup-commands.test.ts`, `apps/web/test/backup.test.tsx` run through Prettier.
- **Docs:** CLAUDE.md commands table, system map, triage TR-002, TR-004, TR-005.

No product code changed.

## Decided while building

- When a registry result has no icon, `GET /api/registry/icon` answers 404 (asserted in
  `packages/core/test/registry-api.test.ts`), and the browser logs that as a console error. The end-to-end test now
  allows that one 404 on the registry tab, as it already allowed the signed-out 401s. The other way would be to
  answer 204 instead of 404; that changes the API, so it is left to the owner.

## How it was checked

- **Commands** (2026-12-11, on this branch): `pnpm typecheck` clean; `pnpm lint` clean; `pnpm format:check`
  "All matched files use Prettier code style!"; `test/e2e/dashboard.test.ts` alone: 18 passed, 1 skipped (the
  entry used only when Edge is missing). Full `pnpm test`: 1615 passed, 4 failed, 5 skipped. The 4
  (`account-commands`, `authorization`, `clients`, `tester` tests) time out under the full suite's load and pass
  alone (41 of 41); `clients` and `tester` pass alone on `main`'s code too. Logged as TR-016.
- **Hands-on:** none: only tests and tool configuration changed.

## Found while building

- TR-016: four tests time out only under the full suite's load.

## Not checked

- `pnpm format:check` on a checkout with LF line endings (the setting is `auto`, so both should pass).

## Way back

Revert the merge commit.

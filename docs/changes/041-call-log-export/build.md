# Build note: Export the call log (TR-094)

Branch `feature/export-and-backup-choices`, from `development` at `2c67d35`. Built 2026-12-28, merged (PR 49).

## Problem

The call log could be read in the dashboard only. What changes: [spec.md](spec.md).

## Cause

What was missing: a route that writes more than a page.

## Change

- **Gateway:** `store/call-export.ts` (JSON and CSV, a page at a time), two routes in `gateway/call-log-routes.ts`, where the filters of the lists became functions that the
  exports share; `bodiesOf` and `inner` in `store/call-log.ts`.
- **CLI:** `mcpier calls export` (`commands/calls.ts`).
- **Dashboard:** **Export…** on the Calls page (`components/export-log.tsx`).
- **Docs:** README, system review 06.

## How it was checked

- **New tests:** `call-export.test.ts` (450 calls over several pages, filters, a script's calls, bodies, CSV read back, formulas, the routes and their
  refusals), `calls-commands.test.ts`, two in `call-log.test.tsx`, and 5n in Edge, which downloads the file.
- **Walked** with the CLI: CSV with bodies, JSON to standard output, both read.
- **Reviewed** by a fresh reader. Fixed: a day given to `--since` or `--until` was taken for one in UTC; `;` splits cells in some countries' Excel; the name of
  the half-written file could belong to another file.
- **All five changes of this branch together:** type check, lint, format and docs check clean.
  - Ubuntu 24.04, full run: 1,841 passed, 54 skipped, none failed.
  - Windows, full run, with another program using the whole processor: 2,262 passed, 32 skipped, 4 failed (three of the time limits, and a header of a late
    request in `accounts-auth-types.test.ts`). The four files pass alone, that one four times in a row.
  - The packed file installed on Windows: 11 of 11 steps, with every command that the README shows.

## Found while building

- With the database out of use and a wrong filter at once, the lists now answer 409 instead of 400.

## Not checked

- Excel itself; the test reads the CSV with a reader of its own.
- If the sign-in has ended when Export is pressed, only the browser's list of downloads shows the failure.

## Way back

Revert the merge. Nothing is stored.

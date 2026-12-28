# Build note: pnpm and the website's build tools updated (TR-091)

Branch `feature/export-and-backup-choices`, from `development` at `2c67d35`. Built 2026-12-28, merged (PR 49).

## Problem

`pnpm audit --prod` reported 18 findings in tools that are not in the package, one of them critical.

## Cause

pnpm 12.9.1 and undici 8.12.1, both with published findings and fixed versions.

## Change

- `package.json` and the lock file: pnpm 12.31.0. An installed pnpm of another version fetches it by itself.
- The lock file: undici 8.14.1, for the website's build and the dashboard's tests.

## How it was checked

- `pnpm install --frozen-lockfile` with the pnpm that was installed before: it changes to 12.31.0 and installs.
- The website: 38 pages, 0 problems, 50 browser tests passed.
- **All five changes of this branch together:** type check, lint, format and docs check clean.
  - Ubuntu 24.04, full run: 1,841 passed, 54 skipped, none failed.
  - Windows, full run, with another program using the whole processor: 2,262 passed, 32 skipped, 4 failed (three of the time limits, and a header of a late
    request in `accounts-auth-types.test.ts`). The four files pass alone, that one four times in a row.
  - The packed file installed on Windows: 11 of 11 steps, with every command that the README shows.

## Found while building

- Without the new version in the lock file, pnpm 12.9.1 waited for ever when it should fetch 12.31.0. The lock file was written with 12.31.0 started through npm.

## Not checked

- 9 findings are left (2 high, 7 moderate), in `domutils` 3 and `css-what` 7. They belong to svgo, which makes our own SVG files smaller during the build; its newest version still asks for them.

## Way back

Revert the merge.

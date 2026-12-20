# Build note: Release 2.2.0 (TR-044)

Branch `chore/release-2.2.0`, from `main` at `aac2dc9`. Built 2026-12-15; merged in PR 30, published to npm by the owner.

## Problem

npm has `mcpier-gateway` 2.1.2 as `latest`; `main` holds PRs 28 and 29 on top of it.

## Cause

What was missing: a version for those changes. 2.2.0, a minor release, because it adds behaviour: the official
logo and favicon (TR-042, change 010), and images from tool results kept apart up to 2 MB per call, served by a
new admin route and drawn in the call detail, with database migration 7 (TR-043, change 009). Nothing a 2.1.2
setup relies on changes; the migration only adds a table and a trigger.

## Change

- `package.json` of the root and of `apps/cli`, `apps/web`, `packages/core`, `packages/shared`,
  `packages/test-fixtures`: `2.1.2` to `2.2.0`.
- `README.md`: the version badge and the `mcpier --version` line; the Call log feature and `storeCallBodies`
  lines mention images.
- Built `dist/mcpier-gateway-2.2.0.tgz` (git-ignored) with `pnpm package:pack`.
- Docs: triage TR-044, the docs index, the handover's In progress line (it named the merged
  `chore/record-pr-28`).

## How it was checked

- **Package:** `pnpm package:pack` exits 0. The tarball is 1.1 MB, 28 files, the logo files among them; its
  `package.json` says `2.2.0`.
- **Install smoke test:** `node scripts/smoke-install.mjs dist/mcpier-gateway-2.2.0.tgz`: "11 of 11 steps passed".
- **Checks on this branch:** type check, lint and format clean. `pnpm test`: 1670 passed, 5 skipped, 2 failed on
  timing under load (`authorization.test.tsx`, `account-commands.test.ts`: TR-016); the two files run alone: 16
  passed.
- `node scripts/check-docs.mjs`: no findings.

## Found while building

- Nothing.

## Not checked

- Publishing: the owner runs `npm publish ./dist/mcpier-gateway-2.2.0.tgz` (CLAUDE.md, Safety).
- Updating the owner's own gateway to 2.2.0 and its migration on the real database.

## Way back

Before publishing: close the pull request. After publishing: npm keeps a version once published; publish 2.2.1
with the fix, and `npm deprecate mcpier-gateway@2.2.0 "<reason>"` to warn people off it. `npm unpublish` works
only within 72 hours and is a last resort. A database migrated to 7 still opens with 2.1.2 (change 009's build
note, "Way back").

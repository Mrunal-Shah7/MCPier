# Build note: Release 2.1.1 (TR-038)

Branch `chore/release-2.1.1`, from `main` at `214bcae`. Built 2026-12-11. Merged as PR 24 (merge `61e7b29`).

## Problem

npm has `mcpier-gateway` 2.1.0 as `latest`; `main` holds PRs 22 and 23 on top of it.

## Cause

What was missing: a version for those changes. 2.1.1, a patch release, as the owner chose: the dashboard review's
fixes and small additions (change 005, TR-007 to TR-010, TR-015, TR-019 to TR-034), solid popups and quicker
animations (TR-036), and one Add server button on an empty Servers page (TR-037). Nothing an existing 2.1.0 setup
relies on changes: config, data and client entries stay valid. Bridge snippets generated from now on also carry
`--home` and `--port` (TR-009); older snippets keep working.

## Change

- `package.json` of the root and of `apps/cli`, `apps/web`, `packages/core`, `packages/shared`,
  `packages/test-fixtures`: `2.1.0` to `2.1.1`.
- `README.md`: the version badge and the `mcpier --version` line.
- Built `dist/mcpier-gateway-2.1.1.tgz` (git-ignored) with `pnpm package:pack`.

## How it was checked

- **Package:** `pnpm package:pack` exits 0. The tarball is 994 KB (2.1.0: 988 KB). Its `package.json` says `2.1.1`.
- **Install smoke test:** `node scripts/smoke-install.mjs dist/mcpier-gateway-2.1.1.tgz`: "11 of 11 steps passed"
  (global npm install and `npx`, `/mcp` for modern and legacy clients and a profile path, the dashboard in Edge,
  the stdio bridge, `doctor`; everything it made removed).
- **Checks on this branch:** type check, lint and format clean. `pnpm test`: 129 files passed, 1 skipped; 1643
  tests passed, 5 skipped, 1 failed: the end-to-end console check, on a designed 503 (TR-039, below). After that
  fix, `test/e2e/dashboard.test.ts` passed three runs in a row (18 passed, 1 skipped).

## Found while building

- TR-039: the end-to-end console check failed in 1 of 3 runs on a 503 from `/api/registry/icon`, the designed
  "still fetching, ask again" answer added by TR-019, landing after the walk left the registry tab. The test now
  allows that 503 (`test/e2e/dashboard.test.ts`); no product change.

## Not checked

- Publishing: the owner runs `npm publish` (CLAUDE.md, Safety).
- An upgrade from the owner's real 2.1.0 install with real servers, sign-ins and clients: only the owner can.

## Way back

Before publishing: close the pull request. After publishing: npm keeps a version once published; publish 2.1.2 with
the fix, and `npm deprecate mcpier-gateway@2.1.1 "<reason>"` to warn people off it. `npm unpublish` works only
within 72 hours and is a last resort.

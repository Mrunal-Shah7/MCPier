# Build note: Release 2.1.2 (TR-041)

Branch `chore/release-2.1.2`, from `main` at `bca6397`. Built 2026-12-12. Merged as PR 26 (merge `e964df6`).

## Problem

npm has `mcpier-gateway` 2.1.1 as `latest`; `main` holds PR 25 on top of it.

## Cause

What was missing: a version for that change. 2.1.2, a patch release like 2.1.1: with "Cards in the chat" off,
MCPier no longer tells servers it can show cards, so servers that answer card clients with a form (GitHub's
pull request and issue tools) act directly (TR-040, change 007). Nothing an existing 2.1.1 setup relies on
changes; cards stay on by default.

## Change

- `package.json` of the root and of `apps/cli`, `apps/web`, `packages/core`, `packages/shared`,
  `packages/test-fixtures`: `2.1.1` to `2.1.2`.
- `README.md`: the version badge and the `mcpier --version` line.
- Built `dist/mcpier-gateway-2.1.2.tgz` (git-ignored) with `pnpm package:pack`.
- Also records PR 25 as merged in the docs.

## How it was checked

- **Package:** `pnpm package:pack` exits 0. The tarball is 995 KB; its `package.json` says `2.1.2`.
- **Install smoke test:** `node scripts/smoke-install.mjs dist/mcpier-gateway-2.1.2.tgz`: "11 of 11 steps
  passed".
- **Checks on this branch:** type check, lint and format clean. `pnpm test`: 131 files passed, 1 skipped; 1648
  tests passed, 5 skipped, none failed.
- `node scripts/check-docs.mjs`: no findings.

## Found while building

- Nothing.

## Not checked

- Publishing: the owner runs `npm publish` (CLAUDE.md, Safety).
- TR-040's AC-7: GitHub's `create_pull_request` through MCPier with cards off, against real GitHub (the owner,
  after installing 2.1.2).

## Way back

Before publishing: close the pull request. After publishing: npm keeps a version once published; publish 2.1.3
with the fix, and `npm deprecate mcpier-gateway@2.1.2 "<reason>"` to warn people off it. `npm unpublish` works
only within 72 hours and is a last resort.

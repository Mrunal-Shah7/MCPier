# Build note: Release 2.3.0 (TR-048)

Branch `chore/release-2.3.0`, from `main` at `9dbf2f8`. Built 2026-12-20; merged in PR 33 and published by the owner.

## Problem

npm has `mcpier-gateway` 2.2.0 as `latest`; `main` holds PR 31 (and its record, PR 32) on top of it.

## Cause

What was missing: a version for those changes. 2.3.0, a minor release, because it adds behaviour: the owner's
redesign and its logo (TR-045, change 012), and the redesign's new features (TR-046, change 013): Servers as a
table or a grid with a search box, a notifications drawer replacing the header pills, a Refresh button, and
Settings and Clients in tabs. The only data change is a new optional setting, `serversView`; there is no database
migration, so nothing a 2.2.0 setup relies on changes.

## Change

- `package.json` of the root and of `apps/cli`, `apps/web`, `packages/core`, `packages/shared`,
  `packages/test-fixtures`: `2.2.0` to `2.3.0`.
- `README.md`: the version badge and the `mcpier --version` line.
- Built `dist/mcpier-gateway-2.3.0.tgz` (git-ignored) with `pnpm package:pack`.
- Docs: triage TR-048, the docs index, the handover's In progress line.

## How it was checked

- **Package:** `pnpm package:pack` exits 0. The tarball is 0.8 MB, 25 files, the new logo and favicons
  (`favicon.svg`, `favicon.png`, `favicon.ico`, `logo.png`) among them; its `package.json` says `2.3.0`.
- **Install smoke test:** `node scripts/smoke-install.mjs dist/mcpier-gateway-2.3.0.tgz`: "11 of 11 steps passed".
- **Checks on this branch:** `pnpm test` (builds first): 1682 passed, 5 skipped, none failed. Type check, lint
  and format clean.
- `node scripts/check-docs.mjs`: no findings.

## Found while building

- Server icons blank on the redesigned dashboard (TR-049): fixed on this branch, change 016.
- Dashboard polish after the redesign (TR-050): fixed on this branch, change 017.

## Not checked

- Publishing: the owner runs `npm publish ./dist/mcpier-gateway-2.3.0.tgz` (CLAUDE.md, Safety).
- Updating the owner's own gateway to 2.3.0 and seeing the new dashboard on the real data.

## Way back

Before publishing: close the pull request. After publishing: npm keeps a version once published; publish 2.3.1
with the fix, and `npm deprecate mcpier-gateway@2.3.0 "<reason>"` to warn people off it. `npm unpublish` works
only within 72 hours and is a last resort. Going back to 2.2.0 is safe: it ignores the unknown `serversView`
setting (the settings schema is a loose object).

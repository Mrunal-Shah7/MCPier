# Build note: Release 2.3.2 (TR-054)

Branch `chore/release-2.3.2`, from `main` at `561897d`. Built 2026-12-23; merged in PR 36 and published by the owner.

## Problem

npm has `mcpier-gateway` 2.3.1 as `latest`; `main` holds PR 35 on top of it.

## Cause

What was missing: a version for that fix. 2.3.2, a patch release: signing in to an OAuth server whose
authorization endpoint already carries `prompt` sends it once, not twice, so Microsoft no longer refuses it with
AADSTS9000411 (TR-053, change 019). No database migration and no new setting.

## Change

- `package.json` of the root and of `apps/cli`, `apps/web`, `packages/core`, `packages/shared`,
  `packages/test-fixtures`: `2.3.1` to `2.3.2`.
- `README.md`: the version badge and the line saying what `mcpier --version` prints.
- Docs: PR 34 (TR-052) and PR 35 (TR-053) recorded as merged; this note; triage, index and handover.

## How it was checked

- `pnpm test` (with build): 135 files passed, 1 skipped; 1687 tests passed, 5 skipped, none failed.
- `pnpm typecheck`, lint, the docs check: clean. Prettier flags only the owner's untracked
  `MCPier-landing.html` and `MCPier-redesign.html`.
- `pnpm package:pack`: `dist/mcpier-gateway-2.3.2.tgz`, 821,804 bytes, its `package.json` says 2.3.2;
  `node scripts/smoke-install.mjs dist/mcpier-gateway-2.3.2.tgz`: 11 of 11 steps passed.

## Found while building

- Nothing.

## Not checked

- Publishing: the owner runs `npm publish ./dist/mcpier-gateway-2.3.2.tgz` (CLAUDE.md, Safety).
- Signing in to the hosted Microsoft 365 server on the owner's gateway: it also needs the owner's own Entra app
  and Anthropic's allowlist (change 019's note).

## Way back

Before publishing: close the pull request. After publishing: publish 2.3.3 with the fix, and
`npm deprecate mcpier-gateway@2.3.2 "<reason>"`. Going back to 2.3.1 is safe: the data is the same.

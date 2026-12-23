# Build note: Release 2.3.1 (TR-052)

Branch `chore/release-2.3.1`, from `main` at `cdafc1e`. Built 2026-12-21; merged in PR 34 and published by the owner.

## Problem

npm has `mcpier-gateway` 2.3.0 as `latest`, but that tarball (shasum `b963da25…`) was packed before PR 33's
second commit, so it shows server icons as blank white squares and lacks the dashboard polish. `main` has both.

## Cause

What was missing: a version for the fixes. 2.3.1, a patch release: the icon fix (TR-049, change 016) and the
dashboard polish (TR-050, change 017). No database migration and no new setting, so nothing a 2.3.0 setup relies
on changes.

## Change

- `package.json` of the root and of `apps/cli`, `apps/web`, `packages/core`, `packages/shared`,
  `packages/test-fixtures`: `2.3.0` to `2.3.1`.
- `README.md`: the version badge and the line saying what `mcpier --version` prints.
- Docs: PR 33 recorded as merged (TR-048, TR-049, TR-050); this note; triage, index and handover.

## How it was checked

- `pnpm test` (with build): 1682 passed, 5 skipped, 2 failed: `account-commands.test.ts` and
  `authorization.test.tsx`, which both pass alone (TR-003, TR-016).
- `pnpm typecheck`, lint, the docs check: clean. Prettier flags only the untracked `MCPier-redesign.html`.
- `pnpm package:pack`: `dist/mcpier-gateway-2.3.1.tgz`, 821,780 bytes;
  `node scripts/smoke-install.mjs dist/mcpier-gateway-2.3.1.tgz`: 11 of 11 steps passed.

## Found while building

- Nothing.

## Not checked

- Publishing: the owner runs `npm publish ./dist/mcpier-gateway-2.3.1.tgz` (CLAUDE.md, Safety).
- Updating the owner's own gateway to 2.3.1 and seeing the icons on the real data.

## Way back

Before publishing: close the pull request. After publishing: publish 2.3.2 with the fix, and
`npm deprecate mcpier-gateway@2.3.1 "<reason>"`. Going back to 2.3.0 is safe: the data is the same.

# Build note: Release 2.5.0 (TR-070)

Branch `chore/release-2.5.0`, from `main` at `a824982`. Built 2026-12-25, merged (PR 41) and published
to npm by the owner the same day.

## Problem

npm has `mcpier-gateway` 2.4.0 as `latest`; `main` holds PR 40 (the debug run's fixes) on top of it.

## Cause

What was missing: a version for those changes. 2.5.0, a minor release, because four of them change what MCPier does
(change 026):

- An approval, and "Always approve", cover one account, which the question, the card and Settings name.
- A server whose own sign-in is missing lists its tools through its default account.
- Three firewall rules no longer flag ordinary text such as "System: Windows 10 Home".
- A pasted or imported server that still holds a placeholder such as `${input:token}` is left out, with the value to replace.

The other 57 fixes are in [change 025](../025-debug-run-fixes/build.md). No database migration and no new setting.

## Change

- `package.json` of the root and of `apps/cli`, `apps/web`, `packages/core`, `packages/shared`,
  `packages/test-fixtures`: `2.4.0` to `2.5.0`.
- `README.md`: the version badge and the line saying what `mcpier --version` prints.
- Docs: PR 40 recorded as merged in triage, the index, the build notes and the plan; 2.4.0 recorded as published; this
  note; handover.

## How it was checked

- The branch changes no code from `main` (only versions and docs); the full test run of that code is in
  [change 025's note](../025-debug-run-fixes/build.md).
- Type check, lint and the docs check: clean.
- `pnpm package:pack`: `dist/mcpier-gateway-2.5.0.tgz`, 839,646 bytes;
  `node scripts/smoke-install.mjs dist/mcpier-gateway-2.5.0.tgz`: 11 of 11 steps passed.
- After publishing: npm has 2.5.0 as `latest`, with the same integrity hash as the packed file, and the owner's
  gateway answers `/healthz` with version 2.5.0.

## Found while building

- npm already had 2.4.0 (published 2026-12-24, 19:21 UTC); the handover still had it waiting. Corrected.

## Not checked

- The owner's update to 2.5.0 was not watched; only its result was seen.

## Way back

Before publishing: close the pull request. After publishing: publish 2.5.1 with the fix, and
`npm deprecate mcpier-gateway@2.5.0 "<reason>"`. Going back to 2.4.0 is safe: the stored data is the same.

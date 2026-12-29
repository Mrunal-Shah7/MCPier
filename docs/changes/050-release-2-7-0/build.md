# Build note: Release 2.7.0 (TR-102)

Branch `chore/release-2.7.0`, from `development` at `9e38e43`. Built 2026-12-29, merged (PR 54, PR 55) and published to npm
by the owner the same day.

## Problem

npm has `mcpier-gateway` 2.6.0 as `latest`; `development` holds changes 040 to 049 on top of it.

## Cause

A version for them was missing. 2.7.0, a minor release, because they add to what MCPier does: updating from the dashboard, official servers
first in the registry, GitHub Copilot as a client, exporting the call log, a backup without secrets.

## Change

- **Versions:** `2.6.0` to `2.7.0` in the root's `package.json` and those of `apps/cli`, `apps/web`, `packages/core`, `packages/shared` and
  `packages/test-fixtures`; in `README.md` the badge and what `mcpier --version` prints.
- **Docs:** this note, triage, the index, handover; changes 046 to 049 marked as merged.

## How it was checked

- Type check, lint, format and docs check: clean.
- **Ubuntu 24.04, full run:** 1,857 passed, 54 skipped, none failed.
- **Windows, full run:** 2,286 passed, 32 skipped, two time limits of 30 seconds failed (`commands.test.ts`, and a step of
  `autostart.test.ts`). Both files passed alone, twice (50 tests).
- `pnpm audit --prod`: 9 findings, all in the website's build tools (TR-091), none in the package.
- `dist/mcpier-gateway-2.7.0.tgz`, 937,325 bytes: `smoke-install.mjs` 11 of 11 steps on Windows, and on Ubuntu with a package made there.
- `smoke-update.mjs`, updating with real npm: every step on Windows, on Ubuntu, and on Ubuntu as a service.
- **Upgrade and way back, walked** in a temporary data folder with the published 2.6.0 and the packed 2.7.0: the server, the profile and
  its last call stayed, and the tool answered in each of the three.

- After publishing: npm has 2.7.0 as `latest`, with the same integrity hash as the packed file.

## Found while building

- Nothing.

## Not checked

- **Update now** against npm itself: 2.7.0 is the first version that has it, so the step after it is the first real one.


## Way back

Before publishing: close the pull request. After publishing: publish 2.7.1 with the fix, and
`npm deprecate mcpier-gateway@2.7.0 "<reason>"`. Going back to 2.6.0 keeps the data (walked).

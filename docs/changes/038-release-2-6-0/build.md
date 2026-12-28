# Build note: Release 2.6.0, with safer dependencies (TR-089, TR-090)

Branch `chore/release-2.6.0`, from `development` at `5081f01` (level with `main`). Built 2026-12-28, merged (PR 45) and published to
npm by the owner the same day.

## Problem

- npm has `mcpier-gateway` 2.5.0 as `latest`; `main` holds PR 44 (changes 028 to 037) on top of it.
- `pnpm audit --prod`, run before packing, reported 35 published findings, 2 of them critical. Some are in packages that
  MCPier installs on every user's computer, 2.5.0 included.

## Cause

- What was missing: a version for those changes. 2.6.0, a minor release, because they add to what MCPier does: Linux,
  skills of servers and of your own, notices of changed tools, texts for the model, Apply and Import for Devin, Cline
  and OpenCode, MCP SDK 2.6.0, and the fixes of change 037.
- `packages/core/package.json` pins exact versions, so users stay on them. `cross-spawn` 7.0.6 lets an argument for a `.cmd` launcher
  (`npx` is one) end its quotes and run a command of its own (GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh,
  GHSA-w3gc-668g-rf8f). It takes a server entry with such an argument, for example one pasted from somewhere.

## Change

- **Versions:** `2.5.0` to `2.6.0` in the root's `package.json` and those of `apps/cli`, `apps/web`, `packages/core`,
  `packages/shared` and `packages/test-fixtures`; in `README.md` the badge and what `mcpier --version` prints.
- **Dependencies:** `cross-spawn` 7.0.6 to 7.1.2, `hono` 4.13.13 to 4.13.28, `@hono/node-server` 2.1.5 to 2.1.13,
  `react-router` 8.4.0 to 8.5.5, `fast-uri` (through `ajv`) 3.1.8 to 3.1.9. No new major version.
- **What a user may notice:**
  - On Windows an argument with a line break is refused for a `.cmd` launcher; the server's error says so.
  - `%NAME%` in such an argument always reaches the server as written.
  - An address with an encoded `..` (`/%2e%2e/`) gets 400 from the web server, before MCPier reads it; it was 404 or
    the dashboard's page.
- **Tests:** a new one in `platform.test.ts` gives a `.cmd` launcher arguments that try to run a command. Four
  expectations changed, because the text or the answer comes from those packages and not from MCPier: the shell's
  "is not recognized" names the command in quotes (`connectors.test.ts`, `commands.test.ts`), and the 400
  (`gateway.test.ts`, `profiles-endpoint.test.ts`).
- **Docs:** this note, triage, the index, system review 01, handover.

## How it was checked

- The new test fails with `cross-spawn` 7.0.6, where the command in the argument really ran, and passes with 7.1.2.
- Type check, lint, format and docs check: clean.
- **Windows, full run:** 2,238 passed, 32 skipped, none failed. The run before it, with two other programs at work, had 9 failures:
  the four changed expectations and five time limits.
- **Ubuntu 24.04, full run:** 1,815 passed, 52 skipped, 3 failed: two of those expectations, not changed yet, and one time limit
  (946 ms where 900 are allowed). The changed files and that one pass there (133 and 11 tests).
- `pnpm package:pack`: `dist/mcpier-gateway-2.6.0.tgz`, 921,066 bytes;
  `node scripts/smoke-install.mjs dist/mcpier-gateway-2.6.0.tgz`: 11 of 11 steps passed. The same trial on Ubuntu, with a
  package made there: 11 of 11.
- The package installed with npm alone: 50 packages, npm reports 0 vulnerabilities.
- **Real `npx`:** MCPier's own start function starts `@modelcontextprotocol/server-everything` through `npx`, and it answers.
  `npx semver` with a range such as `>=1.0.0 <2.0.0 || ^9` gives the same answers with `cross-spawn` 7.0.6 and 7.1.2.
- **Upgrade and way back, walked** in a temporary data folder with the published 2.5.0 and the packed 2.6.0: a server
  started through a `.cmd` file, a profile and a call made in 2.5.0 were there in 2.6.0, the
  tool answered, and Changes listed nothing. Back in 2.5.0 the server, the profile and all calls were still there.
- After publishing: npm has 2.6.0 as `latest`, with the same integrity hash as the packed file.

## Found while building

- TR-091: 18 findings are left in pnpm itself and in the website's build, none of them in the package.

## Not checked

- More than one real server through `npx`, and `uvx`.
- The owner's own update to 2.6.0: their gateway still answered as 2.5.0 after the release.

## Way back

Before publishing: close the pull request. After publishing: publish 2.6.1 with the fix, and
`npm deprecate mcpier-gateway@2.6.0 "<reason>"`. Going back to 2.5.0 keeps the data (walked, see above); it ignores what
2.6.0 added.

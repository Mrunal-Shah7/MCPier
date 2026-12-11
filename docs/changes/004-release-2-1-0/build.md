# Build note: Release 2.1.0 (TR-017)

Branch `chore/release-2.1.0`, from `main` at `4e0fe80`. Built 2026-12-11. Merged as PR 21 (merge `b1d6b1b`).

## Problem

npm has `mcpier-gateway` 2.0.0 as `latest`; `main` holds PRs 1 to 20 on top of it.

## Cause

What was missing: a version for those changes. 2.1.0, a minor release: new features (approval before risky tools,
the prompt-injection firewall, sign-in from the chat, cards in the chat, several accounts per server, backup and
restore, the dashboard redesign, registry improvements) and the fixes of changes 002 and 003. Nothing an existing
2.0.0 setup relies on changes: config, data and client entries (`npx -y mcpier-gateway@2`) stay valid.

## Change

- `package.json` of the root and of `apps/cli`, `apps/web`, `packages/core`, `packages/shared`,
  `packages/test-fixtures`: `2.0.0` to `2.1.0`.
- `README.md`: the version badge and the `mcpier --version` line.
- Built `dist/mcpier-gateway-2.1.0.tgz` (git-ignored) with `pnpm package:pack`.

## How it was checked

- **Package:** `pnpm build` and `pnpm package:pack` exit 0. The tarball is 988 KB (2.0.0: 476 KB). The difference
  is the dashboard: the bundled Roboto fonts (PR 11) and a larger script (Motion and Animate UI, PRs 12 and 13);
  `lib/mcpier.js` grew from 724 KB to 853 KB with the new features. Its `package.json` says `2.1.0`.
- **Install smoke test:** `node scripts/smoke-install.mjs dist/mcpier-gateway-2.1.0.tgz`: "11 of 11 steps passed".
  It installs the tarball with plain npm into a temporary prefix, cache and data folder, checks `mcpier --version`
  and the install mode, `/mcp` for a modern and a legacy client and a profile path, the dashboard in Edge, the
  stdio bridge, `doctor` ("The gateway and this CLI are both version 2.1.0"), and an `npx` run (`Install: npx`),
  then removes everything it made.
- **Checks on `main` at `4e0fe80`:** type check, lint and format clean, end-to-end test passing (change 003).

## Found while building

- Nothing.

## Not checked

- Publishing: the owner runs `npm publish` (CLAUDE.md, Safety).
- An upgrade from a real 2.0.0 install with real servers, sign-ins and clients: only the owner can.

## Way back

Before publishing: close the pull request. After publishing: npm keeps a version once published; publish 2.1.1 with
the fix, and `npm deprecate mcpier-gateway@2.1.0 "<reason>"` to warn people off it. `npm unpublish` works only
within 72 hours and is a last resort.

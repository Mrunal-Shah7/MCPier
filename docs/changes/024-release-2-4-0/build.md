# Build note: Release 2.4.0 (TR-058)

Branch `chore/release-2.4.0`, from `main` at `9f20176`. Built 2026-12-24.
Merged as PR 39 (merge `1f5e9e5`); on npm since 2026-12-24, 19:21 UTC.

## Problem

npm has `mcpier-gateway` 2.3.2 as `latest`; `main` holds PR 37 and PR 38 on top of it.

## Cause

What was missing: a version for those changes. 2.4.0, a minor release, because two of them add features:

- Accounts with their own way of signing in (TR-056, change 022): every account of a remote server signs in with
  headers or OAuth, optionally with its own client; Add account is refused for a server with no credentials.
- Sign in another browser from the dashboard (TR-057, change 023).
- Microsoft 365 sign-in no longer refused with AADSTS9010010: no `resource` for a server without
  protected-resource metadata (TR-055, change 021).

No database migration. New optional account fields in `config.json` (`auth`, `oauth`); a config without them
behaves as before.

## Change

- `package.json` of the root and of `apps/cli`, `apps/web`, `packages/core`, `packages/shared`,
  `packages/test-fixtures`: `2.3.2` to `2.4.0`.
- `README.md`: the version badge and the line saying what `mcpier --version` prints.
- Docs: PR 37 (TR-055) and PR 38 (TR-056, TR-057) recorded as merged in triage, the index, the build notes, the
  plans and the system reviews; this note; handover.

## How it was checked

- `pnpm test` (with build): 1716 passed, 5 skipped, 7 failed (`account-commands`, `autostart`, `usage`,
  `activity`, `authorization`, `tester`). The branch changes no code from `main` (only versions and docs). On a
  rerun the machine was slow (each CLI call about 1.5 s): `account-commands.test.ts` passed alone with a longer
  timeout (2 passed, 53 s), and the others are the known timing failures under load (TR-016, TR-003).
- Lint and the docs check: clean.
- `pnpm package:pack`: `dist/mcpier-gateway-2.4.0.tgz`, 828,993 bytes, its `package.json` says 2.4.0;
  `node scripts/smoke-install.mjs dist/mcpier-gateway-2.4.0.tgz`: 11 of 11 steps passed.

## Found while building

- The CLI account test's first case is close to the 30 s timeout on a slow machine (about 20 CLI calls); left as
  it is, recorded under TR-016.

## Not checked

- Publishing: the owner runs `npm publish ./dist/mcpier-gateway-2.4.0.tgz` (CLAUDE.md, Safety).
- Signing in to the hosted Microsoft 365 server on the owner's gateway (it also needs the owner's own Entra app).

## Way back

Before publishing: close the pull request. After publishing: publish 2.4.1 with the fix, and
`npm deprecate mcpier-gateway@2.4.0 "<reason>"`. Going back to 2.3.2 is safe: the data is the same, and 2.3.2
ignores an account's `auth` and `oauth`.

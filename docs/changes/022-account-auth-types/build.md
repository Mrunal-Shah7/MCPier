# Build note: Accounts with their own way of signing in (TR-056)

Branch `feature/account-auth-types`, from `feature/sign-in-another-browser` at `7e73673`. Built 2026-12-24; merged in PR 38, released in 2.4.0.

## Problem

Every account of a server signed in the way its server did: a header server's accounts could only send headers,
an OAuth server's accounts could only sign in with OAuth. A server with no credentials still offered Add account,
for an account that had nothing of its own.

## Cause

Not a bug: accounts had no sign-in setting of their own.

## Change

- **Schema** (`packages/shared/src/config.ts`): an HTTP account may set `auth` (`none` | `oauth`) and `oauth`
  (client ID, client secret as `secret:<name>`, scopes); a stdio account may not. An account's `oauth` is listed as
  unused while it signs in with headers.
- **`accountEntry`** (`packages/shared/src/accounts.ts`) builds each account's entry with its own `auth`; an OAuth
  account of a header server drops the server's `Authorization` and secret headers; its OAuth settings come field
  by field from its own, else an OAuth server's. New `accountAuth` and `canAddAccount`. An account without `auth`
  gives exactly the entry it gave before.
- **Core:** OAuth statuses, the tidy-up, announcements and the chat's sign-in link work per connection. New
  `PATCH /api/servers/:name/accounts/:account`; POST answers 409 `no_credentials` when the server has nothing a
  second account could set; account and server changes that take a connection out of OAuth revoke and forget its
  sign-in once written (`OAuthService.beforeChange`); removing an OAuth account revokes its token first.
  `list_servers` names each remote account's sign-in type; the backup preview and `mcpier doctor` count OAuth
  accounts; `referencedSecretNames` includes an account's client secret.
- **CLI:** `account add --oauth | --headers --client-id --client-secret secret:<name> --scope`; new
  `account auth <server> <account> --oauth | --headers` (`default`: the server's own); a SIGN-IN column.
- **Dashboard:** each row shows Headers or OAuth and has Change sign-in (the default row changes the server);
  Add account asks how the account signs in, with its own client fields and Sign in now; leaving OAuth asks first,
  on the Accounts panel and on the Edit page; a server with no credentials shows a note instead of Add account.
- Departures from the plan are in its "Decided while building".

## How it was checked

- New tests: `packages/shared/test/accounts.test.ts` (10); `packages/core/test/accounts-auth-types.test.ts` (12:
  AC-1 to AC-4, own client, client ID change, chat link, `list_servers`, the 409s, PATCH rules, delete revokes, a
  refused change signs no one out); a second case in `apps/cli/test/account-commands.test.ts`; six cases in
  `apps/web/test/accounts.test.tsx`; one in `apps/web/test/add-server.test.tsx`.
- `pnpm test`: 1713 passed, 5 skipped, 10 failed. Nine pass when their files run alone (TR-016 timing:
  `account-commands`, `autostart`, `authorization`, `call-log`, `pages`, `profiles`, `tester`); one,
  `oauth-flow.test.ts`, compared the fixture's whole MCP log and needed the new `headers` field; fixed and rerun
  with the account tests (40 passed).
- `pnpm typecheck`, lint, Prettier on the changed files, `node scripts/check-docs.mjs`: clean.
- Walk on a test gateway (temporary `MCPIER_HOME`, port 47811, both test guards) against the OAuth fixture with an
  API key, in the app's built-in browser: Add account with OAuth on a header server, then Sign in now offered; the
  rows showed "Headers" and "OAuth · Needs sign-in"; Change sign-in back to Headers showed the spec's warning and
  switched; a call with `--account work` answered through its headers; `account auth … --oauth` and the SIGN-IN
  column in the CLI; a server with no credentials showed the note and no Add account, and the CLI refused with
  exit 1; the account was removed again (the way back) and `accounts` left config.json.

## Not checked

- **The OAuth sign-in in the walk:** it stores MCPier's internal keys in Credential Manager, which the test guard
  refuses (and those names would not start with `mcpiertest-`); the browser pane also blocks the sign-in tab. The
  sign-in, revocation and forgetting are covered by the core tests against the fixture.
- **Secrets in the walk:** the server's API key was a plain header for the same reason, so the walk did not show
  an OAuth account dropping a secret header (the core test AC-1 does).
- Changing the default account's sign-in from its row in the running product (web test only).
- A hand edit of `config.json` that takes an account out of OAuth deletes its sign-in but does not revoke the
  token (as the plan says).
- Light mode and a phone-width window for the new dialogs.

## Way back

Revert the branch's commits. An older version ignores an account's `auth` and `oauth` (it does not refuse the
config), so those accounts follow their server again; their stored OAuth sign-ins are removed by the tidy-up.

# Plan: Accounts with their own way of signing in

**Status:** Merged (PR 38; agreed by the owner, 2026-12-24)
**Triage:** [TR-056](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `feature/account-auth-types` from `feature/sign-in-another-browser` (its docs commit holds this change's intent, spec and plan)
**EGM review:** plan 2026-12-24: 5 blocker, 14 major, 1 nit; 19 fixed, 0 contested, 3 escalated, 0 declined

## Detailed Implementation Plan

### Terms

- **Server entry:** the server's object in `config.json`. **Account entry:** what `accountEntry(server, account)`
  (`packages/shared/src/accounts.ts`) returns: the server entry under the name `server@account` (the server's own
  name for `default`) with the account's settings over it. **Connection name:** that name.
- **Sign-in type of an account:** `accountAuth(server: ServerEntry, account: string): 'none' | 'oauth'`: for a
  stdio server `'none'`; for `default` the server entry's `auth`; for another account its own `auth`, else the
  server entry's. Shown as "Headers" (`'none'`) or "OAuth". A **following** account is one with no `auth` of its
  own.
- **Leaving OAuth:** a write after which `accountAuth` is `'none'` for a connection for which it was `'oauth'`
  before (including a server whose `auth` changes, which moves the default and every following account).

Today the connection and `OAuthService.entry()` go through `accountEntry`, but other places decide "is this
OAuth?" from the server entry. Every one of them is changed below to use `accountAuth` (or `isOAuthEntry` on the
account entry), so that there is one decision.

### Files that change

| File | Change |
|---|---|
| `packages/shared/src/config.ts` | `ServerAccountSchema` gains `auth` (`'none' \| 'oauth'`, optional) and `oauth` (`OAuthClientSchema`, optional). `checkAccounts` (its parameter type widened): an account with `auth` or `oauth` on a stdio server is an error "accounts[<i>]: \"auth\" and \"oauth\" are for remote servers". `unknownEntryKeys` also lists `accounts[<i>].oauth.<key>` for unknown keys (with `formatConfigPath`), and `accounts[<i>].oauth` when that account's `accountAuth` is `'none'` (a new rule; servers are unchanged). |
| `packages/shared/src/accounts.ts` | Adds `accountAuth` and `canAddAccount(server: ServerEntry): boolean` (stdio: at least one env variable; http: at least one header or `auth: 'oauth'`). `accountEntry` sets `auth` to `accountAuth(...)`. For `'oauth'` its `oauth` is built field by field: `clientId` and `clientSecret` (as a pair) from the account, else from the server entry when the server is OAuth, else none (MCPier registers a client); `scopes` from the account, else from the server entry when the server is OAuth, else none. For `'none'` it has no `oauth`. Headers: the server entry's headers, except, for an OAuth account of a server whose own `auth` is `'none'`, a header named `authorization` in any case and every header whose value is a secret reference (`isSecretRef(value, 'header')`, which covers `secret:x` and `Bearer secret:x`); then the account's own headers over them, replacing same-named ones. Adds the field `auth` to `AccountSummary` (its `oauth` becomes `auth === 'oauth'`), `canAdd` to `AccountListResponse`, `auth`/`oauth` to `AccountCreateRequest`, and a new type `AccountUpdateRequest`. |
| `packages/shared/src/secrets.ts` | `referencedSecretNames` also reads `accounts[].oauth.clientSecret` (parameter type widened). This feeds backups, the Secrets page's "used by", restarts when a secret changes, and the doctor. |
| `packages/core/src/oauth/service.ts` | `statuses()` and `reconcile()` map every account of every http server through `accountEntry` and keep those that are OAuth (today both start from OAuth servers only: a header account of an OAuth server would make `status()` throw and fail `GET /api/auth`; an OAuth account of a header server would be missing). `announce()` checks the account entry, not the server entry. |
| `packages/core/src/gateway/gateway.ts` | `signInLink` decides with `accountAuth(entry, account) === 'oauth'`, so the chat's sign-in link works for an OAuth account of a header server. |
| `packages/core/src/manager/manager.ts` | `accounts()` sets each summary's `auth` with `accountAuth` and `oauth` as `auth === 'oauth'`. |
| `packages/core/src/gateway/account-routes.ts` | `accountOf` keeps `auth` and `oauth`; a `clientSecret` that is not `secret:<name>` answers 400 (as servers do). POST answers 409 `no_credentials` when `canAddAccount` is false, with the message (http) "<server> uses no credentials, so a second account has nothing of its own to set. Add a header or switch it to OAuth first." or (stdio) "<server> uses no credentials, so a second account has nothing of its own to set. Add an environment variable first." New `PATCH …/accounts/:account` (400 for `default`, as PUT): each top-level field in the body replaces the stored one, `null` removes it (`auth: null` makes the account follow its server); `headers` on stdio or `env` on http answers 400. Switching an account to `'none'` removes its `oauth`; switching to `'oauth'` keeps its headers. PUT, PATCH and DELETE share one helper: build the new server entry, validate it, then for each connection leaving OAuth (or deleted while OAuth) `await oauth.forget(name)` inside try/catch (a failure is logged; the change goes on), then write. A refused change signs no one out. POST, PUT and PATCH answer `warnings` from `unknownEntryKeys`. |
| `packages/core/src/gateway/routes.ts` | Server PATCH and PUT use the same helper for every connection of the server leaving OAuth. On a transport change, accounts also lose `auth` and `oauth` (they already lose `env` and `headers`). |
| `packages/core/src/meta/meta-tools.ts` | `ListServersOutput` gains `accountSignIn?: Record<string, 'headers' \| 'oauth'>` (every account including `default`; `'headers'` when `accountAuth` is `'none'`), present when `accounts` is. The text line becomes `accounts: default (headers), work (oauth) (default: …; pass "account" …)`. |
| `packages/core/src/backup/service.ts` | A restored entry's preview `oauth` is true when any of its connections is OAuth (`accountNames` and `accountAuth`), so `signIn` lists it. (Secrets come from `referencedSecretNames`.) |
| `apps/cli/src/doctor/checks.ts` | The "an OAuth server exists" check counts OAuth accounts too. |
| `packages/test-fixtures/src/http-oauth.ts` | Option `apiKey: { header: string; value: string }`: an MCP request with that header passes before the bearer check. `log.mcp` gains `headers` (the lower-cased header names and values of each MCP request, with the API key value and tokens replaced by `<apiKey>` / `<token>`). AC-3 uses the existing `manualClients`; AC-4 uses the existing revocation log. |
| `apps/cli/src/commands/account.ts`, `apps/cli/src/mcpier.ts` | `mcpier server account add` takes `--oauth`, `--client-id <id>`, `--client-secret secret:<name>`, `--scope <scope>` (repeatable). New `mcpier server account auth <server> <account> --oauth [--client-id …] [--client-secret …] [--scope …] \| --headers`; with no extra options the account's other values are kept; for `default` it sends the server PATCH (`auth`, and `oauth` when given). `account list` has a SIGN-IN column (`headers`, `oauth`). The "Sign it in with…" hint after `add` is printed only when the new account's summary says OAuth. A refusal prints the API's `message` and exits 1. |
| `apps/web/src/components/accounts.tsx` | Rows read `account.auth`; the synthetic default row (when the API gave no list) uses the server's `auth`. Each row shows "Headers" or "OAuth" and, for OAuth, the sign-in state as today. **Add account** asks "How does this account sign in?" (Headers / OAuth, preselected to the server's own). OAuth shows Client ID, Client secret, Scopes and, after saving, **Sign in now**. The client secret is stored as `proposedSecretName(`${server}-${account}`, 'client-secret')`; if that name is already in the secrets list, `-2`, `-3`… is added (trimmed to 48 characters). **Change sign-in** on each row opens the same choice (for `default`: the server PATCH). Leaving OAuth asks: "Signing <account> in with headers signs it out of <server> and forgets its OAuth sign-in." With `canAdd` false the button is replaced by the note: http "This server uses no credentials, so it has nothing a second account could change. Add a header or switch it to OAuth to add accounts."; stdio "This server uses no credentials, so it has nothing a second account could change. Add an environment variable to add accounts." |
| `apps/web/src/pages/add-server.tsx` (`EditServerPage`) | Saving a change from OAuth to none asks: "Switching <server> to headers signs out <n> account(s) that sign in with OAuth through it and forgets their sign-ins." (`n` counts the default and the following accounts.) |
| Tests | Below. `packages/core/test/__snapshots__/` files that hold `list_servers` output are updated. `security-review.test.ts` is unchanged: its checks cover every `/api` route, the new PATCH included. |
| `docs/system-review/01-servers.md`, `02-sign-in-and-secrets.md`, `03-client-endpoint-and-meta-tools.md`, `07-profiles.md`; `README.md`; `docs/triage.md`, `docs/handover.md`, `docs/README.md`; this plan; `build.md` | The accounts behaviour, the header rule, `accountSignIn`; the README's "Several accounts per server" and Accounts CLI table; states and the index; the build note (new). |

Migrations: none (config is JSON; no SQLite column).

### Order of work

1. Shared: `accountAuth`, `canAddAccount`, `accountEntry`, the schema and `unknownEntryKeys`,
   `referencedSecretNames`; shared tests. No config sets an account's `auth` yet, so behaviour is unchanged.
2. Core: `statuses`, `announce`, `reconcile`, `signInLink`, the manager summary; the fixture options; the core
   tests for AC-1, AC-2, AC-3.
3. Routes: the shared helper, 409, PATCH, PUT and DELETE sign-out, the server routes, transport change; AC-4 and
   the API tests.
4. `list_servers`, backup preview, doctor.
5. CLI and its tests.
6. Dashboard (accounts panel, edit page) and its tests.
7. Docs, README, build note; full checks; the walk.

Each step ends with `pnpm typecheck` and the tests it touched.

### Tests

- `packages/shared/test/accounts.test.ts` (new): `accountEntry` for header server + OAuth account, OAuth server +
  header account, a following account (unchanged from today: AC-7), field-by-field `oauth` fallback, the header
  filter (`Authorization`, `authorization`, `secret:x`, `Bearer secret:x` left out; a plain header kept; the
  account's own header wins), `canAddAccount` for each transport.
- `packages/shared/test/config.test.ts`: account `auth`/`oauth` accepted on http, refused on stdio; unknown
  `oauth` keys and an unused account `oauth` listed. `packages/shared/test/secrets.test.ts` (new): an account's
  client secret is referenced.
- `packages/core/test/accounts-auth-types.test.ts` (new), against the OAuth fixture with `apiKey`:
  - "an OAuth account on a header server sends its token and none of the server's secret headers" (AC-1; checks
    `log.mcp` headers, `GET /api/auth` lists it, a `signed_in` event is sent);
  - "a header account on an OAuth server sends its headers and never asks to sign in" (AC-2; `GET /api/auth`
    answers 200 without it);
  - "an account's own client ID is used for its sign-in only" (AC-3);
  - "leaving OAuth revokes and forgets the sign-in" (AC-4; PATCH, then the record is gone and the fixture saw a
    revocation);
  - "changing the server from OAuth to none signs out the accounts that follow it";
  - "an account's own client ID change forgets its sign-in";
  - "call_tool with an OAuth account of a header server that is not signed in returns its sign-in link";
  - "list_servers names each account's sign-in type".
- `packages/core/test/accounts.test.ts`: 409 for http and stdio servers without credentials; PATCH replace, `null`
  and 400 cases; a PUT without `auth` on an OAuth account signs it out; `canAdd`. Its existing cases, and those of
  `accounts-oauth.test.ts`, are not edited (AC-7).
- `packages/core/test/backup.test.ts`: an account's client secret is exported.
- `apps/cli/test/account-commands.test.ts`: the new flags, `account auth` (an account and `default`), the SIGN-IN
  column, the refusal and exit code, the hint only for OAuth accounts.
- `apps/web/test/accounts.test.tsx`: row labels; Add account with OAuth (and the secret name with a long server
  and account name); Change sign-in on the default row sends the server PATCH (AC-5); the leaving-OAuth
  confirmation; the note for http and stdio (AC-6); `apps/web/test/add-server.test.tsx` (the edit page): the
  confirmation when the server leaves OAuth.

### Risks

- **A server's API key sent alongside another login's token:** decided only in `accountEntry`; AC-1 checks the
  headers the fixture received. Riskiest step: 1.
- **A reader that still asks the server entry:** the list in "Files that change" is every place found that reads
  `auth === 'oauth'` from a server entry (`grep "auth === 'oauth'"` over `packages` and `apps`); the build repeats
  that grep and records each hit in the build note.
- **Tokens left behind:** every route that leaves OAuth calls `forget` first; a hand edit of `config.json` skips
  the revocation, but `reconcile` still deletes the record (written in the build note as a limit).
- **DELETE of an OAuth account now revokes its token first** (today the record is only deleted): the spec does
  not say; put to the owner below.
- **For the owner** (answered 2026-12-24: the first choice of each):
  1. Removing an OAuth account revokes its token first (today the record is only deleted), or keeps today's
     behaviour.
  2. The stdio refusal message for the API and CLI, as written in the `account-routes.ts` row (the spec gives only
     the http one).
  3. The spec says an account's unused `oauth` is listed "as a server's is"; servers do not do that today. The plan
     adds the rule for accounts only, or for servers too.

### Proof

| Criterion | Shown by |
|---|---|
| AC-1 | `packages/core/test/accounts-auth-types.test.ts`: "an OAuth account on a header server sends its token and none of the server's secret headers" |
| AC-2 | same file: "a header account on an OAuth server sends its headers and never asks to sign in" |
| AC-3 | same file: "an account's own client ID is used for its sign-in only" |
| AC-4 | same file: "leaving OAuth revokes and forgets the sign-in"; `apps/web/test/accounts.test.tsx`: the confirmation |
| AC-5 | `apps/web/test/accounts.test.tsx`: "Change sign-in on the default account changes the server"; the walk |
| AC-6 | `packages/core/test/accounts.test.ts` (409), `apps/cli/test/account-commands.test.ts` (exit 1), `apps/web/test/accounts.test.tsx` (note) |
| AC-7 | `packages/shared/test/accounts.test.ts`: a following account gives the same entry as before; the existing `packages/core/test/accounts.test.ts` and `accounts-oauth.test.ts` cases pass unedited |
| AC-8 | `apps/web/test/accounts.test.tsx` and `apps/cli/test/account-commands.test.ts` (SIGN-IN column); the walk |

Commands: `pnpm typecheck`, `pnpm lint`, `pnpm format:check` (the untracked `MCPier-redesign.html` is the known
exception), `pnpm test`, `node scripts/check-docs.mjs`.

Walk: a test gateway with `MCPIER_HOME=<temp>`, `MCPIER_PORT=47811`, `MCPIER_TEST_FORBIDDEN_HOME` set to the real
data directory and `MCPIER_TEST_CLIENT_ROOT=<temp>`, with the fixtures only. The walk's server is named
`mcpiertest-api` so every secret it creates starts with `mcpiertest-`. A header server (the `apiKey` fixture)
gets an OAuth account, signs it in, calls a tool with each account; change it back to Headers (confirm, see it
signed out); change the default account to OAuth and back; a server with no credentials shows the note; remove
the accounts, then delete every `mcpiertest-` secret created (the way back). Awkward data: an accented label, a
255-character client ID, an empty scopes list, a server and account name of 48 characters each.

### Rejected alternatives

- **Deciding the header filter in the connection code:** every reader of an account would have to repeat it;
  `accountEntry` is where the account entry is built.
- **A separate `authType` field with `"headers"`:** the server already calls this `auth: "none" | "oauth"`; the
  same field and values keep one meaning in the config.
- **`signOut` and leaving the record to `reconcile`:** `signOut` keeps the registration and `reconcile` runs
  after the write; `forget` revokes and removes in one call.

## Decided while building

- **Forget after the write, not before.** The routes call `oauth.beforeChange(server)`, which reads the stored
  sign-in of each connection that uses OAuth now, and calls what it returns once `config.update` has written the
  change: it revokes and deletes the sign-in of each connection that no longer uses OAuth or no longer exists.
  Validation happens inside `config.update`, so forgetting first would sign accounts out of a change that is then
  refused; the records are read first because the write starts the tidy-up (`reconcile`), which would delete them
  before they could be revoked. A failure is logged and the change stands, as planned.
- **`AccountListResponse.transport`** (not in the plan): the CLI's SIGN-IN column shows "-" for a stdio server's
  accounts instead of "headers". `list_servers` names the sign-in type for remote servers only, for the same
  reason (`accounts: default, work` stays as it was for stdio).
- **An OAuth account of a header server has no rows for the server's secret headers** in Add account: it would
  not send them.
- **The fixture's header log** records every MCP request (401s too); the AC-1 test marks the work account's
  requests with its own header to tell them from the default connection's.
- The grep for `auth === 'oauth'` left these server-level readers, each correct as it is: `runtime.ts` and
  `http-connector.ts` (they get the account entry), `server-detail.tsx` (the server's own Authorization card),
  `entry-form.ts` and `add-server.tsx` (the server form), `import.ts` (importing a client's config).

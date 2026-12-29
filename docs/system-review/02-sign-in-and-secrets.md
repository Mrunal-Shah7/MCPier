# 02. Sign-in and secrets

_2026-12-10. Made from the code, SPEC.md (2.0.0, 7.1 and 7.2) and README.md. Marks: see [README.md](README.md)._

## Planned changes

| Change | Kind | What will change | Triage | State |
|---|---|---|---|---|
| [047](../changes/047-sign-in-tab-closes/build.md) | light | The window of a finished sign-in closes by itself | TR-099 | built (`feature/update-and-registry`) |
| [031](../changes/031-linux/spec.md) | full | MCPier on Linux | TR-075 | merged (PR 44) |
| [032](../changes/032-mcp-sdk-2-6/build.md) | light | MCP SDK 2.6.0 replaces a repeated `prompt` itself; MCPier's own fix is gone | TR-077 | merged (PR 44) |
| [025](../changes/025-debug-run-fixes/build.md) | light | The debug run's bugs | TR-059 to TR-066 | built (`fix/debug-run-59`) |
| [022](../changes/022-account-auth-types/spec.md) | full | Each account chooses headers or OAuth; OAuth sign-ins are per connection (`accountEntry` + `isOAuthEntry`); `beforeChange` revokes and forgets a sign-in a change takes out of OAuth, once written | [TR-056](../triage.md) | merged (PR 38) |

## What it is for

Keeping the credentials MCPier's servers need: secrets in Windows Credential Manager, and OAuth sign-ins to remote
servers (including sign-in started from the chat).

## Who uses it, and where

- **People:** the user (dashboard, CLI); the model, which can hand the user a sign-in link.
- **Screens or routes:** `/secrets` (`apps/web/src/pages/secrets.tsx`); the Authorization card on
  `/servers/:name` (`apps/web/src/components/authorization.tsx`); `/oauth/callback`, `/auth/connect` [code]
- **CLI:** `mcpier secret set|list|delete`, `mcpier auth login|status|refresh|logout|cimd-document`
  (`apps/cli/src/commands/secret.ts`, `auth.ts`) [code]
- **Backend:** `packages/core/src/oauth/` (service, store, pending, sign-in-links),
  `packages/core/src/secrets/` (resolve, redact), `platform/windows/secret-store.ts`,
  `gateway/oauth-routes.ts`, `gateway/oauth-page.ts`; schema `packages/shared/src/oauth.ts`, `secrets.ts` [code]

## How it works

- **Secrets:** one generic credential per secret, service `MCPier/`, account the secret name; values up to 1,280
  characters (`SECRET_VALUE_MAX_LENGTH`, `packages/shared/src/secrets.ts`); longer values are refused [code].
  `secret set` reads the value from a hidden prompt, never an argument [code; SPEC.md 7.2]. The Secrets page lists
  names, the last four characters of values of 8+ characters, which servers use each, and references to missing
  secrets [code; SPEC.md 8].
- **OAuth sign-in:** discovery, then registration (a configured client ID, CIMD when `cimdUrl` is set and the
  server supports it, else dynamic client registration), PKCE, the browser flow with the loopback callback
  `/oauth/callback`, token refresh, step-up on 403, sign-out with revocation, and forgetting a registration
  (`packages/core/src/oauth/service.ts`) [code].
- **After the browser sign-in:** the page says that it worked and closes its window after 1.5 seconds, by a script of its own
  (`/oauth/callback.js`, public). A tab that the user opened from a link cannot be closed by a page and stays; a failed
  sign-in stays too [tested: `oauth-flow.test.ts`, `dashboard.test.ts`, TR-099].
- **One `prompt`:** when the authorization endpoint already carries `prompt` and the sign-in asks for
  `offline_access`, the SDK's `prompt=consent` replaces it; other parameters of the endpoint stay
  (`startSignIn`) [code; `packages/core/test/oauth-scopes.test.ts`].
- **Resource indicator:** the RFC 8707 `resource` is the one the server's protected-resource metadata names
  (checked against the server URL). A server without that metadata gets none, in sign-in, code exchange and
  refresh, as the SDK's `selectResourceURL` does (`discover`) [code; `packages/core/test/oauth-no-resource.test.ts`].
- **Token storage:** one record per OAuth connection in `oauth\<server>.json`, AES-256-GCM, bound to the server
  name; the 32-byte key is in Credential Manager under the internal account `OAuthStoreKey`
  (`packages/core/src/oauth/store.ts`) [code].
- **Accounts:** each account of an OAuth server signs in on its own (`mcpier auth login <server> --account <name>`)
  [code].
- **Sign-in from the chat:** when a server needs sign-in, `list_servers` and `call_tool` give the model a one-time
  link `http://127.0.0.1:<port>/auth/connect?code=…`; it works once, for 10 minutes, kept in memory only and
  compared in constant time; opening it starts that server's sign-in (`packages/core/src/oauth/sign-in-links.ts`)
  [code]. A client with URL-mode elicitation is asked directly [code; README.md].
- **API:** `GET /api/auth`, `GET /api/auth/cimd-document`, `GET /api/servers/:name/auth`,
  `POST /api/servers/:name/auth/{login|refresh|logout|forget}`, `GET|PUT|DELETE /api/secrets[/:name]` [code]

## Rules it enforces

- Config never holds a secret value: only `secret:<name>` references [code].
- Secret values and tokens are never written to config, logs or the call log; resolved values are redacted
  before anything is stored (`packages/core/src/secrets/redact.ts`) [code; `packages/core/test/secrets.test.ts`].
- Sign-in links and the hand-off code never reach a request log (query string not logged) [code].
- Deleting a secret that a server references needs an explicit "delete anyway" [code; SPEC.md 8].

## Since change 025

- A client registration the provider refuses is dropped, and after two unanswered sign-ins MCPier registers again [tested: `debug-run.test.ts`].
- Deleting a server revokes its sign-ins [tested: `debug-run.test.ts`]. An account's own OAuth client counts when it follows an OAuth server [tested: `debug-run.test.ts`].
- Secret fields are masked text fields where the browser can mask one, so no saved login is filled in [observed: built-in
  browser]. A new secret with an existing name says it replaces it [tested: `debug-run.test.tsx`].

## Since change 031 (Linux)

- Secrets are in `secrets.json` in the data directory, each encrypted with AES-256-GCM and bound to its name; names are
  readable. The key is in `~/.config/mcpier/secret-key` for the usual data directory, else beside the secrets. Both are 600
  [tested: `linux-secrets.test.ts`].
- A key is made only when neither file exists. Without the right key every call fails with the API code `secret_store` and
  names both files; nothing is written, and OAuth records stay. A key that is put back is used at once; servers that
  failed meanwhile need a restart [tested].
- Any program of the same user can read both files: weaker than Credential Manager (spec of 031, "Risks and limits").

## Since change 037

- A sign-in whose browser is back counts as waiting until its tokens are saved or it has failed, so a status is never neither [tested: `oauth-api.test.ts`].

## Problems found

| # | Problem | Status |
|---|---|---|
| 1 | The Secrets page's delete confirmation has a see-through background; table rows show through its text [observed] (TR-007) | fixed, change 005 |
| 2 | An authorization endpoint that already carries `prompt` got a second one with `offline_access`; Microsoft refuses it, AADSTS9000411 (TR-053) | fixed, change 019 |
| 3 | A server without protected-resource metadata got its own URL as `resource`; Microsoft refuses it, AADSTS9010010 (TR-055) | fixed, change 021 |

## Questions

None yet.

## How to test it

Checklist: [00-smoke.md](checklists/00-smoke.md) row S-07. Tests: `packages/core/test/oauth-flow.test.ts`,
`oauth-store.test.ts`, `oauth-api.test.ts`, `oauth-scopes.test.ts`, `chat-sign-in.test.ts`, `accounts-oauth.test.ts`,
`secrets.test.ts`, `keyring.opt-in.test.ts` (`MCPIER_TEST_KEYRING=1`). Test data: the OAuth fixture server
(`packages/test-fixtures/src/http-oauth.ts`); secrets named `MCPierTest-…`.

## Not yet checked

Secret set and delete walked by the smoke checklist on 2026-12-10 ([run](../runs/2026-12-10-smoke.md)) [observed]. Real OAuth providers (Notion, Atlassian, Canva) not signed in to in this setup; only the owner can.

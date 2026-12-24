# Spec: Accounts with their own way of signing in

**Status:** Accepted (owner, 2026-12-24)
**Triage:** [TR-056](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-24
**Modules:** [01 servers](../../system-review/01-servers.md), [02 sign-in and secrets](../../system-review/02-sign-in-and-secrets.md), [03 client endpoint and meta-tools](../../system-review/03-client-endpoint-and-meta-tools.md), [07 profiles](../../system-review/07-profiles.md)
**EGM review:** skipped (owner, 2026-12-24): the owner chose to go ahead without it

## Summary

Every account of an HTTP server, the default one included, chooses how it signs in: **Headers** (values it sends
with each request, such as an API key) or **OAuth** (its own browser sign-in, optionally with its own client ID).
Today all accounts sign in the way the server entry does. **Add account** is offered only where an account has
something of its own to hold.

## What will change

- **Config:** an account may set `auth` (`"none"` or `"oauth"`, as a server does) and `oauth` (the same block a
  server has: `clientId`, `clientSecret` as `secret:<name>`, `scopes`). Without `auth` an account signs in the way
  its server does, as today. The default account's sign-in type is the server entry's own `auth`, `headers` and
  `oauth`.
- **Which headers an account sends:**
  - An account that signs in the way its server does: the server's headers with its own over them (as today).
  - An OAuth account on a header server: the server's headers **except** those holding a secret reference
    (`secret:<name>`, with or without a scheme such as `Bearer`) and `Authorization`, with its own headers over
    them. The server's credentials never travel with another login's token.
  - A header account on an OAuth server: the server's headers with its own over them, and no OAuth sign-in.
- **OAuth for an account:** an OAuth account signs in on its own, as accounts of OAuth servers do today
  (`mcpier auth login <server> --account <name>`, the Sign in button on its row, the sign-in link from the chat).
  Its client is its own `oauth.clientId` (and secret) when set, else the server's `oauth.clientId` when the server
  is OAuth, else MCPier registers one (CIMD or dynamic registration, as for a server). Its scopes are its own
  `oauth.scopes`, else the server's, else the server's advertised ones.
- **Dashboard, server page, Accounts:**
  - Each row, the default one included, shows its sign-in type: "Headers" or "OAuth", and for OAuth whether it is
    signed in ("Signed in", "Needs sign-in").
  - **Add account** asks "How does this account sign in?" with **Headers** and **OAuth**, preselected to the
    server's way. Headers shows the header rows as today. OAuth shows an optional **Client ID**, **Client secret**
    (stored as a secret) and **Scopes**, then offers **Sign in now**.
  - Each row has **Change sign-in**, which opens the same choice for that account. For the default account it
    edits the server's own `auth`, headers and `oauth` (the same change **Edit** makes).
- **Add account hidden:** an HTTP server with `auth: "none"` and no headers, and a stdio server with no
  environment variables, show no **Add account**. In its place: "This server uses no credentials, so it has
  nothing a second account could change. Add a header or switch it to OAuth to add accounts." (stdio: "Add an
  environment variable to add accounts."). Accounts that already exist stay listed and usable.
- **CLI:** `mcpier server account add <server> <account>` takes `--oauth`, `--client-id <id>`,
  `--client-secret secret:<name>` and `--scope <scope>` (repeatable) besides `--header`. New
  `mcpier server account auth <server> <account> --oauth | --headers` changes one account's way (the default
  account: the server's). `mcpier server account list` shows a SIGN-IN column ("headers", "oauth").
  `--client-secret` takes only a secret reference, as servers do. With no credentials, `account add` answers:
  "<server> uses no credentials, so a second account has nothing of its own to set. Add a header or switch it
  to OAuth first." and exits 1.
- **API:** `POST /api/servers/:name/accounts` and `PATCH …/accounts/:account` accept `auth` and `oauth`;
  `AccountSummary` gains `auth: "none" | "oauth"` (its `oauth` flag stays, now per account) and `canAdd` on the
  list response says whether **Add account** applies. A refused add answers 409 with the message above.
- **The chat:** `list_servers` names each account's sign-in type; an account that needs sign-in gets its sign-in
  link as accounts of OAuth servers do today.

## What will not change

- **stdio servers:** their accounts set environment variables only; they have no OAuth.
- **Calls, profiles, the call log, firewall and approvals:** an account is chosen and recorded as today,
  whatever its sign-in type.
- **Token storage:** one encrypted record per server and account, as today.
- **Existing configs:** an account without `auth` behaves exactly as before.

## Rules and edge cases

- **Changing an account from OAuth to Headers** (or the server from OAuth to none): its sign-in is signed out
  (tokens revoked where the provider allows) and forgotten, after a confirmation: "Signing <account> in with
  headers signs it out of <server> and forgets its OAuth sign-in." Changing back needs a new sign-in.
- **Changing to OAuth:** the account shows "Needs sign-in" until it signs in; calls with it answer the needs
  sign-in result with its link, as today.
- **An account's own client ID changes:** its sign-in is forgotten (it belonged to the old client) and it needs
  a new sign-in, as a server's does today.
- **Removing headers from a server** so it has no credentials: its accounts stay; only **Add account** goes.
- **An account's `oauth` while its `auth` is `"none"`:** kept but unused, and listed as an unused key by the
  config check, as a server's is.
- **Names:** unchanged (slugs, unique per server, never "default").
- **Restore from a backup made before this change:** accounts without `auth` behave as before.

## Alternatives considered

- **A second server entry per login type:** works today, but the model then sees two servers, profiles and the
  call log treat them apart, and the owner asked for one server with accounts.
- **Accounts inherit every server header:** simplest, but an OAuth account would send the server's API key next
  to its own token: the provider may answer as the key's owner, and a secret goes where it is not needed.

## Risks and limits

- **A provider that wants the API-key header and OAuth together:** the OAuth account can set that header itself.
- **More sign-ins to keep:** each OAuth account refreshes on its own; a failed refresh shows "Needs sign-in" on
  that row and in the notifications drawer, as today.

## Acceptance criteria

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | A header server gets an OAuth account and it signs in | Calls with it carry its token and none of the server's secret headers; the default account still sends its header | core test |
| AC-2 | An OAuth server gets a header account | Calls with it carry its headers and no OAuth token; it never asks to sign in | core test |
| AC-3 | An OAuth account sets its own client ID | Its sign-in uses that client; the server's sign-in keeps its own | core test |
| AC-4 | An account changes from OAuth to Headers, confirmed | Its tokens are revoked and forgotten; it shows "Headers" | core and web tests |
| AC-5 | The default account's sign-in is changed from its row | The server entry's `auth`, headers and `oauth` change, as with Edit | web test, walk |
| AC-6 | A server has no headers and no OAuth (or stdio with no env) | No Add account, the note is shown; `account add` exits 1 with the message; the API answers 409 | web, CLI and API tests |
| AC-7 | A config made before this change | Accounts behave exactly as before | core test |
| AC-8 | The Accounts section and `account list` | Each account shows its sign-in type and state | web and CLI tests, walk |

## Concerns

None.

## Questions for the owner

1. An OAuth account on a header server: leave out the server's secret headers and `Authorization` (as above), or
   send every server header?
   **Answer (owner, 2026-12-24):** leave them out, as above.
2. Changing an account from OAuth to Headers: sign it out and forget its sign-in (as above), or keep the tokens in
   case it changes back?
   **Answer (owner, 2026-12-24):** sign it out and forget its sign-in, after a confirmation.

## Revisions

- 2026-12-24 (owner, from the plan's EGM review): removing an OAuth account revokes its token first; a stdio
  server without environment variables refuses a new account with "<server> uses no credentials, so a second
  account has nothing of its own to set. Add an environment variable first." (API and CLI); an account's unused
  `oauth` is listed as unused for accounts only (servers do not do this today).

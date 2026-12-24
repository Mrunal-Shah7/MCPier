# Intent: Accounts with their own way of signing in

**Status:** Accepted (owner, 2026-12-24)
**Triage:** [TR-056](../../triage.md) · **Raised by:** Owner · **Written:** 2026-12-24 by Owner, with Claude
**From:** none
**Build order:** none

## Problem

A server can have several accounts, but every account signs in the way the server does. An HTTP server set up
with a header (an API key or a personal token) gives each extra account only its own header values; a server set
up for OAuth gives each extra account only its own OAuth sign-in. Some services offer both: a personal token for
one login and an OAuth sign-in for another (a work account whose organization allows only OAuth, say). Today
that needs a second server entry with a different name, so the model sees two servers instead of one server with
two accounts.

Separately, the Accounts section and **Add account** appear on every server, including an HTTP server that uses
no credentials at all. There, a second account has nothing to hold, so the button only invites a pointless
entry.

## Proposed outcome

- Every account of an HTTP server, the default one included, chooses how it signs in: with headers, or with its
  own OAuth sign-in (optionally with its own client ID). Calls, profiles, the call log, firewall and approvals treat
  it as they treat any account today.
- The dashboard and the CLI show each account's way of signing in, and its state (connected, needs sign-in).
- A server that uses no credentials does not offer **Add account**; it says why, and what makes accounts
  possible (adding a header, or switching the server to OAuth).

## Affected users and systems

- **Users:** the owner and anyone with several logins to one service, adding and using accounts from the
  dashboard, the CLI and the chat.
- **Modules:** 01-servers (accounts, the server page), 02-sign-in-and-secrets (an OAuth sign-in per account on a
  server that is not itself OAuth), 07-profiles (account rules), 03-client-endpoint-and-meta-tools
  (`list_servers`, `call_tool`).
- **Outside systems:** each OAuth provider: an account's sign-in registers and stores tokens as accounts do today.

## Constraints

- Existing configs keep working unchanged: an account that says nothing signs in the way its server does.
- stdio servers are out of scope: their accounts set environment variables, and they have no OAuth.
- No secret value in config: header values stay `secret:<name>` references.
- Tokens stay per server and account, encrypted, as today.

## Open questions

Answered by the owner, 2026-12-24:

1. Both the default account and extra accounts choose, and can change, how they sign in. (The default account's
   way is the server entry's own.)
2. A server with no credentials hides **Add account**.
3. A stdio server with no environment variables hides it too.
4. An OAuth account may set its own client ID.

## Revisions

None.

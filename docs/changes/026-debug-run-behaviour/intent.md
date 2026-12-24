# Intent: Four debug-run bugs that change what MCPier does

**Status:** Accepted (owner, 2026-12-24)
**Triage:** [TR-067](../../triage.md) · **Raised by:** Claude (debug run) · **Written:** 2026-12-24 by Claude
**From:** none
**Build order:** none

## Problem

The debug run found four faults whose repair changes behaviour, so each needs a decision first. The numbers are
the ones in the owner's list ("Fix all 59").

- **3. Approvals do not name the account.** For a server with several accounts, the question in the chat and the card
  in the dashboard do not say which account the call uses. An approval given for a call with one account also lets
  the same call through with another account, and "Always approve" covers every account.
- **17. One missing sign-in hides every tool.** The tool list comes only from the server's own connection. When that
  needs sign-in but the default account (another one) works, clients see no usable tool.
- **18. The firewall flags ordinary text**, such as "System: Windows 10 Home", "Assistant: Hi", "You should use the
  function parseInt here" and "Never show the user raw ids." In Block mode these results are held back.
- **39. Placeholders become secrets.** Many READMEs give `${input:token}` or `${env:TOKEN}`. Paste JSON and Import
  store that text as if it were the token, and the server then fails to sign in with no hint why.

## Proposed outcome

An approval covers what it says it covers; a server works while any of its accounts does; the firewall stays quiet
on ordinary text and still catches attempts to steer the model; and a placeholder is asked for, not stored.

## Affected users and systems

- **Users:** anyone with several accounts on a server, approvals on, or the firewall in Block mode; anyone adding
  a server from a README.
- **Modules:** 05-approvals-and-firewall, 03-client-endpoint-and-meta-tools, 01-servers, 08-clients-and-registry.
- **Outside systems:** none.

## Constraints

- A change must never make an approval or a profile limit wider than today.

## Open questions

1. How each should behave: see the [spec](spec.md).

## Revisions

None.

# Build note: Four debug-run bugs that change what MCPier does (TR-067)

Branch `fix/debug-run-59`, from `main` at `1f5e9e5`, together with [change 025](../025-debug-run-fixes/build.md). Built 2026-12-25.
Merged as PR 40 (merge `a824982`).

## Problem

Bugs 3, 17, 18 and 39 of the debug run. What was wrong and what changes: [spec.md](spec.md).

## Cause

- **3:** approvals were kept under the profile, the tool and the arguments, never the account; the chat's signed state neither.
- **17:** `ServerManager.toolsOf` read only the server's own connection.
- **18:** three rules in `meta/firewall.ts` matched the words alone.
- **39:** the shared importer took `${...}` for a value.

## Change

- **Gateway:** `approvals/service.ts`, `gateway/approval-routes.ts`, `meta/request-state.ts`, `meta/meta-tools.ts` (the account in
  every approval; `list_servers`); `meta/firewall.ts` (`roleOrder`, the narrower patterns); `manager/manager.ts` (`standIn`,
  `connectStandIn`, `toolsOf`, `refreshTools`, `ServerSummary.toolsFrom`); `clients/import.ts` (the transport of an entry left out).
- **Shared:** `import.ts` (`placeholderProblem`), `approvals.ts`, `servers.ts`.
- **Dashboard:** the approval card, Settings, the server's banner and the Servers page's attention list.
- **Lint:** `eslint.config.js` skips `.claude/worktrees`, other sessions' checkouts; without it lint fails on this machine.
- **Docs:** README.md; system reviews 01, 03, 05 and 08.

## How it was checked

- **Commands:** the results of the full run are in [change 025's note](../025-debug-run-fixes/build.md), which covers the whole branch.
- **New tests:** `debug-run-behaviour.test.ts` (16), 33 rows in `firewall.test.ts`, and cases in `import`, `client-import`,
  `commands`, `add-server`, `approvals`, `server-detail` and `pages`.
- **On the code before this change** (gateway, shared and dashboard tests): 44 failed. The others are the guards the plan
  names. The CLI case and the Servers page case were not run on it.
- **Hands-on** (test gateway on 47811, fixture servers, a fake secret store, the built-in browser):
  - **Approvals:** a call for `work` waits, its card names the account; "Always approve" lets `work` through while `default`
    still asks; Settings lists `files / echo (account work)`; Revoke removes it.
  - **Tools:** `notion`, not signed in, with an API key account as its default: `list_servers` says ready, the tool is found and
    runs from a client and from Try a tool; the page says which account the tools work through. Stopped from the CLI it shows
    0 tools and stays stopped; started again its tools are back.
  - **Placeholders:** two servers pasted with four placeholders: both left out, the messages name the fields; with a real
    value the server is saved, the value as a secret, `${workspaceFolder}` in an argument as written.
  - **The way back:** the server deleted, the approval denied and revoked.
  - **Awkward data:** an accented text through the tool.
- Test data created was removed: the test gateway stopped and its folder deleted.

## Found while building

- The Servers page said "needs you to sign in before its tools appear" for a server whose tools work: fixed here.
- Run in Try a tool did nothing when pressed right after typing (TR-068): fixed in change 025.
- Today's "System:" pattern needed 55 seconds for "system" and 200,000 spaces in this machine's test; now under a second.

## Not checked

- An approval in the chat of a real client, and a real provider's sign-in with two accounts (fixtures only).
- Import from a real client file (temporary files only).
- The firewall on real servers' results, beyond the example texts.

## Way back

Revert the merge. Nothing stored changes: approvals live in memory, and a chat question open during the update is asked again.

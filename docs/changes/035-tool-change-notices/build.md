# Build note: Hear that a server's tools changed on the newer protocol (TR-081)

Built 2026-12-27 on `feature/meta-tool-texts`, beside change 033, at the owner's word ("Do this task here"). The two touch
different code. Merged into `main` as PR 44.

## Problem

A server that announces changes of its tools was not heard when it uses protocol 2026-07-28. MCPier kept the old list until
it connected again, someone pressed Refresh, or the list's `ttlMs` passed. The MCP SDK declares such notices for every server
that does not say otherwise, so most servers on that protocol were affected.

## Cause

`createUpstreamClient` (`packages/core/src/upstream/client.ts`) only sets a handler for `notifications/tools/list_changed`. On
2025-11-25 a server tells every client; on 2026-07-28 only those that opened a subscription (`subscriptions/listen`), which
MCPier never did.

## Change

- **Gateway:**
  - `upstream/client.ts`: `subscribeToChanges`. On 2026-07-28, when the server says it announces changes, MCPier subscribes. When the
    subscription ends it subscribes again, after 1 s, doubling to 60 s, and lists the tools once more, because they may have
    changed meanwhile. A server that refuses is asked once.
  - `upstream/http-connector.ts`, `stdio-connector.ts`: call it once connected. It holds up the first listing for at most 1 s,
    so that no change falls between the two.
- **Not used:** the SDK's own `listChanged` option. It waits for the server's answer inside the connection, up to the start-up time
  limit, and does not subscribe again.
- **Test fixtures:** the changing server can announce changes, refuse a subscription, ignore it or drop it; `--announce` for walks.
- **Docs:** system review 01; the plan of [change 028](../028-server-skills/plan.md), which uses the same function for skills.

## How it was checked

- **Commands:** type check, lint, format check: clean. `pnpm test`: 1965 passed, 22 failed, 5 skipped, while another program
  loaded the machine; the failures were time limits in tests that start the CLI, and one in the logon task test (TR-003, TR-016). Those
  nine files and seven that use the changed code, run again on the final code: 225 passed, none failed. After the full run only two log
  lines changed.
- **New tests:** `change-notices.test.ts` (6): listed again at once and only once; a dropped subscription, with a change meanwhile; a
  stopped server; a server that refuses, never answers, or announces nothing. `connectors.test.ts`: the stdio test now runs on both
  protocols. Before the fix the four tests that need a subscription and the stdio one on 2026-07-28 failed.
- **Hands-on** (guarded test gateway on 47811, the changing fixture as its own process):
  - The tools file changed: `mcpier tools list` had the new text and the new tool 2 s later, without a Refresh, and `mcpier
    changes list` showed both.
  - The server was killed and started again with other tools: they were there 2 s later; the server stayed ready.
  - An accented tool name throughout.
- **Run log:** none.
- Test data created was removed: gateway and fixture stopped, their folder deleted, both ports free.

## Found while building

- Nothing else.

## Not checked

- A real server on 2026-07-28: only fixtures.
- A server behind a proxy that cuts long connections: a dropped subscription was tried, not a real proxy. Such a server gets one more
  `tools/list` each time, at most one a minute when its connections last less than a minute.

## Way back

Revert the commit. MCPier then reads the list only at a connection, on Refresh and after its `ttlMs`, as before.

# Spec: The cards setting also stops MCPier claiming cards to servers

**Status:** Accepted (owner, 2026-12-12)
**Triage:** [TR-040](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-12
**Modules:** [03 client endpoint and meta-tools](../../system-review/03-client-endpoint-and-meta-tools.md),
[01 servers](../../system-review/01-servers.md)
**EGM review:** skipped (owner, 2026-12-12): the owner approved the spec without one

## Summary

Today "Cards in the chat" only decides whether MCPier passes cards on to chat apps; MCPier still tells every server
it can show them, so a server like GitHub answers its write tools with a form. With this change, turning the
setting off also stops that claim: servers see a client that cannot show cards and run their tools directly.

## What will change

- **What MCPier tells servers:** with cards off, MCPier no longer declares the MCP Apps extension
  (`io.modelcontextprotocol/ui`) to any server, neither when it connects nor in the per-request capabilities of
  2026-07-28 connections. With cards on (the default), nothing changes.
- **When a change takes effect:**
  - 2026-07-28 connections: from the next tool call; no restart.
  - Older connections, which state capabilities only once when they connect: MCPier restarts each running server
    on such a connection when the setting changes, the way it does when a server's own settings change. Its
    log reads "Cards setting changed; restarting it". Stopped and disabled servers stay as they are.
- **Settings page,** "Cards in the chat": the hint becomes "Some servers send interactive cards (MCP Apps) with
  their results. With this on, clients that can show cards (like Claude) get them through MCPier, and the card's
  own tools are offered to the card only. With it off, MCPier tells servers it cannot show cards, so servers that
  would ask through a card (like GitHub's pull request and issue forms) act directly. Servers on older
  connections restart when you change it; clients may need to reconnect."
- **GitHub, with cards off:** `create_pull_request`, `update_pull_request` and `issue_write` called through
  MCPier (`call_tool`, `execute`, or a card-capable client) run and return their result.

## What will not change

- **The default:** cards stay on. A fresh install behaves as today.
- **Cards for clients that can show them:** with the setting on, card tools still pass through as today.
- **Approvals, the firewall, the call log and the result size limit:** they apply to every call as before, so
  a write tool that now runs directly still goes through MCPier's own approval when it is configured.
- **Per-client or per-call choice:** not offered. The owner chose the single switch over a second connection
  for calls that cannot show a card (2026-12-12).

## Rules and edge cases

- A server that offers card tools only to clients that show cards may list fewer tools, or tools under other
  names, once cards are off. MCPier treats that like any tool-list change.
- Changing the setting twice in a row restarts an older-connection server once per change; a restart already
  under way is not started again.
- A call in flight while the setting changes finishes with the capabilities it started with.
- The setting is restored from a backup like any other setting; restoring a different value acts as a change.

## Alternatives considered

- **A second connection without cards, used for calls whose result cannot show a card:** fixes it for every
  client automatically, but doubles connections to card servers and is a larger change; the owner chose the
  switch (2026-12-12).
- **Sending GitHub's `_ui_submitted: true` on calls that cannot show a card:** GitHub-only, and it fakes the
  user's form submission. Rejected.
- **Cards off by default:** would fix Claude Code out of the box but take cards away from Claude Desktop users.
  Left as a question below.

## Risks and limits

- **Restarting servers when the setting changes:** a call in flight on an older-connection server can fail.
  Limited to older connections, and only on a deliberate change in Settings.
- **With cards on, the problem stays for chat apps that declare cards but do not show them** (Claude Code in the
  desktop app, as seen 2026-12-12). The fix is turning the setting off; the hint says so.

## Acceptance criteria

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | Cards are off and MCPier connects to a server | The `initialize` request carries no `io.modelcontextprotocol/ui` extension | core test with a fixture server recording its client's capabilities |
| AC-2 | Cards are off and a tool is called on a 2026-07-28 connection | The per-request capabilities carry no `io.modelcontextprotocol/ui` extension | core test |
| AC-3 | Cards are on (or never set) | Both carry the extension, as today | core test |
| AC-4 | The setting changes while an older-connection server runs | That server restarts once and its log reads "Cards setting changed; restarting it"; 2026-07-28 and stopped servers do not restart | core test |
| AC-5 | A fixture tool that answers with a form when its client declares cards is called through `call_tool` with cards off | It runs and returns its result | core test with a card fixture |
| AC-6 | The owner opens Settings | The "Cards in the chat" hint reads as above | web test, walk |
| AC-7 | Cards are off in the running product and GitHub's `create_pull_request` is called through MCPier | The pull request opens and its link comes back | owner's check against real GitHub (Claude does not open pull requests for testing) |

## Concerns

None. SPEC.md does not describe cards (T-004); README.md's description of the setting is updated with the code.

## Questions for the owner

1. Should cards stay on by default (assumed: yes, so Claude Desktop keeps its cards), or be off by default?
   **Answer (owner, 2026-12-12):** Keep on.

## Revisions

None.

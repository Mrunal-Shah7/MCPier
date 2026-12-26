# Intent: See and edit what MCPier's own tools tell the model

**Status:** Accepted (owner, 2026-12-26)
**Triage:** [TR-078](../../triage.md) · **Raised by:** Owner · **Written:** 2026-12-26 by Claude, from the owner's
request
**From:** none (SPEC.md 5 fixes the meta-tools' texts)
**Build order:** none

## Problem

A client connected to MCPier sees a few tools of MCPier's own: `list_servers`, `search_tools`, `call_tool` and
`execute`. How well an agent uses the servers behind MCPier depends on their descriptions. The owner can neither see in
the dashboard which of them a client gets and what they say, nor change a word: the texts are fixed in the code.

## Proposed outcome

- The owner sees in Settings which meta-tools clients get now, with the text each client reads.
- They can change a description there, and the instructions MCPier sends when a client connects, and go back to
  MCPier's own text.

Someone would notice by rewording `search_tools` in Settings and seeing the new text in a client that connects next.

## Affected users and systems

- **Users:** the owner; the agents in every connected client.
- **Modules:** 03 client endpoint and meta-tools, 04 code mode, 09 backup and restore, 10 platform (settings).
- **Outside systems:** none.

## Constraints

- Nothing changes for anyone who edits nothing.
- The tools' names, inputs and behaviour stay as they are.

## Open questions

None beyond those in the spec.

## Revisions

None.

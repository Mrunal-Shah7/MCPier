# Intent: Add your own skills

**Status:** Accepted (owner, 2026-12-26)
**Triage:** [TR-079](../../triage.md) · **Raised by:** Owner · **Written:** 2026-12-26 by Claude, from the owner's
request ("A user shall be able to add his own skill.")
**From:** none. Builds on [change 028](../028-server-skills/spec.md)
**Build order:** none

## Problem

A skill teaches an agent to use a server's tools well. Change 028 passes on the skills a server sends over MCP, and only
those. Many servers send none, or publish their skill somewhere else, such as a GitHub repository, and the owner may want
to write down how they themselves use a server. None of these can reach an agent through MCPier.

## Proposed outcome

- The owner adds a skill of their own to MCPier, and agents find and read it like a server's.
- They see it beside the servers' skills, marked as theirs, and can change it, switch it off and remove it.

Someone would notice by adding a skill for a server that has none and seeing an agent in Claude Code or Cursor load it.

## Affected users and systems

- **Users:** the owner; the agents in every connected client.
- **Modules:** 01 servers, 03 client endpoint and meta-tools, 05 approvals and firewall, 07 profiles, 09 backup and
  restore.
- **Outside systems:** wherever a skill is taken from, if that is more than a file or a folder.

## Constraints

- Built after change 028, whose skill list, `load_skill` and switches it uses.
- An agent always reads who wrote a skill: the owner's are not a server's, and a server's are not the owner's.
- The Skills extension forbids mixing a server's skills with the user's own, so how the owner's are offered natively has
  to be settled in the spec.

## Open questions

_All answered by the owner on 2026-12-27; the answer follows each question._

1. Does a skill belong to one server, or can it stand on its own, for work across several servers? **Either:** the owner chooses for each
   skill. One tied to a server appears with it and is hidden when it is off.
2. How is it added: written in the dashboard, uploaded as a file or folder, fetched from a GitHub address, or several of
   these? If fetched, does MCPier look for newer versions? **Uploaded as a file or a folder, or fetched from a GitHub address.** Not written in
   the dashboard. The option offered to the owner included a notice of newer versions.
3. Is a skill taken from the internet scanned and shown before it is offered, although the owner chose it? **Every
   added skill is checked,** the findings are shown before it is saved, and the owner may add it all the same.
4. Which profiles see a skill that belongs to no server? **All, unless the owner limits it** to some.

## Revisions

None.

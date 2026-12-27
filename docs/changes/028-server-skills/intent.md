# Intent: Skills that come with MCP servers

**Status:** Accepted (owner, 2026-12-26)
**Triage:** [TR-071](../../triage.md) · **Raised by:** Owner · **Written:** 2026-12-26 by Claude, from the owner's
request
**From:** none (SPEC.md does not mention skills). Background:
[research, section 3](../../research/2026-12-26-gateways-skills-hosting.md#3-skills-that-come-with-mcp-servers)
**Build order:** none

## Problem

Some MCP servers bring skills: written instructions, sometimes with extra files, that teach a coding agent how to
use the server's tools well. There is now an official MCP extension for this, and Claude Code and VS Code read such
skills from the servers they connect to.

Behind MCPier those skills disappear. A client connected to MCPier sees MCPier's own few tools and never learns
that a server had skills, so moving a server from the client into MCPier makes the agent worse at using it. The
shorter usage text that many servers send when they connect is dropped as well.

## Proposed outcome

- An agent connected to MCPier can find and read the skills of every server its profile includes, in any client,
  and as native skills in clients that support them.
- The owner sees in the dashboard and the CLI which servers bring skills, can read them, and can turn them off.
- A skill never reaches the model without its origin named, and a skill that changed does not reach it unnoticed.
- The usage text a server sends reaches the agent too.

Someone would notice by adding a server that ships skills (Context7, for example) and seeing its skill offered in
Claude Code through MCPier.

## Affected users and systems

- **Users:** the owner; the agents in every connected client.
- **Modules:** 03 client endpoint and meta-tools, 01 servers, 05 approvals and firewall, 07 profiles, 06 call log.
- **Outside systems:** MCP servers that ship skills; Claude Code and VS Code as clients that read them.

## Constraints

- Setups whose servers have no skills see no change, and the tools clients see stay few.
- Skill text is untrusted: it comes from the server, not from the owner.
- A skill's files are passed on unchanged; clients check them against a digest and refuse a mismatch.
- Claude Code accepts at most 100 skills from one server, and MCPier counts as one.
- Needs a newer MCP SDK than the one in use (2.3.1).

## Open questions

1. **New skills:** available at once if the firewall finds nothing, or only after the owner approves each one?
   Proposed: at once when clean; a **changed** skill always waits for the owner.
2. **Skills kept elsewhere:** many servers publish their skills in a Git repository, not through MCP. Should the
   owner be able to attach a skill folder to a server? Proposed: yes, as a later change.
3. **The owner's own skills:** should MCPier also hold skills that belong to no server and offer them to every
   client? Proposed: no for now.
4. **Tool names:** a skill names its server's tools, which carry another name behind MCPier. Does an agent cope when
   told the rule? To be tried with a real skill before the spec is written.

## Revisions

- 2026-12-26 (owner): both ways of offering skills are wanted, and the usage text servers send. Question 4 was
  answered by a trial with Context7's skill: the agent used the right tool names in 4 of 4 runs.
- 2026-12-26 (owner, from the spec's EGM review): built after change 029, whose Changes list it uses. The MCP SDK
  upgrade is a pull request of its own before it.

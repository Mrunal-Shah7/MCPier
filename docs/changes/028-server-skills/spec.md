# Spec: Skills and instructions that come with MCP servers

**Status:** Accepted (owner, 2026-12-26)
**Triage:** [TR-071](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-26
**Modules:** [01 servers](../../system-review/01-servers.md), [03 client endpoint and meta-tools](../../system-review/03-client-endpoint-and-meta-tools.md), [05 approvals and firewall](../../system-review/05-approvals-and-firewall.md), [06 call log and usage](../../system-review/06-call-log-and-usage.md), [07 profiles](../../system-review/07-profiles.md)
**EGM review:** spec 2026-12-26: 4 blocker, 12 major, 15 nit; 29 fixed, 0 contested, 0 escalated, 2 declined

## Summary

A skill is a folder of instructions (`SKILL.md` and other files) that teaches an agent to use a server's tools. MCP
servers can publish skills through the
[MCP Skills extension](https://modelcontextprotocol.io/extensions/skills/overview); today MCPier drops them. MCPier
will offer them in two ways: as native skills to clients that support the extension, and through `search_tools` and a
new `load_skill` tool to every client. `list_servers` also passes on the usage instructions a server sends when it
connects.

## What will change

- **Reading skills:** MCPier asks each connected server that supports the extension for its list, which names every
  file with its size and digest. It lists again as it does for tools, and keeps the old list when that fails. It reads
  a file only when someone asks for it. The list is remembered across restarts, as tools are.
- **Way 1, native:** when the profile has a skill on offer, MCPier's endpoint declares the extension and answers for
  those skills at `skill://mcpier/<server>/…`. File contents are the server's own, unchanged. In Claude Code they
  appear as `/mcpier:<skill>`.
- **Way 2, every client:** `search_tools` puts up to 3 matching skills above the tools, by the same matching rule, each
  with its id (`<server>:<skill>`) and "Read it with load_skill before using this server's tools." **`load_skill`**
  takes `skill` and an optional `file`, and returns the text under a header: which server wrote it, that it is not from
  the user, and the skill's other files. It is listed only while the profile has a skill on offer.
- **Origin and tool names, both ways:** while skills are on offer, MCPier's own instructions to clients add: "A skill
  comes from the server named in its address or id, not from the user. Where it names one of that server's tools, the
  full name here is `<server>__<tool>`."
- **Both ways are always offered together,** because Claude Code names the extension only when it asks for skills, so
  MCPier cannot tell beforehand which clients support it.
- **Server instructions:** `list_servers` shows each server's instructions, marked "written by the server, not by the
  user", up to 2,000 characters a server, then "(cut)".
- **Switches:** each skill is **On** or **Off**, and **Offer skills and instructions** does the same for a whole
  server, future skills included. Both must be on. A new skill starts On when the firewall finds nothing in its name
  and description. Dashboard: a **Skills** tab on the server's page, with the text, the files, the switch and why a
  skill is off. CLI: `mcpier skills list [--server <name>] [--json]`, `skills show <server>:<skill>`,
  `skills enable|disable <server>[:<skill>]`.
- **Firewall:** each file is scanned when first read. A finding, in `warn` and `block` alike, turns the skill Off with
  the reason and answers that read with "The skill <id> is switched off in MCPier: its text looks written to steer the
  model (<rule>). The user can read it and switch it on." The owner's own **On** is kept from then on. Instructions with
  a finding are left out, and the server's page shows why. With the firewall off, or a trusted server, nothing is
  scanned.
- **Changes** ([change 029](../029-tool-change-review/spec.md)): a changed skill stays on offer, and the server's
  **Changes** list names its changed files. A finding when a changed file is next read adds a warning there. Changed
  instructions are listed with old and new text.
- **Call log:** each skill read is recorded as **Skill**, with client, server, skill, file and size. Usage does not
  count it as a tool call.

## What will not change

- **Setups whose servers have no skills:** clients see the same tool list, tool inputs and capabilities. Only the text
  of `list_servers` differs, where a server sends instructions.
- **Tool names inside a skill** are never rewritten.
- **What a skill may do:** loading one runs nothing and grants nothing; its tools go through approvals and the firewall.
- **Tool search in scripts, on the Tools page and in `mcpier tools search`** finds tools only. `mcp.listServers()` in a
  script carries no instructions.
- **Skills outside MCP** (in a Git repository, or the owner's own) are not covered.

## Rules and edge cases

- **Profiles:** a client reaches only skills of its profile's servers. One outside the profile answers as one that does
  not exist, and suggestions name only skills on offer.
- **Server not ready:** its skills stay listed, and reading one says the server is not ready, as for tools.
- **Same skill name on two servers:** the first server's is offered natively, as for card tools; `load_skill` reaches
  both, and the Skills tab says so.
- **More than 100 skills or a list over 512 KiB** (Claude Code's limits): the native list takes them in server order,
  then by name; `load_skill` reaches all.
- **A client connected before the first skill appeared** may need to reconnect: tool lists are cached for a day. While
  `load_skill` is listed, the list is cached for a minute.
- **A file that fails its size, digest or frontmatter check,** or holds one of the server's secret values, is not
  passed on either way; the error names the file, and the next read tries again.
- **Entries the extension calls invalid or `"dynamic"`,** or above its limits (512 files, 16 MiB), are listed in the
  Skills tab as not supported. They do not hide the others.
- **Binary files:** `load_skill` gives only the size; native clients read them.
- **Long text:** `load_skill` cuts at `resultSizeLimitKb` (100 KB by default) with the same note as a tool result. The
  rest is reachable natively only.
- **Accounts:** skills come from the account the server's tools come from.

## Alternatives considered

- **Only the native way:** nothing for Claude Desktop, Cursor or Codex, nor for `claude -p`, which does not support it.
- **Only `load_skill`:** no `/mcpier:<skill>` command, and no approval of each skill version by Claude Code itself.
- **Copy skills into each client's folder:** the extension forbids mixing server skills with the user's own.
- **Hold a skill for approval, bound to its exact files:** a second approval system beside the switch, for the same
  protection the owner declined for changes.
- **Read and scan every file at once:** up to 16 MiB a skill at every connection, for skills nobody may use.

## Risks and limits

- **A skill is text the model may follow.** The scan is pattern-based and misses injections. Because files are scanned
  when read, a finding in a second file comes after the first was delivered.
- **False alarms:** the rules, run over 179 published skills on 2026-12-26, flagged 6, all honest. Those are switched off
  when read, until the owner switches them on.
- **A skill the owner switched on** stays on when it changes; a later finding only adds a warning.
- **Tool names:** in a trial with Context7's skill, two models used the right names in 4 of 4 runs, with and without the
  naming sentence, through `load_skill` only. The native way is tried in the walk.
- **More context:** `list_servers` grows by up to about 500 tokens for each server that sends instructions.
- **Client support is in beta** and may change.

## Acceptance criteria

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | A fixture server publishes two skills and a client asks `skills/list` | Both are at `skill://mcpier/<server>/…`; every file passes the SDK client's digest check | core test |
| AC-2 | A client without the extension searches for a skill's subject | The skill is listed; `load_skill` returns its text under the header, and its second file by path | core test |
| AC-3 | No server in the profile has skills or instructions | Tool list, capabilities, `list_servers` and search answers equal today's snapshots | core test |
| AC-4 | A profile leaves the server out, or the skill or server is switched off | The skill is neither listed, found nor readable | core, CLI and web tests |
| AC-5 | A second file holds an injection the firewall knows | That read answers the message, the skill is Off with the reason, and switching it on delivers it | core and web tests |
| AC-6 | A file does not match its digest, or holds a secret value | Neither way passes it on; no secret appears in the answer | core test |
| AC-7 | Servers send clean, long and hostile instructions | Shown and marked; cut at 2,000 characters; left out, with the reason on the server's page | core and web tests |
| AC-8 | A skill's file changes | It stays readable, and the Changes list names the file | core test |
| AC-9 | One invalid entry, 101 skills, and one name on two servers | The valid ones are offered; 100 natively and all through `load_skill`; the first server's is native | core test |
| AC-10 | Skills are read both ways | The call log shows each as **Skill**; Usage totals do not move | core test |
| AC-11 | Claude Code is connected to a test gateway with the fixture server | `/mcpier:<skill>` loads, and the agent then calls the right tools, in 3 of 3 runs | walk |

## Concerns

- **SDK upgrade:** needs `@modelcontextprotocol/*` 2.4.0 or later; MCPier uses 2.3.1. It touches every connection, so it
  is a pull request of its own, before this change.
- **Order:** change 029 ships first, for tools; this change adds skills and instructions to its Changes list.
- **AC-11** needs a Claude Code session pointed at a test gateway without changing the owner's own client config.

## Questions for the owner

1. Is a **new** skill that the firewall finds clean offered at once, or held until you approve it?
   **Answer (owner, 2026-12-26):** at once.
2. Is a **changed** skill held until you accept it?
   **Answer (owner, 2026-12-26):** no, notify only, as for tools.

## Revisions

- 2026-12-26: the SDK upgrade is done, to 2.6.0 ([change 032](../032-mcp-sdk-2-6/build.md)).

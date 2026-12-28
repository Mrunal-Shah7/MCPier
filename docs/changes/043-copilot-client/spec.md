# Spec: Copilot as a client, and Grok Build's name

**Status:** Accepted (owner, 2026-12-28)
**Triage:** [TR-087, TR-088](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-28
**Modules:** [08 clients and registry](../../system-review/08-clients-and-registry.md)
**EGM review:** skipped (Claude, 2026-12-28): the owner asked for it to be finished in this run; a fresh reviewer reads the finished change instead

## Summary

Apply, Import and manual setup know **GitHub Copilot (VS Code and CLI)**. Cursor is shown as **Grok Build (formerly Cursor)**. The owner left both choices to Claude (2026-12-28).

## What will change

- **GitHub Copilot,** `copilot` in commands: `%USERPROFILE%\.copilot\mcp-config.json`, on Linux `~/.copilot/mcp-config.json`. MCPier's entry:
  `mcpServers.mcpier`: `{ "type": "http", "url": "…", "tools": ["*"] }`
  ([VS Code](https://code.visualstudio.com/docs/agents/reference/mcp-configuration), [GitHub](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers), read 2026-12-28).
- **Import** from it reads `local` (GitHub's word) and `stdio` alike.
- **VS Code** stays as it is, and its instructions add: "VS Code stops reading this file in February 2027. Set up GitHub Copilot too."
- **Grok Build (formerly Cursor)** in the dashboard, the CLI's texts and the README; the website follows with the release. The command stays `cursor`.

## What will not change

- **The files:** Grok Build still documents `~/.cursor/mcp.json`.
- **VS Code's entry** is not removed or moved.
- **Project files** and `COPILOT_HOME` are not read, as for the other clients.

## Rules and edge cases

- Found means that `.copilot` exists; it is never created.
- VS Code can pass entries of its old file on to Copilot. With both set up, Copilot may show MCPier twice; the instructions say that one is enough then.
- What Copilot switched off with `copilot mcp disable` is written in another file of its own, so Import brings such a server switched on.
- Placeholders (`${NAME}`) are left out with the reason, as today.

## Alternatives considered

- **Writing Copilot's file instead of VS Code's under the name `vscode`:** takes the entry away from those who still use the old agent.
- **`mcpier apply grok-build`:** a second word for one client; can come when the old name fades.

## Risks and limits

- **These products still change.** The documentation does not say from which version VS Code uses the new file.

## Acceptance criteria

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | Apply, then Undo, on Copilot's file | The entry as above, then the old bytes | core test |
| AC-2 | Import from it: `local`, `stdio`, `http`, `sse`, a placeholder, MCPier's own entry | The first three come; the others as for other clients | core test |
| AC-3 | `clients`, `connect`, `doctor`, the Clients page | Copilot is listed, Cursor under its new name | CLI and web tests, walk |
| AC-4 | A test tries the real file | Refused | safety test |
| AC-5 | The Copilot CLI with a temporary folder holding MCPier's entry | It lists MCPier; the build note records it | walk |

## Concerns

None.

## Questions for the owner

None open.

## Revisions

None.

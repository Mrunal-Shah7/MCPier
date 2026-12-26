# Spec: Apply and Import for more clients

**Status:** Accepted (owner, 2026-12-26)
**Triage:** [TR-074](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-26
**Modules:** [08 clients and registry](../../system-review/08-clients-and-registry.md)
**EGM review:** spec 2026-12-26: 2 blocker, 14 major, 7 nit; 19 fixed, 1 contested, 1 escalated, 2 declined

## Summary

MCPier writes its own entry into a client's config file (Apply) and brings that client's servers over (Import). It
knows Claude Desktop, Cursor, VS Code, Codex and Claude Code. This change adds Devin (formerly Windsurf), Cline and
OpenCode, on the Clients page, in manual setup and in every client command.

## What will change

| Client | Name | File | MCPier's entry | Source, read 2026-12-26 |
|---|---|---|---|---|
| Devin (formerly Windsurf) | `devin` | `%APPDATA%\devin\mcp_config.json` | `mcpServers.mcpier`: `{ "url": "…", "transport": "http" }` | [Devin docs](https://docs.devin.ai/cli/extensibility/mcp/configuration) |
| Cline (VS Code and CLI) | `cline` | `%USERPROFILE%\.cline\data\settings\cline_mcp_settings.json` | `mcpServers.mcpier`: `{ "type": "streamableHttp", "url": "…" }` | [Cline docs](https://docs.cline.bot/mcp/configuring-mcp-servers) and its `disk.ts` |
| OpenCode 1 | `opencode` | `%USERPROFILE%\.config\opencode\opencode.jsonc` if it exists, else `opencode.json` | `mcp.mcpier`: `{ "type": "remote", "url": "…" }` | [OpenCode docs](https://opencode.ai/docs/mcp-servers); npm `latest` is 1.19.6 |

- **The address** is the one Cursor gets: `http://127.0.0.1:47800/mcp`, or a profile's. MCPier must be running.
- **OpenCode 2** keeps servers under `mcp.servers`. MCPier does not write such a file and says "OpenCode 2's layout is
  not supported yet."
- **Import** reads each client's own fields: OpenCode's `command` list, `environment` and `enabled`; Cline's `disabled`;
  Devin's `transport`. A server switched off in the client arrives switched off. Fields MCPier does not use, such as
  Cline's `autoApprove`, are not imported, and the preview lists them.
- **Placeholders:** a server with OpenCode's `{env:NAME}` or `{file:path}` anywhere in it is left out with the field
  named, and stays in the client, as `${…}` is today.

## What will not change

- **The five existing clients,** their entries and how files are written: preview, backup, read-back, undo.
- **Project-level files** and Windsurf's old file (`.codeium\windsurf\mcp_config.json`) are neither read nor written.

## Rules and edge cases

- **Found** means the file's own folder exists. It is never created.
- **Both OpenCode files exist:** only `opencode.jsonc` is read and written, and the card names the other. If the file in
  use is no longer the one a change was made to, Undo and Restore say so and write nothing.
- **Comments and trailing commas** are kept in OpenCode's file. Devin's and Cline's are plain JSON: with comments they
  are unreadable and never written, as Cursor's.
- **Legacy SSE servers** are left out with the reason: Devin's `"transport": "sse"`, Cline's `"type": "sse"` or a URL
  without `type`. OpenCode's file does not say, so its remote servers are imported and show any connection error.
- **MCPier's own entry** is recognised in each client's form and never offered for import.

## Alternatives considered

- **Every client similar projects support (40+):** each needs its format checked and kept working. Others on request.
- **The stdio bridge for all three:** would start MCPier when needed, at the cost of one more process for each client.
  All three can use the address.
- **Both OpenCode layouts:** a nested section in the editor every client shares, for a version that is not npm's
  `latest`. Its own change when it is.

## Risks and limits

- **These clients change their files:** Windsurf became Devin, and OpenCode 2 changes its layout.
- **A file moved by the client's own settings or variables** is not found, as for today's clients. Manual setup works.
- **Someone still on Windsurf** sees Devin as not found.

## Acceptance criteria

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | Apply, then Undo, on each client's file | The entry appears as in the table, then is gone with the rest unchanged; a file Apply created is removed | core test |
| AC-2 | OpenCode's file has comments; both files exist; the file is version 2's | Comments stay; `.jsonc` is used and the other named; refused and unchanged | core test |
| AC-3 | Undo after `opencode.jsonc` appeared beside the changed `opencode.json` | It says so and writes nothing | core test |
| AC-4 | Import from each client, with variables, a switched-off server, an SSE server, a placeholder and MCPier's own entry | Servers arrive with their state and credentials become secrets; the last three are left out, the first two of them with a reason | core test |
| AC-5 | A client's folder is missing, or its file does not parse | Not found, or unreadable; nothing is written or created | core test |
| AC-6 | A test tries one of the three real files | The guard that keeps tests off real client files refuses | safety test |
| AC-7 | `clients`, `connect`, `apply`, `import-client`, `doctor` and the Clients page | All eight are listed; at 1024 and 768 px nothing is cut off or needs sideways scrolling | CLI and web tests, walk |
| AC-8 | OpenCode 1 and the Cline CLI run once each with a temporary user folder holding MCPier's entry | Each connects and lists MCPier's tools; `build.md` records it | walk |

## Concerns

- **CLAUDE.md's safety rule** names the five clients. It becomes "any client MCPier supports".

## Questions for the owner

1. The research also named **Goose**. Its config is YAML, which MCPier cannot yet edit safely. Leave it for later?
   **Answer (owner, 2026-12-26):** yes, leave it for now.
2. Devin needs an account, so I cannot check it against the real program. May it ship on its documentation alone?
   **Answer (owner, 2026-12-26):** yes; `build.md` says it was not checked.

## Revisions

None.

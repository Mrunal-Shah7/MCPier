# Spec: See and edit what MCPier's own tools tell the model

**Status:** Draft
**Triage:** [TR-078](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-26
**Modules:** [03 client endpoint and meta-tools](../../system-review/03-client-endpoint-and-meta-tools.md), [04 code mode](../../system-review/04-code-mode.md), [09 backup and restore](../../system-review/09-backup-and-restore.md), [10 platform](../../system-review/10-platform.md)
**EGM review:** not run

## Summary

MCPier's own tools, the **meta-tools** (`list_servers`, `search_tools`, `call_tool`, `execute`), are what a client sees
instead of every server's tools. Settings will show the ones clients get now, exactly as they get them, and let the owner
replace each one's description, and the instructions MCPier sends on connection, or go back to MCPier's own text.

## What will change

- **Settings → Tools** gets a panel, **What clients see**, under Code mode. For each meta-tool that the saved Code mode
  setting shows: its name, title and description, and its inputs, opened on demand. Above them, the **instructions**
  MCPier sends when a client connects.
- **Edit** on a tool, or on the instructions, opens the text in a box, with **Save**, **Cancel** and the number of
  characters left. An edited text carries the badge **Edited** and **Restore default**, which asks first and shows MCPier's
  own text.
- **One text for each tool, and one for the instructions.** MCPier's own texts differ with Code mode, and `call_tool`'s with
  servers that have several accounts. An edited text is used as it is in every case; the box says so.
- **When MCPier's own text changes** in a new version, the owner's text stays and the panel says "MCPier's own text has
  changed since you edited this", with the new one to compare.
- **When it applies:** to every client's next connection, and at once to requests that read the tool list again. The panel
  says "Clients that cached the tool list may need to reconnect to see the change", as Code mode does.
- **Config and CLI:** `settings.metaDescriptions` holds only the edited texts, by tool name, and `instructions` for the
  instructions. `mcpier settings set metaDescriptions.search_tools "<text>"` sets one, and `null` restores the default.

## What will not change

- **Names, titles, inputs, outputs and behaviour** of the meta-tools. Descriptions of single inputs stay MCPier's own, so
  the model always reads how to fill them in.
- **Which meta-tools clients get** is still decided by Code mode alone.
- **Servers' own tools** keep the descriptions their servers send.
- **With nothing edited,** clients get exactly what they get today.

## Rules and edge cases

- **Length:** each text is 1 to 2,000 characters after removing blank space around the text. An empty box cannot be saved; the message
  points to **Restore default**.
- **A tool that Code mode hides** keeps its edited text, which counts again when it is shown.
- **An unknown tool name** in `metaDescriptions` is kept and ignored, like other unknown settings, with a warning.
- **Card tools:** clients that show cards also get servers' card tools. The panel says how many, and links to Tools.
- **Profiles:** all share the same texts.
- **Backup and restore:** the texts are settings and travel with them. The restore preview names each description it would
  change, because the model follows this text.
- **Two browsers editing:** the last save wins, as for every setting.
- **`load_skill`** ([change 028](../028-server-skills/spec.md)) joins the panel when it exists.

## Alternatives considered

- **Add the owner's words after MCPier's own:** MCPier's rules could never be lost, but nothing could be shortened or
  reworded, which is what was asked.
- **A text for each profile or client:** four tools times every profile to keep up to date, for a need nobody has named.
- **Editing whole tool definitions:** a wrong input schema breaks every call.

## Risks and limits

- **A poor text makes agents worse,** for example one that no longer says to search before calling. The default is one
  press away, and inputs keep their own descriptions.
- **An edited text goes stale** when MCPier gains features. The note about a changed default limits that.
- **Clients that cache** the list for up to a day show the old text until they reconnect.

## Acceptance criteria

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | Nothing is edited | `tools/list` and the instructions equal today's snapshots, in each Code mode setting | core test |
| AC-2 | The panel is opened in each Code mode setting | It shows the same tools, descriptions and inputs as `tools/list` answers then | core and web tests |
| AC-3 | A description, then the instructions, are edited and saved | New connections, old and new protocol, get both; an open older session's next listing gets the description; the badges show | core and web tests |
| AC-4 | It is restored | Clients get MCPier's own text, and `config.json` no longer holds it | core and web tests |
| AC-5 | An empty text or one of 2,001 characters is sent | Refused in the dashboard, the CLI and `config.json`, naming the limit | core, CLI and web tests |
| AC-6 | `call_tool` is edited and a server has several accounts | The edited text is sent, and the `account` input is still offered and described | core test |
| AC-7 | MCPier's own text differs from the one the owner edited | The panel says so and shows the new one | core and web tests |
| AC-8 | A backup with edited texts is restored | The preview names each; they apply only when settings are restored | core test, walk |
| AC-9 | An edited description is read by a client | Claude Code, or the Tester's client in its place, shows the new text after a reconnect | walk |

## Concerns

- SPEC.md 5 fixes these texts; it is the owner's to change.

## Questions for the owner

1. The instructions MCPier sends when a client connects say much the same as the descriptions. Shown only, or editable
   in the same way?
   **Answer (owner, 2026-12-26):** editable too.
2. One set of texts for all clients, or one for each profile?
   **Answer (owner, 2026-12-26):** one set.

## Revisions

None.

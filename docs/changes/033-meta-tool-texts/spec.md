# Spec: See and edit what MCPier's own tools tell the model

**Status:** Accepted (owner, 2026-12-26)
**Triage:** [TR-078](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-26
**Modules:** [03 client endpoint and meta-tools](../../system-review/03-client-endpoint-and-meta-tools.md), [04 code mode](../../system-review/04-code-mode.md), [09 backup and restore](../../system-review/09-backup-and-restore.md), [10 platform](../../system-review/10-platform.md)
**EGM review:** spec 2026-12-26: 1 blocker, 19 major, 15 nit; 31 fixed, 1 contested, 1 escalated, 2 declined

## Summary

A client connected to MCPier sees a few **meta-tools** instead of every server's tools. How well an agent uses the servers
depends on what these say, and today that is fixed in the code and shown nowhere. Settings will show the meta-tools with
the text clients get, and let the owner replace each description, and the instructions MCPier sends when a client
connects, or go back to **MCPier's own text**: what MCPier would send now, with the current Code mode and accounts.

[Code mode](../../system-review/04-code-mode.md) decides which meta-tools clients get: **Classic** shows `list_servers`,
`search_tools` and `call_tool`; **Code** shows `execute` in place of `call_tool`; **Both**, the default, shows all four.

## What will change

- **Settings → Tools & search** gets a panel, **Texts for the model**, under Code mode. It shows what the gateway sends:
  the instructions, then each meta-tool of the saved Code mode with its name, title and description, and its inputs,
  opened on demand.
- **Edit** opens a text in a box with **Save**, **Cancel** and the number of characters left. **Save** works once the text
  differs, applies at once and changes only that text; the page's own save bar has no part in it.
- **An edited text** has the badge **Edited**, MCPier's own text beside it, opened on demand, and **Restore default**, which
  asks "Go back to MCPier's own text? Yours is deleted."
- **One text for every Code mode.** MCPier's own texts change with Code mode, and `call_tool`'s while a server has several
  accounts. An edited one does not. While any is edited, the panel says "An edited text stays the same in every Code mode.
  Name only tools that clients see."
- **One sentence stays MCPier's.** While skills are on offer ([change 028](../028-server-skills/spec.md)), MCPier says in
  its instructions that a skill comes from a server and not from the user. That comes before the owner's text, and the
  panel shows it as fixed.
- **When it applies:** a description the next time a client asks for the tool list, the instructions at its next
  connection. A client may keep the list for up to a day, or until it reconnects. The panel says "They may need to
  reconnect to see a change", as Code mode does.
- **Config and CLI:** `settings.metaDescriptions` holds the edited texts by meta-tool name, and the instructions under
  `instructions`:

  ```json
  "metaDescriptions": { "search_tools": "Finds tools …", "instructions": "MCPier connects you …" }
  ```

  `mcpier settings set metaDescriptions.search_tools "<text>"` sets one and `… null` restores the default. The command
  accepts names with an underscore for this, and says that clients may need to reconnect.

## What will not change

- **Names, titles, inputs, outputs and behaviour** of the meta-tools. Inputs keep MCPier's own descriptions.
- **Which meta-tools clients get.**
- **Servers' own tools** keep the descriptions their servers send.
- **With nothing edited,** clients get exactly what they get today.

## Rules and edge cases

- **Length:** 1 to 2,000 characters, after blank space at both ends is removed; that is also what is stored. MCPier's own
  longest text, `execute`'s, has 911. Every client carries these texts in each conversation, so they stay short. Messages:
  "Write a text, or use Restore default." and "At most 2,000 characters."
- **A bad text in `config.json`** is an invalid setting like any other: a running gateway keeps the last good config and
  says so, and a starting one refuses and names the setting.
- **A meta-tool that Code mode hides** keeps its edited text, which is sent again once it is shown.
- **An unknown name** in `metaDescriptions` is kept and ignored, like other unknown settings.
- **Two pages open:** saving one text never changes another; for the same text, the last save wins.
- **Profiles and clients:** all get the same texts.
- **Cards:** the panel ends with "Clients that show cards also get servers' card tools", with a link to the Tools page.
- **Backup and restore:** the texts are settings. Restoring the settings of a backup with edited texts replaces all of them
  here; one without leaves them. The preview, in the dashboard and the CLI, names each text that would change and shows
  the new one, or "back to MCPier's own".
- **`load_skill`** is added to the panel by change 028.

## Alternatives considered

- **Add the owner's words after MCPier's own:** MCPier's rules could never be lost, but its wording could not be changed,
  which is what the intent asks for.
- **A text for each Code mode:** an edit would always fit, but there would be three sets to keep up to date.
- **A text for each profile or client:** up to five texts for every profile, for a need nobody has named.
- **Say when a new version changes MCPier's own text:** needs a record of every version of every text, for a hint. Both
  texts are shown side by side instead.
- **Editing whole tool definitions:** a wrong input schema can make every call fail.

## Risks and limits

- **A poor text can make agents use the servers less well,** for example one that no longer says to search before calling.
  **Restore default** brings MCPier's own back. Try an edited text with your client.
- **An edited text can name a tool that the Code mode hides,** and the model then calls a tool that is not there. The
  line in the panel is the only guard.
- **An edited text goes stale** when MCPier gains features. MCPier does not say when its own text changes.
- **A restored text steers every agent.** The preview shows it. Approvals and the firewall do not depend on it.
- **Some clients may cut long texts;** MCPier's own sentence comes first for that reason.

## Acceptance criteria

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | Nothing is edited | `tools/list` and the instructions equal the snapshots from before this change, in each Code mode, with and without a server that has several accounts | core test |
| AC-2 | The panel is opened in each Code mode | It shows the instructions, and the names, titles, descriptions and inputs of the meta-tools as `tools/list` answers them then | core and web tests |
| AC-3 | A description and the instructions are edited | New connections, on 2026-07-28 and 2025-11-25, get both; an open 2025-11-25 session gets the description in its next list; the badges show | core and web tests |
| AC-4 | **Restore default** is confirmed for a description and for the instructions | Clients get MCPier's own text, and `config.json` no longer holds either | core and web tests |
| AC-5 | A text that is empty, only spaces or 2,001 characters is saved; one of 1 and one of 2,000 | The first three are refused in the dashboard and the CLI, naming the reason; the others are saved | core, CLI and web tests |
| AC-6 | `call_tool` is edited and a server has several accounts | The edited text is sent, and the `account` input is still offered and described | core test |
| AC-7 | An edited meta-tool is hidden by a change of Code mode, then shown again | Its text is not sent, then sent again | core test |
| AC-8 | A backup with edited texts, and one without, are restored with settings | The preview shows each text that changes, then exactly those have changed; without settings, or with the second backup, none has | core, CLI and web tests |
| AC-9 | A description and the instructions are edited and Claude Code reconnects to a test gateway | It shows both new texts | walk |
| AC-10 | Two texts are saved from two pages opened before either save | Both are kept | core and web tests |
| AC-11 | A text is set, shown and restored with `mcpier settings` | Clients get it, then MCPier's own; the other texts stay | CLI test |

## Concerns

- **SPEC.md 5 fixes these texts.** Accepting this spec lets the owner's take their place; SPEC.md is not edited.
- **AC-9** needs a Claude Code session pointed at a test gateway without changing the owner's own client config.

## Questions for the owner

1. The instructions MCPier sends when a client connects say much the same as the descriptions. Shown only, or editable
   in the same way?
   **Answer (owner, 2026-12-26):** editable too.
2. One set of texts for all clients, or one for each profile?
   **Answer (owner, 2026-12-26):** one set.
3. May one sentence in the instructions stay fixed: that a skill comes from a server, not from the user?
   **Answer (owner, 2026-12-26):** yes.

## Revisions

None.

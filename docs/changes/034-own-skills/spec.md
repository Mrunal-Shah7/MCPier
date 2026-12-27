# Spec: Add your own skills

**Status:** Accepted (Claude for the owner, 2026-12-28)
**Triage:** [TR-079](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-28
**Modules:** [03 client endpoint and meta-tools](../../system-review/03-client-endpoint-and-meta-tools.md), [05 approvals and firewall](../../system-review/05-approvals-and-firewall.md), [07 profiles](../../system-review/07-profiles.md), [09 backup and restore](../../system-review/09-backup-and-restore.md), [10 platform](../../system-review/10-platform.md)
**EGM review:** skipped (Claude for the owner, 2026-12-28): the owner is away; the owner answered the intent's questions, and the branch gets the reviewer

_The owner on 2026-12-28, before going to sleep: "you may go ahead with your suggested answers while i'm asleep". What Claude decided on that word stands under "Decided for the owner"._

## Summary

A skill is a folder with a `SKILL.md` that teaches an agent how to do something. Since change 028 MCPier passes on the skills that servers publish. Now the owner can add
their own: from a file, a folder, or a GitHub address. Agents find and read them like a server's, and always learn that the user added them.

## What will change

- **Adding** in two steps, in the dashboard and the CLI. MCPier first shows what it is: name, description, files, the text of `SKILL.md`, and what the firewall finds in any file. Only then
  it is saved. With a finding it is saved only after a separate confirmation.
- **From a file or a folder:** a single Markdown file counts as `SKILL.md`. A folder is taken with its files.
- **From GitHub:** the address of a repository, a folder in it, or a `SKILL.md`. When there are several skills below the address, MCPier lists them to choose from. Public repositories only.
- **Belongs to a server, or to none:** a skill of a server is there when the server is enabled and in the client's profile. A skill of no server is there for every profile, or for those the owner names.
- **Its id is `@own:<name>`.** No server can be called `@own`, so it is never mistaken for a server's.
- **How agents get it:** as in change 028, natively at `skill://mcpier/@own/<name>/…` and through `search_tools` and `load_skill`. The header says "Added to MCPier by the user", and, when it came from
  GitHub, from where. The Skills extension keeps a server's skills apart from the user's own: to a client these are skills of the server "mcpier", so it treats them with the care it gives a server's.
- **`list_servers` names them too,** the first 20 with their descriptions: an agent that finds no server for its task may otherwise never search.
- **Afterwards:** switch it on or off, change its server or profiles, replace it by adding one of the same name, remove it.
- **Newer versions:** for a skill from GitHub MCPier looks once a day, while the update check is on, and on request, whether its folder has a newer commit. It says so on the Skills page. The new
  version is shown with the files that changed, checked, and taken only when the owner confirms.
- **Dashboard:** a page **Skills** with the owner's and, below, the servers' (each leads to its server's tab). A server's tab also names the owner's for it.
- **CLI:** `mcpier skills add <file, folder or address> [--server <name>] [--profile <name>…] [--accept-findings] [--yes]`, `skills update <name>`, `skills check`, `skills set <name>`, `skills remove <name>`;
  `skills list`, `show`, `enable` and `disable` take `@own:<name>` too.
- **Backup:** the owner's skills go along, with their files. When only some servers are backed up, theirs go, and the others when asked for. A restore adds those that are not here and keeps the ones that are, unless told to replace them.

## What will not change

- **Setups without skills of their own:** what clients get stays as it is, apart from one word in `load_skill`'s own description.
- **The servers' skills,** their switches and their Changes list.
- **No writing in the dashboard** (owner, 2026-12-27). A skill is changed by adding it again.

## Rules and edge cases

- **`SKILL.md` needs its frontmatter** (`name`, `description`); without it, MCPier says what is missing. The name is letters, digits and hyphens, up to 64.
- **Limits:** 512 files and 5 MB for one skill. A link or a submodule in a folder stops the adding, with its path.
- **`.git`, `node_modules`, `.DS_Store` and `Thumbs.db`** in a folder are left out.
- **The firewall** checks at adding whatever its mode. Later, when its rules or the text find something the owner has not accepted, the skill is off with the reason until they switch it on. With the
  firewall off nothing is held back.
- **The same name as a server's skill:** natively the owner's comes first; `load_skill` reaches both.
- **Its server is removed:** the skill stays, hidden, and the page says so. **A profile is deleted:** it goes from the skill's list; a list left empty means no profile, not every one.
- **GitHub does not answer, or the address is private, gone or misspelled:** a plain message, nothing is saved. The allowance without an account is 60 requests an hour; when it is used up, the message says when it
  goes on.
- **A preview is good for ten minutes.**

## Decided for the owner

| Decision | Other way | Why this one |
|---|---|---|
| Ids begin with `@own:` | `my:`, or no prefix | Cannot be mixed up with a server's name |
| 5 MB for one skill | The extension's 16 MiB | The largest of 179 published skills looked at for change 028 is far smaller; it keeps the backup file usable |
| Public GitHub repositories only | A token for private ones | A token is one more secret to guard; a private skill can be added as a folder |
| Newer versions never come by themselves | Automatic | Its text steers the model, so the owner sees it first |
| A Skills page in the sidebar | Only on the servers' pages | A skill of no server has no page |
| A skill stays when its server is removed | Removed with it | The owner wrote or chose it |

## Risks and limits

- **A skill is text the model follows.** The check is pattern-based and misses things; the owner sees the text first.
- **A repository can change hands.** The version taken is fixed to its commit; a newer one is shown before it is taken.

## Acceptance criteria

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | A file, a folder and a GitHub folder are added | The preview shows name, files and text; after confirming, `search_tools`, `load_skill` and `skills/list` have it, with every digest right | core, CLI and web tests |
| AC-2 | An agent reads it | The header says that the user added it, and its source | core test |
| AC-3 | A file in it holds an injection the firewall knows | The preview names file and rule; it is not saved without the extra confirmation, and saved with it | core and web tests |
| AC-4 | It belongs to a server that is disabled, removed or outside the profile; or it is limited to a profile | It is neither listed, found nor readable there | core test |
| AC-5 | No `SKILL.md`, no name, a link, a path outside the folder, too large | A reason in plain words; nothing is saved | core and CLI tests |
| AC-6 | GitHub: a repository with several skills, an unknown address, the allowance used up, a redirect to another site | A choice; three plain messages; no other site is asked | core test |
| AC-7 | A newer commit is there | The page says so; the update shows the changed files and takes them only when confirmed; one with a finding needs the extra confirmation | core and web tests |
| AC-8 | Switched off, set to other profiles, removed; the gateway restarts | It holds each time | core and CLI tests |
| AC-9 | A backup is made and restored elsewhere | The skills are there and work; one that is here is kept unless replaced | core test |
| AC-10 | Claude Code is connected to a test gateway | It lists and loads the skill | walk |

## Concerns

- **The extension's rule against mixing** is settled as above: MCPier serves them as its own server's skills, and never writes into a client's skill folder.

## Questions for the owner

None open; see "Decided for the owner".

## Revisions

- **2026-12-28 (Claude, from the walk):** `list_servers` names the owner's skills. In one of two runs Claude Code looked there only, and gave up.

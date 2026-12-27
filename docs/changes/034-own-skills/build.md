# Build note: Add your own skills (TR-079)

Branch `feature/own-skills`, from `development` at `56be31f`. Built 2026-12-28.

## Problem

MCPier passed on only the skills that servers publish. See [spec.md](spec.md).

## Change

- **Core:** the owner's skills are kept in the data directory, checked, offered beside the servers', looked up on GitHub, and part of backups (`packages/core/src/skills/own*.ts`, `github.ts`; `gateway/own-skill-routes.ts`).
- **CLI:** `skills add`, `update`, `check`, `set`, `remove`; `restore --replace-skill`.
- **Dashboard:** the page Skills, the dialog for adding, the owner's on a server's Skills tab, the choice at a restore.
- **Docs:** README, system reviews 03, 05, 07, 09, 10, the system map, CLAUDE.md's safety rules, smoke row S-17.

## How it was checked

- **Tests:** `own-skills.test.ts` (core), `own-skills-commands.test.ts`, `skills-page.test.tsx`, `backup.test.tsx`.
- **Claude Code 2.1.358** (AC-10), only connected to a test gateway on port 47835, asked for release notes "the way this team does it". It found, loaded and followed `@own:release-notes` and
  the second file that skill points to, in 3 of 3 runs.
- **Hands-on:** added from a folder in the CLI, listed, removed; its file was gone. In the dashboard: the page, its text and files, a file with an injection (the warning, Save
  held until confirmed), at 1280 and 390 px; nothing wider than the window, no error in the console.
- **Commands:** type check, lint, format and docs check clean; the full suite runs on `development` with everything on it ([handover](../../handover.md)).

## Found while building

- In one of the first two runs Claude Code called only `list_servers`, saw a fixture server and gave up. `list_servers` now names the owner's skills.

## Not checked

- **The real GitHub:** tests use a stand-in for it.
- **Backup by hand:** the walk's gateway is kept from the real Credential Manager, which a backup needs. Tests cover it.
- **The folder picker in a real browser** by hand; the test gives it files as a browser does.

## Way back

Revert the merge. An older MCPier ignores `skills` in `config.json` and the folder `skills` in the data directory.

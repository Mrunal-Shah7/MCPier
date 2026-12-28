# 09. Backup and restore

_2026-12-10. Made from the code and README.md; SPEC.md does not describe it. Marks: see [README.md](README.md)._

## Planned changes

| Change | Kind | What will change | Triage | State |
|---|---|---|---|---|
| [042](../changes/042-backup-without-secrets/spec.md) | full | A backup without the secrets' values, and so without a passphrase | TR-095 | built (`feature/export-and-backup-choices`) |
| [031](../changes/031-linux/spec.md) | full | MCPier on Linux | TR-075 | merged (PR 44) |
| [034](../changes/034-own-skills/spec.md) | full | The owner's skills travel with their files | TR-079 | merged (PR 44) |
| [028](../changes/028-server-skills/spec.md) | full | A server's skill switches travel with it; `load_skill`'s text like the others | TR-071 | merged (PR 44) |
| [025](../changes/025-debug-run-fixes/build.md) | light | The debug run's bugs | TR-059 to TR-066 | built (`fix/debug-run-59`) |
| [033](../changes/033-meta-tool-texts/spec.md) | full | The preview names the texts for the model that restoring the settings changes | TR-078, TR-080 | merged (PR 44) |

## What it is for

Moving servers, the profiles that list them, optionally the settings, and the secrets those servers use, to
another computer in one file.

## Who uses it, and where

- **People:** the user.
- **Screens:** Settings → Backup & restore (`apps/web/src/components/backup.tsx`) [code]
- **CLI:** `mcpier backup [file] [--server] [--settings]`, `mcpier restore <file> [--dry-run] [--on-conflict
  skip|replace|keep-both] [--keep-both <name>] [--overwrite-secret <name>] [--settings] [--yes]`
  (`apps/cli/src/commands/backup.ts`) [code]
- **Backend:** `packages/core/src/backup/service.ts`, `backup/crypto.ts`, `gateway/backup-routes.ts`; schema
  `packages/shared/src/backup.ts` [code]

## How it works

- **The file:** JSON, format `mcpier-backup`, version 1; secret names readable, values encrypted with a key scrypt
  derives from the user's passphrase (N=2^15, r=8, p=1) and AES-256-GCM, the tag also covering the format name;
  passphrase at least 8 characters (`packages/shared/src/backup.ts`, `packages/core/src/backup/crypto.ts`) [code].
- **Without secrets** (`secrets: false`, `--no-secrets`): the values are not even read, and the file names them only. Credentials typed into an entry
  stay in the file; the dashboard and the CLI name their places (`typedInCredentials`) [tested: `backup.test.ts`, `backup-commands.test.ts`].
- **OAuth sign-ins never travel:** each OAuth server signs in again after a restore [code].
- **Restore** previews first: servers that clash (skip, replace, or keep both under a new name; `add` for new
  names), secrets that exist (keep or overwrite), paths that move from the old user folder to this one, and
  commands not found here. Then it stores the secrets first and saves the config once [code].
- Restored settings replace the owner's texts for the model as a whole; the preview, in the dashboard and the CLI, names
  each that changes, with its new text and hidden characters written out. A backup without texts changes none, and one with
  a bad text is refused with the setting's name (change 033) [tested: `backup.test.ts`, `backup-commands.test.ts`,
  `backup.test.tsx`].
- `offerSkills` and `skillSwitches` are part of the server's entry and travel with it; what the firewall found does not, and is found
  again when the skill is listed or read (change 028) [code].
- The owner's skills are in a backup of everything, files included. With chosen servers go theirs; those of no server only with
  `skills: true` (a box in the dashboard, ticked; `--skills` in the CLI, which says what it left out). A restore adds the ones not here and keeps those that are, unless told to replace;
  one with a finding comes switched off (change 034) [tested: `own-skills.test.ts`, `backup.test.tsx`].
- Profiles with the same name are merged; the port stays this computer's [code; README.md].
- **API:** `POST /api/backup/export`, `POST /api/backup/preview`, `POST /api/backup/restore` [code].

## Rules it enforces

- A restore whose config save fails puts every secret it stored back as it was (or deletes it if it was new), so
  a failed restore changes nothing [tested: `backup.test.ts`, TR-014].

- scrypt memory is capped, so a crafted file cannot make the gateway allocate more or work for minutes [code].
- No value is logged or returned in an error (`backup/crypto.ts`) [code].
- A wrong passphrase is its own error (`BackupPassphraseError`) [code].

## Since change 025

- A profile's account limits travel in the backup, under a renamed server's new name [tested: `backup.test.ts`].
- A file without a profiles list opens [code].

## Since change 031 (Linux)

- A Windows backup restored on Linux: paths under the old user folder get this one's and forward slashes. What is still a
  Windows path (command, arguments, working folder, extra PATH folders) is named in the preview and does not stop the
  restore [tested: `backup.test.ts`, `backup.test.tsx`].

## Problems found

| # | Problem | Status |
|---|---|---|
| 1 | Restore stores secrets before the config save, which can still fail [code] (TR-014) | fixed, change 002 |
| 2 | Restored settings can turn approvals and the firewall off without the preview saying so; restored profile names are not checked; short GCM tags are accepted [code] (TR-015) | fixed, change 005 |

## Questions

None yet.

## How to test it

Checklist: [00-smoke.md](checklists/00-smoke.md) row S-15. Tests: `packages/core/test/backup.test.ts`,
`apps/cli/test/backup-commands.test.ts`, `apps/web/test/backup.test.tsx`. Test data: a temporary home with fixture
servers and `MCPierTest-…` secrets.

## Not yet checked

Backup and a restore dry run from the CLI on 2026-12-10 ([run](../runs/2026-12-10-smoke.md)) [observed]; the dashboard dialogs not walked. A restore on a second computer has not been tried.

# Build note: Update MCPier from the dashboard (TR-101)

Branch `feature/update-and-registry`, from `development` at `524aca4`. Built 2026-12-29, merged (PR 53).

## Problem

The dashboard named a new version and only gave a command to copy. See [spec.md](spec.md).

## Cause

It was built so: MCPier never updated itself.

## Change

- **Core:** `self-update.ts` (npm, the check of the new version, putting the old one back), the route `POST /api/update/install`,
  `platform/orphan.ts` and `startHelper` for a process that outlives MCPier.
- **CLI:** `mcpier update` and the hidden `mcpier finish-update`, which an older MCPier calls: its name and options may not change.
- **Dashboard:** `components/update.tsx`: **Update now** in the notifications and in Settings → System, and its dialog.
- **Walk:** `scripts/smoke-update.mjs`, also on Linux (`scripts/linux-try.sh … update`), with a systemd service too.

## How it was checked

- **All four changes of this branch together:** type check, lint, format and docs check clean.
  - Windows, full run: 2,286 passed, 32 skipped, 1 failed. Ubuntu 24.04, full run: 1,856 passed, 54 skipped, the same 1 failed: the dashboard may not use browser
    storage, and the new notice did. Fixed; that test and all of the dashboard's (409) pass since. The rest was not run in full again.
  - The packed file installed on Windows: 11 of 11 steps.
- **Real npm**, `scripts/smoke-update.mjs`: every step passes on Windows, on Ubuntu, and on Ubuntu as a systemd service: a good
  version (nothing answers for 0.5 to 2.5 seconds), one npm cannot get, one that does not run at all, one that does not start.
- **Hands-on**, Windows, the built-in browser, an installed 2.90.0 and a registry of our own with 2.91.0:
  - Update now, Cancel's dialog, Installing…, the page of 2.91.0 by itself, "MCPier updated to 2.91.0", still signed in, the server ready.
- **Review:** a fresh reviewer found ten important things and four small ones. All are fixed: among them that the helper could end with
  MCPier, that the old version could not be put back on Windows while files were in use, a relative `MCPIER_HOME`, older
  systemd, the dialog that went away too early, and a test file that had been overwritten (its six tests are back).
- Test data was removed: the walk deletes its folder, its gateway and its service.

## Found while building

- npm can put a new version beside a running MCPier on Windows; the old files it cannot delete go after the restart.

## Not checked

- npm's real registry: it needs a published version that has this change.
- The first use by people: 2.6.0 does not know the button, so the step to the next version is done in the terminal.
- A computer that goes off in the middle of an installation.
- Linux without systemd, and systemd older than 255.

## Way back

Revert the merge. `update-result.json` in the data directory is then ignored.

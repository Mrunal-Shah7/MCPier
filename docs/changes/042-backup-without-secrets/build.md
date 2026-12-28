# Build note: A backup with or without secrets (TR-095)

Branch `feature/export-and-backup-choices`, from `development` at `2c67d35`. Built 2026-12-28, merged (PR 49).

## Problem

A backup of servers with secrets always held them and always needed a passphrase. What changes: [spec.md](spec.md).

## Cause

`BackupService.export` took every secret the servers use.

## Change

- **Gateway:** `secrets: false` in the request; the values are then not read (`backup/service.ts`, `gateway/backup-routes.ts`).
- **Shared:** `typedInCredentials` finds what looks like a credential in the entries themselves.
- **CLI:** `--no-secrets`. **Dashboard:** the box in Back up, and a notice when such credentials are left.
- **Docs:** README, system review 09.

## How it was checked

- **New tests:** in `backup.test.ts` (no value read or written; restore names what is missing and keeps what is here; places named without values),
  `backup-commands.test.ts` and `backup.test.tsx`.
- **Reviewed** by a fresh reader, who found that only names of variables and headers were looked at. Arguments and addresses are looked at now, and one line always says what
  stays in the file.
- **All five changes of this branch together:** type check, lint, format and docs check clean.
  - Ubuntu 24.04, full run: 1,841 passed, 54 skipped, none failed.
  - Windows, full run, with another program using the whole processor: 2,262 passed, 32 skipped, 4 failed (three of the time limits, and a header of a late
    request in `accounts-auth-types.test.ts`). The four files pass alone, that one four times in a row.
  - The packed file installed on Windows: 11 of 11 steps, with every command that the README shows.

## Found while building

Nothing.

## Not checked

- By hand from the CLI: the test guard keeps a gateway from the Credential Manager, so a backup of servers with secrets cannot be walked.
- What looks like a credential is a guess by names and forms; others can be missed.

## Way back

Revert the merge. Files made without secrets can be restored by any MCPier since 2.1.0.

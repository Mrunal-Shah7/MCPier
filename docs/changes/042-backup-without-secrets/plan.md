# Plan: A backup with or without secrets

**Status:** Merged (PR 49)
**Triage:** [TR-095](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `feature/export-and-backup-choices` from `development`
**EGM review:** skipped (Claude, 2026-12-28): the owner asked for it to be finished in this run; a fresh reviewer reads the finished change instead

## Detailed Implementation Plan

### Files that change

| File | Change |
|---|---|
| `packages/shared/src/backup.ts` | `secrets` in the request; `typedInCredentials(backup)` |
| `packages/core/src/backup/service.ts`, `gateway/backup-routes.ts` | Leaves the values out |
| `apps/web/src/components/backup.tsx` | The box, the line, the notice |
| `apps/cli/src/commands/backup.ts`, `mcpier.ts` | `--no-secrets`, the notice |
| Tests | `backup.test.ts` (core), `backup.test.tsx` (web), `backup-commands.test.ts` (CLI) |

Migrations: none.

### Order of work

1. Shared and core with tests.
2. CLI and dashboard.
3. Walk: backup without secrets, restore into a second folder.

### Risks

- **A value in the file by mistake:** the test looks for it in the whole text. Riskiest step: 1.

### Proof

Each criterion by the test its row names.

### Rejected alternatives

- **A new field "secrets left out" in the file:** nothing would use it.

## Decided while building

- **More than names as in Import count as a credential** (review): arguments and addresses too, and one line always says what stays in the file.

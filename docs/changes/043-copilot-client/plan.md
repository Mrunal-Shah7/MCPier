# Plan: Copilot as a client, and Grok Build's name

**Status:** Merged (PR 49)
**Triage:** [TR-087, TR-088](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `feature/export-and-backup-choices` from `development`
**EGM review:** skipped (Claude, 2026-12-28): the owner asked for it to be finished in this run; a fresh reviewer reads the finished change instead

## Detailed Implementation Plan

### Files that change

| File | Change |
|---|---|
| `packages/shared/src/clients.ts`, `connect.ts` | The new client; the name; VS Code's extra step |
| `packages/core/src/clients/targets.ts`, `import.ts` | Its file's form; `local` |
| `packages/core/src/platform/{windows,linux}/client-folders.ts` | Its folder and file; the name |
| Tests that list every client; `docs/system-review/08`, README | Follow |

Migrations: none.

### Order of work

1. Shared and core.
2. Tests.
3. Walk with the Copilot CLI.

### Risks

- **A client missing in one of the lists:** the types ask for every client. Riskiest step: none.

### Proof

Each criterion by the test its row names.

### Rejected alternatives

- **None beyond the spec.**

## Decided while building

None.

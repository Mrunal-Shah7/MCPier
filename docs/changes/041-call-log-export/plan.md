# Plan: Export the call log

**Status:** Merged (PR 49)
**Triage:** [TR-094](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `feature/export-and-backup-choices` from `development`
**EGM review:** skipped (Claude, 2026-12-28): the owner asked for it to be finished in this run; a fresh reviewer reads the finished change instead

## Detailed Implementation Plan

### Files that change

| File | Change |
|---|---|
| `packages/shared/src/call-log.ts` | The two addresses, formats, file names |
| `packages/core/src/store/call-log.ts` | `inner` in the call filter; `bodiesOf` for a page of calls |
| `packages/core/src/store/call-export.ts` | New: the records as JSON or CSV, piece by piece |
| `packages/core/src/gateway/call-log-routes.ts` | The two routes; the lists' filters in one function each |
| `apps/web/src/pages/call-log.tsx`, `components/export-log.tsx`, `lib/call-log.ts` | The button, the dialog, the address |
| `apps/cli/src/commands/calls.ts`, `mcpier.ts` | `mcpier calls export` |
| Tests | `call-export.test.ts` (core), `call-log.test.tsx` (web), `calls-commands.test.ts` (CLI) |

Migrations: none.

### Order of work

1. Shared and core with tests.
2. CLI.
3. Dashboard.
4. Walk with a log of several pages.

### Risks

- **A long log:** written page by page as it is taken, so the gateway holds one page. Riskiest step: 1.

### Proof

Each criterion by the test its row names; the walk covers the dashboard and the CLI.

### Rejected alternatives

- **Building the file in the browser from the list:** hundreds of requests for a long log.

## Decided while building

None.

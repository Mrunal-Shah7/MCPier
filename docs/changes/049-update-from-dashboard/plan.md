# Plan: Update MCPier from the dashboard

**Status:** Merged (PR 53)
**Triage:** [TR-101](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `feature/update-and-registry` from `development`
**EGM review:** skipped (Claude, 2026-12-29): the owner asked for the fixes before the next release and left the details to Claude; a fresh reviewer reads the finished change instead

## Detailed Implementation Plan

### Files that change

| File | Change |
|---|---|
| `packages/core/src/self-update.ts` | New: whether it can be done; npm; the check of what was installed; the hand-over to the helper; the result of the last one |
| `packages/core/src/update.ts`, `packages/shared/src/update.ts` | The state in `UpdateStatus` |
| `packages/core/src/gateway/dashboard-routes.ts`, `gateway.ts`, `data-dir.ts` | The route; `update-result.json` |
| `packages/core/src/platform/` | Starting the helper outside a systemd service |
| `apps/cli/src/commands/update.ts`, `mcpier.ts` | `mcpier update`; the hidden helper: stop, start, put back |
| `apps/web/src/components/update.tsx`, `notifications.tsx`, `pages/settings.tsx` | The button and its dialog |
| `scripts/smoke-update.mjs` | The walk, to be run before a release |

Migrations: none.

### Order of work

1. Core with a stand-in for npm.
2. The helper and the CLI.
3. Dashboard.
4. The walk with real npm.

### Risks

- **No MCPier after the restart:** the helper waits, puts the old version back and starts it. Riskiest step: 2.

### Proof

Each criterion by what its row names.

### Rejected alternatives

- **The gateway restarting itself:** a process cannot start its successor on its own port and watch it.

## Decided while building

- The hidden helper is in `apps/cli/src/commands/update.ts`; `finish-update.ts` was not needed.
- `packages/core/src/platform/orphan.ts`: the helper is started by a process that ends at once. As a child of MCPier it would end
  with it when MCPier has to be stopped by force.
- On Windows npm sets the old version aside under a name that is always the same, with files in use. Each installation
  first gives such a folder another name, or the old version could not be put back.
- The dialog is held above the pages (`UpdateProvider`), as the button goes away once the new version answers.

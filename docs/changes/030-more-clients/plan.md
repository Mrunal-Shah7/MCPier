# Plan: Apply and Import for more clients

**Status:** Merged (PR 44)
**Triage:** [TR-074](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `feature/more-clients` from `development`
**EGM review:** skipped (Claude for the owner, 2026-12-28): the spec had its review, the owner is away, and the finished branch gets the reviewer

## Detailed Implementation Plan

The clients' own documentation was read again on 2026-12-28. Files on Linux, which came after the spec: Devin `~/.config/devin/mcp_config.json`, Cline
`~/.cline/data/settings/cline_mcp_settings.json`, OpenCode `~/.config/opencode/`. OpenCode's site now describes version 2 only; npm's `latest` is still 1.19.6, so the spec stands.

### Files that change

| File | Change |
|---|---|
| `packages/shared/src/clients.ts` | `devin`, `cline`, `opencode` after the five, with their labels |
| `packages/shared/src/connect.ts` | Their entries and snippets, for Windows and Linux |
| `packages/shared/src/import.ts` | A type `streamableHttp` is known already; nothing else |
| `packages/core/src/platform/{windows,linux}/client-folders.ts` | Their locations. OpenCode has two, the second with the id `client-opencode-jsonc` |
| `packages/core/src/clients/targets.ts` | Formats; `usedLocations`: of OpenCode's two files the `.jsonc` when it exists, else the `.json` |
| `packages/core/src/clients/document.ts` | OpenCode 2's layout (`mcp.servers` that is not itself a server) is `unsupported` |
| `packages/core/src/clients/service.ts` | An unsupported file is shown as blocked and never written, a Restore included; Undo and Restore of an OpenCode change refuse when another file is in use now |
| `packages/core/src/clients/recognise.ts` | A `command` that is a list; the type each client needs |
| `packages/core/src/clients/import.ts` | Each client's fields to the importer's: OpenCode's `command`, `environment`, `enabled`, placeholders `{env:…}` and `{file:…}`; Cline's URL without `type`; Devin's `transport` |
| `apps/cli/src/doctor/{checks,clients}.ts` | The used locations; the unsupported file |
| `apps/cli/src/commands/clients.ts` | The table shows why a client is blocked by its file |
| Tests | `client-service`, `client-import`, `clients-commands`, `doctor-clients`, `connect`, `linux-files`, `clients.test.tsx`, `test/helpers/clients.ts` |
| Docs | README, CLAUDE.md's safety rule, system reviews 08 and 10, smoke checklist |

Migrations: none.

### Order of work

1. Shared ids, entries and snippets. 2. Locations and formats. 3. The two OpenCode rules. 4. Import. 5. CLI, doctor, dashboard. 6. Tests with each step. 7. Real
OpenCode 1 and the Cline CLI against a test gateway with a temporary user folder (AC-8). 8. Documents, reviewer.

### Risks

- **A wrong write into a real client's file:** the test guard refuses the three new places as it does the old; the walk uses a temporary user folder. Riskiest step: 7.
- **OpenCode's file is shared with its other settings:** edits splice text and keep every other byte, as for the five.

### Proof

| Criterion | Shown by |
|---|---|
| AC-1, AC-5 | `client-service.test.ts`, each client |
| AC-2, AC-3 | `client-service.test.ts`, "OpenCode" |
| AC-4 | `client-import.test.ts` |
| AC-6 | `client-service.test.ts`, the guard |
| AC-7 | `clients-commands`, `doctor-clients`, `connect`, `clients.test.tsx`; walk at 1024 and 768 px |
| AC-8 | Walk, in `build.md` |

### Rejected alternatives

- **OpenCode 2 as well:** the owner accepted the spec without it.

## Decided while building

- **Agreed by Claude for the owner** on 2026-12-28 ("you may go ahead with your suggested answers while i'm asleep").
- **The Cline CLI nests** an entry's address or command under `transport`, which its documentation does not show. Import and recognition read both forms; MCPier writes the documented one, which
  the CLI accepts.
- **`usedLocations`** also serves `doctor`, so OpenCode shows once there.

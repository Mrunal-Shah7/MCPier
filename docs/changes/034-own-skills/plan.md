# Plan: Add your own skills

**Status:** Merged (PR 44)
**Triage:** [TR-079](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `feature/own-skills` from `development`
**EGM review:** skipped (Claude for the owner, 2026-12-28): the owner is away, and the finished branch gets the reviewer

## Detailed Implementation Plan

### Files that change

| File | Change |
|---|---|
| `packages/shared/src/own-skills.ts` | New: the config entry (`name`, `server`, `profiles`, `on`, `accepted`, `source`, `addedAt`), the API's schemas, types and paths |
| `packages/shared/src/config.ts` | `skills`, optional |
| `packages/core/src/skills/own-files.ts` | New: files in, checked skill out (the SDK's `skillEntry`), limits, plain reasons |
| `packages/core/src/skills/own-store.ts` | New: `<data>/skills/skill-<name>.json`, all files of a skill in one, base64. No path of a skill ever becomes a path on this computer |
| `packages/core/src/skills/github.ts` | New: address to files, through `api.github.com` and `raw.githubusercontent.com` only |
| `packages/core/src/skills/own.ts` | New: `OwnSkills`, previews, save, change, remove, what is offered, the daily look |
| `packages/core/src/skills/service.ts`, `meta/{load-skill,meta-tools,mcp-server,meta-texts}.ts` | The owner's beside the servers' |
| `packages/core/src/gateway/own-skill-routes.ts`, `app.ts`, `gateway.ts`, `events.ts` | The API, wiring, the event |
| `packages/core/src/backup/service.ts`, `packages/shared/src/backup.ts` | Skills in backup and restore |
| `apps/cli/src/commands/own-skills.ts`, `skills.ts`, `mcpier.ts` | The commands |
| `apps/web/src/pages/skills.tsx`, `components/add-skill.tsx`, `lib/own-skills.ts`, `App.tsx`, `layout.tsx`, `server-skills.tsx`, `backup.tsx` | The page |
| `packages/test-fixtures/src/github-host.ts` | New: a stand-in for GitHub |
| Docs | README, system reviews 03, 05, 07, 09, 10, the system map |

Migrations: none. The config key is optional, and an older MCPier keeps it unread.

### Order of work

1. Shared. 2. Files, store, GitHub, service, with tests. 3. Clients' side. 4. API. 5. CLI. 6. Dashboard. 7. Backup. 8. Walk with Claude Code. 9. Documents, reviewer.

### Risks

- **Fetching from an address the user typed:** only two fixed hosts, no redirect to another, limits on size, count and time. Riskiest step: 2.
- **Text that steers the model:** checked and shown before it is saved.

### Proof

Each criterion: `own-skills.test.ts` (core), `own-skills-api.test.ts`, `own-skills-commands.test.ts`, `skills-page.test.tsx`, `backup.test.ts`; AC-10 by the walk.

### Rejected alternatives

- **The files as files on disk:** a skill's paths may be reserved names, differ only in case or lead out of the folder on Windows.
- **The skill in `config.json`:** megabytes in a file people edit by hand.

## Decided while building

- **`list_servers` names the owner's skills** (spec, Revisions): seen in the walk.
- **One API test file,** `own-skills.test.ts`, instead of two.

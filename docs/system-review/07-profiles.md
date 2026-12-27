# 07. Profiles

_2026-12-10. Made from the code, SPEC.md (2.0.0, 4.5) and README.md. Marks: see [README.md](README.md)._

## Planned changes

| Change | Kind | What will change | Triage | State |
|---|---|---|---|---|
| [034](../changes/034-own-skills/spec.md) | full | A skill of the owner's can be limited to profiles | TR-079 | built (`feature/own-skills`) |
| [028](../changes/028-server-skills/spec.md) | full | A profile limits skills and instructions as it limits tools | TR-071 | built (on `development`) |
| [025](../changes/025-debug-run-fixes/build.md) | light | The debug run's bugs | TR-059 to TR-066 | built (`fix/debug-run-59`) |
| — | | None yet | | |

## What it is for

Giving each client only the servers it needs: a profile is a named list of servers with its own endpoint.

## Who uses it, and where

- **People:** the user; clients connected to a profile's endpoint.
- **Screens:** `/profiles`, `/profiles/new`, `/profiles/:name/edit` (`apps/web/src/pages/profiles.tsx`); profile
  pickers and filters on Server detail, Add server, Clients, Call log, Usage, Activity and the Tester
  (`components/profile-filter.tsx`, `server-profiles.tsx`) [code]
- **Endpoints:** `/mcp/p/<name>`; the bridge `mcpier stdio --profile <name>` [code]
- **CLI:** `mcpier profile list|show|add|remove|add-server|remove-server|accounts`, `--profile` on `server add`,
  `connect`, `apply`, `exec` (`apps/cli/src/commands/profile.ts`) [code]
- **Backend:** `gateway/profile-routes.ts`, `meta/profiles.ts`; schema `packages/shared/src/profiles.ts` [code]

## How it works

- Profiles are stored in `config.json` (`profiles`). The built-in `default` profile is every enabled server and is
  served at `/mcp` [code].
- A client on `/mcp/p/<name>` sees only that profile's servers and tools: a tool outside it does not exist for
  that client [code; SPEC.md 4.5].
- A profile can choose a server's default account and limit which accounts its clients may use
  (`mcpier profile accounts`) [code].
- **API:** `GET|POST /api/profiles`, `GET|PUT|DELETE /api/profiles/:name`; `default` can be read, never changed or
  deleted; deleting a profile ends its legacy sessions [code; SPEC.md 8].
- Calls and searches record their profile (migration 3) [code].

## Rules it enforces

- A bad profile in `config.json` never invalidates the servers or other profiles: a profile with a bad or
  reserved name, a duplicate, or wrong field types is ignored whole; an unknown server in a profile is ignored;
  each becomes a non-blocking config warning (`resolveProfiles`, `packages/shared/src/profiles.ts`) [code].
- There is no rename [code; SPEC.md 9].
- An unknown or malformed profile on the bridge exits with code 2 and nothing on stdout [code; SPEC.md 2].

## Since change 025

- Removing an account takes it out of the rules; it is refused (409) when a profile may use no other [tested: `debug-run.test.ts`]. Deleting a server
  removes its rule [tested: `debug-run.test.ts`]. The editor asks before leaving with changes [tested: `debug-run.test.tsx`].

## Since change 028

- A client gets only skills and instructions of its profile's servers; one outside it is answered as one that does not exist, and
  suggestions name none of them [tested: `skills-gateway.test.ts`].

## Since change 034

- One of the owner's skills follows its server, or its own list of profiles. Without a list every profile has it; an empty one means none, also after
  the last profile in it was deleted [tested: `own-skills.test.ts`].

## Problems found

| # | Problem | Status |
|---|---|---|
| — | None yet | |

## Questions

None yet.

## How to test it

Checklist: [00-smoke.md](checklists/00-smoke.md) row S-13. Tests: `packages/core/test/profiles-api.test.ts`,
`profiles-endpoint.test.ts`, `profiles-scope.test.ts`, `packages/shared/test/profiles.test.ts`,
`apps/cli/test/profile-commands.test.ts`, `bridge-profile.test.ts`, `apps/web/test/profiles.test.tsx`.

## Not yet checked

Create and delete walked by the smoke checklist on 2026-12-10 ([run](../runs/2026-12-10-smoke.md)) [observed]; a client on the profile endpoint not tried.

# 08. Clients and registry

_2026-12-10. Made from the code, SPEC.md (2.0.0, 2.1 and 6.6) and README.md. Marks: see [README.md](README.md)._

## Planned changes

| Change | Kind | What will change | Triage | State |
|---|---|---|---|---|
| [046](../changes/046-official-registry-servers/spec.md) | full | Official servers first in the registry search, with a badge; who published each | TR-098 | built (`feature/update-and-registry`) |
| [043](../changes/043-copilot-client/spec.md) | full | GitHub Copilot as a client; Cursor is shown as Grok Build (formerly Cursor) | TR-087, TR-088 | merged (PR 49) |
| [030](../changes/030-more-clients/spec.md) | full | Devin, Cline and OpenCode | TR-074 | merged (PR 44) |
| [031](../changes/031-linux/spec.md) | full | MCPier on Linux | TR-075 | merged (PR 44) |
| [025](../changes/025-debug-run-fixes/build.md) | light | The debug run's bugs | TR-059 to TR-066 | built (`fix/debug-run-59`) |
| [005](../changes/005-ui-review-fixes/spec.md) | full | Registry ranking and icon wait; snippets carry --home/--port; short paths | TR-009, TR-010, TR-019, TR-028, TR-030 | merged (PR 22) |
| [013](../changes/013-redesign-features/build.md) | full | `/clients` in three tabs: Applications, Manual setup, History (`?tab=manual\|history`); `/connect` opens Manual setup | TR-046 | merged (PR 31) |

## What it is for

Getting MCPier into the user's clients and servers into MCPier: Apply to client, Import from a client, Undo and
Restore of client config files; and adding servers from the official MCP registry, pinned to a version, with
updates.

## Who uses it, and where

- **People:** the user.
- **Screens:** `/clients` in tabs: Applications (cards per client), Manual setup, History (history and backups),
  and `/clients/:client/import` (`apps/web/src/pages/clients.tsx`, `client-import.tsx`; `/connect` redirects to
  Manual setup); Add server → From registry
  (`apps/web/src/components/registry.tsx`) [code]
- **CLI:** `mcpier clients`, `apply`, `import-client`, `clients history|undo|restore`, `connect`;
  `mcpier registry search|show|add`, `mcpier server update` (`apps/cli/src/commands/clients.ts`, `connect.ts`,
  `registry.ts`) [code]
- **Backend:** `packages/core/src/clients/` (service, targets, recognise, document, json-edit, toml-edit, import),
  `packages/core/src/registry/` (client, mapping, service, icons), `gateway/client-routes.ts`,
  `gateway/registry-routes.ts`; schema `packages/shared/src/clients.ts`, `connect.ts`, `registry.ts` [code]

## How it works

- **Clients:** Claude Desktop, Grok Build (formerly Cursor; `cursor` in commands), VS Code, GitHub Copilot, Codex, Claude Code, Devin (formerly Windsurf), Cline and OpenCode 1, user-level config files only
  (`clients/targets.ts`) [code]. Claude Desktop and Codex get the stdio bridge, the others the HTTP endpoint
  [code; README.md].
- **States** of MCPier's entry: set up, outdated (with reasons), missing; an unparsable file is unreadable and
  never written [code; SPEC.md 2.1].
- **Every write:** a preview tied to the file's hash, valid 10 minutes (`PLAN_TTL_MS`); a file changed since is
  refused with a fresh preview; a backup in `backups\clients\<client>\` (the last 20, `BACKUPS_KEPT`);
  format-preserving edits (`jsonc-parser` positions for JSON, MCPier's own splices for TOML); write to a temporary
  file, rename, read back and check; a change that did not apply puts the backup back [code].
- **Undo** reverses one change by entry name; **Restore** puts a whole backup back after a destructive
  confirmation; every change is recorded in `client-changes.json` (names only) [code; SPEC.md 2.1].
- **Import** moves a client's servers into MCPier (plain credentials into Credential Manager), each kept in or
  removed from the client [code].
- **MCPier never restarts a client**; each change says what the user must do [code; SPEC.md 2.1].
- **Registry:** `https://registry.modelcontextprotocol.io/v0.1` (`registry/client.ts`); npm →
  `npx -y <package>@<version>`, PyPI → `uvx <package>@<version>`, remote → Streamable HTTP; other types hidden
  with a reason (`registry/mapping.ts`) [code]. A registry server keeps its version (`registry` provenance in the
  entry); a daily check under `updateCheck` offers updates, never automatic [code; SPEC.md 6.6]. Results show
  icons fetched by the gateway (`GET /api/registry/icon`) [code].
- **API:** `GET /api/clients`, `GET /api/clients/history`, `POST /api/clients/:client/apply/plan`,
  `…/import/plan`, `POST /api/clients/plans/:planId/confirm`, `POST /api/clients/changes/:changeId/undo/plan`,
  `GET /api/clients/:client/backups`, `POST …/backups/:backup/restore/plan`, `GET /api/connect`;
  `GET /api/registry/{search|icon|server|versions|updates}`, `POST /api/registry/prefill`,
  `POST /api/registry/updates/check`, `POST /api/servers/:name/update/plan`, `POST /api/servers/:name/update` [code]

## Rules it enforces

- Nothing but a confirmed plan writes a client file: no background task, `doctor` or start-up step [code; SPEC.md 2.1].
- Under the test guard every real client location is refused; tests use `MCPIER_TEST_CLIENT_ROOT` [code].
- A registry secret variable takes only `secret:<name>` [code; SPEC.md 6.6].
- The add notice always says what will run or where it connects; registry servers are not reviewed by MCPier
  [code; README.md].

## Since change 005

- A registry search reads the first 300 matches and, when there are more, asks for the makers of what was typed too. First the
  server of the maker (`registry/publishers.ts`: a list of namespaces kept by hand, by which alone an entry is official), then
  the name or title that is the text, then its publisher, then a name that starts with it [tested: `registry.test.ts`, TR-028, TR-098].
- An official one has a badge, and every result names who published it: the GitHub account or the domain that the registry
  checked [tested: `registry.test.ts`, `registry.test.tsx`, `registry-commands.test.ts`, TR-098].
- A registry icon request waits at most 2.5 s (then 503 with `Retry-After: 3` while the fetch goes on); the
  dashboard loads two icons at a time [tested: `registry-api.test.ts`, TR-019; the dashboard side walked].
- A gateway started with `MCPIER_HOME` or `MCPIER_PORT` puts `--home` and `--port` in every stdio snippet
  [tested: `packages/shared/test/connect.test.ts`, TR-009].

## Since change 025

- An entry at `/mcp` is MCPier's only on MCPier's port, or by its name [tested: `debug-run.test.ts`]. Undoing the Apply that made a file removes it
  [tested: `client-service.test.ts`].
- A registry update keeps the user's own arguments and command; several words find joined names; a check that reached
  nothing is repeated in an hour [tested: `debug-run.test.ts`].

## Since change 026

- Import, Paste JSON, `mcpier server import` and `POST /api/import` leave out a server whose env variable, header, URL or
  OAuth client ID or secret holds `${...}`, name the field and the placeholder, and store nothing for it. Command
  arguments stay as written. Import keeps such an entry in the client [tested: `import.test.ts`, `client-import.test.ts`,
  `commands.test.ts`, `debug-run-behaviour.test.ts`].

## Since change 031 (Linux)

- Claude Desktop is listed as not available; Apply, Import and `connect` say so [tested: `client-service.test.ts`].
- A client's file keeps its mode, a new one is 600, and a symbolic link stays: its target is replaced. A link to nothing is
  refused [tested: `linux-files.test.ts`, `client-service.test.ts`].
- The test guard also refuses a path that leads to a real client file through a link, on both systems [tested].

## Since change 030

- Devin, Cline and OpenCode get the HTTP address, each in its own words (`packages/shared/src/connect.ts`) [tested: `connect.test.ts`]. The real OpenCode 1.19.6
  and Cline CLI 3.0.77 connected and offered MCPier's tools [observed 2026-12-28]; Devin was not tried, it needs an account.
- **GitHub Copilot** reads `.copilot/mcp-config.json`; the CLI 1.0.129 lists the entry Apply writes [observed]. VS Code retires the agent that reads its own
  `mcp.json` in February 2027 and moves nothing by itself, so its card and steps say to set up Copilot too. What Copilot switched off stands in another
  file of its own, so Import brings it switched on [observed].
- **OpenCode:** comments stay. Of `opencode.jsonc` and `opencode.json` only the first is used when both exist, and the card names the other. Undo and Restore
  refuse when the file in use is no longer the one that was changed. Version 2's layout (`mcp.servers`) is shown as not supported and never written
  [tested: `client-service.test.ts`].
- **Import** knows each client's fields. Left out with a reason: OpenCode's `{env:…}` and `{file:…}`, SSE servers, Cline's URL without a `type`. The Cline CLI's
  nested `transport` is read, for Import and to recognise MCPier's own entry [tested: `client-import.test.ts`].

## Since change 037

- Undo puts back every byte of a file that is still as the change left it. In one edited since, a container that Apply had added goes when it is left
  empty [tested: `client-service.test.ts`].

## Problems found

| # | Problem | Status |
|---|---|---|
| 1 | The end-to-end test's clients and registry steps (5k, 5l) fail today (TR-002) | fixed, change 003 |
| 2 | Clients → History shows a change just made as "in 0s" [observed] (TR-010) | fixed, change 005 |
| 3 | Manual setup's stdio snippet does not carry the port or data directory of a gateway started with `MCPIER_PORT`/`MCPIER_HOME` [observed] (TR-009) | fixed, change 005 |
| 4 | Leaving the registry tab stalls the next pages for about 10 s (TR-019) [observed] | fixed, change 005 |
| 5 | Registry search ranks obscure entries above the official server (TR-028) [observed] | fixed, change 005 |
| 6 | Long paths and cut-off picker values on Clients (TR-030) [observed] | fixed, change 005 |

## Questions

None yet.

## How to test it

Checklist: [00-smoke.md](checklists/00-smoke.md) row S-14. Tests: `packages/core/test/client-service.test.ts`,
`client-edit.test.ts`, `client-import.test.ts`, `clients-api.test.ts`, `clients-leak.test.ts`, `registry.test.ts`,
`registry-api.test.ts`, `registry-icons.test.ts`, `apps/cli/test/clients-commands.test.ts`,
`registry-commands.test.ts`, `apps/web/test/clients.test.tsx`, `registry.test.tsx`. Test data: a temporary client
root (`MCPIER_TEST_CLIENT_ROOT`); the registry fixture (`packages/test-fixtures/src/registry-host.ts`, JSON in
`packages/test-fixtures/registry/`).

## Not yet checked

Apply and Undo on a temporary Cursor folder walked by the smoke checklist on 2026-12-10 ([run](../runs/2026-12-10-smoke.md)) [observed]; Import, Restore and the registry not walked. Apply and Import against the owner's real clients: only the owner may (Safety in CLAUDE.md).

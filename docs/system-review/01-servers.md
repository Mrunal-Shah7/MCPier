# 01. Servers

_2026-12-10. Made from the code, SPEC.md (2.0.0) and README.md. Marks: see [README.md](README.md)._

## Planned changes

| Change | Kind | What will change | Triage | State |
|---|---|---|---|---|
| [048](../changes/048-back-after-paste/build.md) | light | Paste JSON goes back to the Servers page once everything is saved | TR-100 | built (`feature/update-and-registry`) |
| [038](../changes/038-release-2-6-0/build.md) | light | On Windows an argument for a `.cmd` launcher cannot run a command; one with a line break is refused | TR-089 | merged (PR 45) |
| [031](../changes/031-linux/spec.md) | full | MCPier on Linux | TR-075 | merged (PR 44) |
| [028](../changes/028-server-skills/spec.md) | full | Skills and instructions of servers are read and kept; a Skills tab; `offerSkills`, `skillSwitches`; `mcpier skills` | TR-071 | merged (PR 44) |
| [035](../changes/035-tool-change-notices/build.md) | light | Changes of a server's tools are heard on 2026-07-28 too | TR-081 | merged (PR 44) |
| [032](../changes/032-mcp-sdk-2-6/build.md) | light | MCP SDK 2.6.0: large stdio messages in linear time; a tool with an output schema may ask for input | TR-077 | merged (PR 44) |
| [029](../changes/029-tool-change-review/spec.md) | full | A Changes tab on the server's page; `notifyChanges` on a server entry; `mcpier changes` | TR-073 | merged (PR 44) |
| [025](../changes/025-debug-run-fixes/build.md) | light | The debug run's bugs | TR-059 to TR-066 | built (`fix/debug-run-59`) |
| [022](../changes/022-account-auth-types/spec.md) | full | Accounts with their own sign-in type: `auth`/`oauth` on HTTP accounts, the PATCH account route, Change sign-in and the no-credentials note on the Accounts panel, `account auth` and the SIGN-IN column in the CLI | [TR-056](../triage.md) | merged (PR 38) |
| [012](../changes/012-redesign/build.md) | light | `/servers` in the redesign's layout: the attention panel, a "Gateway overview" of four tiles (calls, error rate, median latency, est. tokens over 24 hours, each against the 24 hours before), the filter, the full-width table, Recent calls; an Import JSON button (Paste JSON) | TR-045 | merged (PR 31) |
| [013](../changes/013-redesign-features/build.md) | full | Servers as a table or a grid of cards (`settings.serversView`, stored by the gateway), a search box (name, description, transport) | TR-046 | merged (PR 31) |
| [007](../changes/007-cards-switch-upstream/spec.md) | full | A change of the cards setting restarts ready servers on older connections | TR-040 | merged (PR 25) |
| [005](../changes/005-ui-review-fixes/spec.md) | full | Missing command: error, not crashed, no retry; Add server and Paste JSON explain and offer fixes | TR-020 to TR-023, TR-031 | merged (PR 22) |

## What it is for

Adding, editing and running the user's MCP servers (local stdio processes and remote Streamable HTTP servers),
with several accounts per server and a logo for each.

## Who uses it, and where

- **People:** the user, from the dashboard or the CLI.
- **Screens or routes:** `/servers`, `/servers/+new`, `/servers/:name` (Overview, Tools, Activity, Accounts),
  `/servers/:name/edit` (Form and JSON) (`apps/web/src/App.tsx`, `apps/web/src/pages/servers.tsx`,
  `add-server.tsx`, `server-detail.tsx`; the grid card `components/server-card.tsx`, the stored view
  `lib/servers-view.ts`) [code]
- **CLI:** `mcpier server add|import|list|show|start|stop|restart|enable|disable|refresh|remove|logs|update`,
  `mcpier server account list|add|default|remove` (`apps/cli/src/commands/server.ts`, `account.ts`) [code]
- **Backend:** `packages/core/src/config-service.ts`, `config-store.ts`, `manager/` (manager, runtime, catalog,
  connection test), `upstream/` (stdio and HTTP connectors), `icons/`, `gateway/routes.ts`,
  `gateway/account-routes.ts`; schema `packages/shared/src/config.ts`, `servers.ts`, `accounts.ts`, `import.ts` [code]

## How it works

- **Config:** servers live in `config.json` under the data directory, validated by the shared zod schema; the
  file is reloaded live when edited by hand, and an invalid edit is reported while servers keep running
  (`config-store.ts`, `config-service.ts`) [code]. Values that are secrets are `secret:<name>` references,
  resolved at run time (`packages/core/src/secrets/resolve.ts`) [code].
- **Add:** a form (stdio command and arguments, or URL; env or header rows; optional OAuth client; profiles), a
  pasted `mcpServers` block with a preview, or the registry (module 08). A connection test
  (`POST /api/connection-test`) connects with a throwaway connector, lists tools and disconnects, saving nothing
  [code]. The form and the registry end on the new server's page, Paste JSON on the Servers page once all is saved; it
  stays when a part of the block was not taken, with the reasons [tested: `add-server.test.tsx`, TR-100].
- **Edit:** Form or JSON (`PUT /api/servers/:name` replaces the whole entry; unknown keys kept and listed as
  warnings; the name cannot change) [code].
- **Run:** one connector per server and account. stdio servers start hidden through `cross-spawn`, are watched
  and restarted when they crash; HTTP servers use the stateless 2026-07-28 protocol or fall back to legacy
  sessions (`protocol: auto|modern|legacy`) (`upstream/stdio-connector.ts`, `http-connector.ts`) [code].
  On Windows a `.cmd` launcher such as `npx` gets its arguments unchanged and nothing in them runs [tested:
  `platform.test.ts`]; an argument with a line break is refused for it [code of `cross-spawn` 7.1].
  A server is `ready` only after its tools are listed [code].
- **Accounts:** the entry's own credentials are the `default` account; `accounts` adds more, each overriding some
  env values (stdio) or headers (HTTP). An HTTP account may set its own `auth` (and `oauth` client), so it signs
  in with headers or OAuth whatever its server uses (change 022); `accountEntry` builds what it runs with, and an
  OAuth account of a header server drops the server's `Authorization` and secret headers. Add account is refused
  (409 `no_credentials`) while `canAddAccount` is false. An account runs as connection
  `server@account`, started the first time a call uses it. The account for a call: the one named, else the
  profile's default for that server, else the server's `defaultAccount`, else `default`
  (`packages/shared/src/accounts.ts`) [code]
- **Icons:** each server's logo is discovered, fetched without credentials, cached in `icons\` and served by
  `GET /api/servers/:name/icon` (`packages/core/src/icons/`) [code]. The dashboard draws it on a white plate
  with pixel padding and always asks for the light-background variant [tested: `components.test.tsx`, TR-049].
- **API:** `GET|POST /api/servers`, `GET|PATCH|PUT|DELETE /api/servers/:name`,
  `POST /api/servers/:name/{start|stop|restart|enable|disable|refresh}`, `GET /api/servers/:name/logs`,
  `…/logs/stream`, `GET /api/servers/:name/icon`, `POST …/icon/refresh`, `POST /api/import`,
  `POST /api/connection-test`, `POST /api/servers/:name/move-to-secret`,
  `GET|POST /api/servers/:name/accounts`, `PUT /api/servers/:name/accounts/default`,
  `PUT|DELETE /api/servers/:name/accounts/:account`, `POST …/accounts/:account/start` [code]
- **Data:** `config.json` (servers, per-tool flags), `logs\<server>.log` (stdio stderr, rotated), `icons\` [code].
- **Loading:** the dashboard gets a snapshot and live `server_*` events over `GET /api/events` [code].

## Rules it enforces

- Server and secret names are slugs (`packages/shared/src/slug.ts`) [code].
- A credential-looking plain value is flagged, and can be moved into Credential Manager; a plain
  `oauth.clientSecret` is refused [code].
- Server logs redact resolved secret values [code].
- A stdio server that crashes repeatedly is marked crashed; a missing secret is not retried [code; SPEC.md 6.3].
- A command that is not found (a path that does not exist, or a name the shell cannot find) leaves the server
  `error`, never `crashed`, and is not retried; editing the entry restarts it [tested: `manager.test.ts`,
  `connectors.test.ts`, TR-023].
- A change of the cards setting (`apps.enabled`) restarts each ready server on an older connection, which hears
  capabilities only when it connects; 2026-07-28 connections follow it per call, and servers not ready read it
  when they next connect [tested: `cards-upstream.test.ts`, TR-040].
- Add server names what is required, offers a slug for a name that is not one, and offers to split a whole
  command line into Command and Arguments; Paste JSON offers a free name for a taken one [tested:
  `apps/web/test/add-server.test.tsx`, TR-020 to TR-022].

## Since change 025

- Stopping, restarting or removing a server ends its process also while it is starting; a disable during a restart
  wins [tested: `debug-run.test.ts`].
- A server answering a call is not health-checked; a missed check is made once more before disconnecting [tested: `debug-run.test.ts`].
- A changed secret restarts only running connections that use it [tested: `debug-run.test.ts`]. A removed server's log files go with it [tested: `debug-run.test.ts`].
- Header names ignore case when an account's headers go over the server's; the same header twice is refused on save [tested: `debug-run.test.ts`].
- The Add page is `/servers/+new`; `/servers/new` leads there unless a server is named "new" [tested: `debug-run.test.tsx`].
- Paste JSON goes on with the servers not saved yet; the JSON tab's other keys are saved with the form [tested: `debug-run.test.tsx`].

## Since change 026

- When a server's own account is `needs_auth` and its default account is another one, the manager connects that account
  (`connectStandIn`) and the server's tools are that account's list, available while it is ready; `ServerSummary.toolsFrom`
  names it. The status stays the own account's. Without an own list, the tools stay listed as unavailable when that
  connection drops. A stopped server is left alone [tested: `debug-run-behaviour.test.ts`].
- Refresh tools refreshes the list that is shown. A card is left out while another account stands in [tested: `debug-run-behaviour.test.ts`].
- Paste JSON leaves out a server that holds a placeholder (`placeholderProblem` in `packages/shared/src/import.ts`; see
  review 08) [tested: `add-server.test.tsx`].

## Since change 029

- Each listing of a server's own account is compared with the versions kept in `mcpier.db`
  (`store/tool-changes.ts`): title, description, schemas, hints, and the card's link and who may call the tool. Key order
  and blank space around titles and descriptions do not count. The first listing, and on upgrade the tool cache, count as
  seen [tested: `tool-changes.test.ts`, `migration-8.test.ts`; walked from 2.5.0].
- What differs is on the server's **Changes** tab, old beside new, until marked as seen; `ServerSummary.changes` carries the
  counts. `GET /api/servers/:name/changes`, `POST …/changes/seen`; `mcpier changes list|show|seen` [tested:
  `tool-changes-gateway.test.ts`, `changes.test.tsx`, `changes-commands.test.ts`; walked].
- A changed tool keeps working and agents hear nothing of it [tested: `tool-changes-gateway.test.ts`].
- `notifyChanges: false` silences a server's notice, not its list, and restarts nothing [tested; walked]. An edited server
  keeps its versions; a removed one is forgotten [tested; walked].
- A failure while comparing is logged and never stops the listing; that listing's changes are then found at the next one
  [tested: `tool-changes-gateway.test.ts`].
- Limits against a hostile server: a part nested over 1,000 levels is compared but not shown; of the tools that came and
  went unseen the newest 100 are kept; two tools with one name are one entry [tested: `tool-changes.test.ts`].

## Since change 035

- The tools are listed at a connection, on Refresh, when their `ttlMs` passes, and when the server says they changed. On
  2026-07-28 that needs a subscription, which MCPier opens when the server declares `tools.listChanged`
  (`subscribeToChanges`, `packages/core/src/upstream/client.ts`) [tested: `change-notices.test.ts`; walked].
- A subscription that ends is opened again after 1 s, doubling to 60 s, followed by one listing. One that is refused is not
  asked for again until the next connection. Neither costs the connection; both are in the server's log [tested:
  `change-notices.test.ts`].

## Since change 028

- MCPier reads what a server publishes through the MCP Skills extension: the list after it is ready, with every later listing
  of its tools, when the server says its resources changed, and when the list's `ttlMs` passes. A slow or failing list delays
  nothing and keeps the old one (`refreshSkills`, `packages/core/src/manager/runtime.ts`) [tested: `skills.test.ts`].
- Left out, with the reason on the Skills tab: entries the SDK refuses, `dynamic` ones, over 512 files or 16 MiB, a second one of the
  same name, and any that holds one of the server's secret values (`sortSkills`, `packages/core/src/skills/entries.ts`)
  [tested: `skills.test.ts`].
- A file is read only when asked for, and refused when its size, digest or frontmatter is not what is listed (after one new
  listing), or it holds a secret value [tested: `skills.test.ts`, `skills-gateway.test.ts`].
- The skills come from the account the tools come from. Only the server's own account is stored (`skill_cache`) and compared
  [code].
- Switches: `offerSkills: false` on a server entry, and `skillSwitches` by skill name; both apply at once and restart nothing.
  API: `GET|PATCH /api/servers/:name/skills`, `GET …/skills/:skill?file=` [tested: `skills-api.test.ts`,
  `skills-commands.test.ts`, `server-skills.test.tsx`].
- The Changes list covers skills (their files by digest) and instructions beside tools (`kind`) [tested:
  `tool-changes.test.ts`].

## Since change 031 (Linux)

- What a stdio server's launcher leaves running after it ends is stopped before the server counts as lost or is started
  again, and closing waits for it. Until then it stays tracked, so it does not outlive MCPier [tested:
  `connectors.test.ts`]. On Windows there is nothing to wait for.

## Problems found

| # | Problem | Status |
|---|---|---|
| 1 | Add server: a pasted command line is not split; empty fields not all flagged; no slug suggestion; Test connection disabled by the name (TR-020, TR-021) [observed] | fixed, change 005 |
| 2 | Paste JSON drops a clashing name with no rename or replace (TR-022) [observed] | fixed, change 005 |
| 3 | A missing command is shown as Crashed, retried 5 times, offered Restart (TR-023) [observed] | fixed, change 005 |
| 4 | Server detail repeats actions under different names (TR-031) [observed] | fixed, change 005 |
| 5 | A server on 2026-07-28 was not heard when its tools changed (TR-081) [tested] | fixed, change 035 |

## Questions

None open. SPEC.md is the statement of intent (owner, 2026-12-10); it does not describe accounts yet, so README.md and this review stand in for it until the owner updates SPEC.md (T-004).

## How to test it

Checklist: [00-smoke.md](checklists/00-smoke.md) rows S-03 to S-06. Tests: `packages/core/test/manager.test.ts`,
`connectors.test.ts`, `change-notices.test.ts`, `accounts.test.ts`, `server-replace.test.ts`, `icons.test.ts`,
`apps/web/test/add-server.test.tsx`, `server-detail.test.tsx`, `accounts.test.tsx`. Test data: the fixture servers
in `packages/test-fixtures` (stdio, stateless HTTP, legacy HTTP).

## Not yet checked

Walked by the smoke checklist on 2026-12-10 with the stdio fixture ([run](../runs/2026-12-10-smoke.md)) [observed]. Real servers through `npx`/`uvx`, HTTP servers and accounts not walked.

# Plan: Tell the owner when a server's tools change

**Status:** Merged (PR 44)
**Triage:** [TR-073](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `feature/tool-changes` from `main`
**EGM review:** plan 2026-12-26: 1 blocker, 18 major, 21 nit; 39 fixed, 0 contested, 1 escalated, 0 declined
**Agreed:** owner, 2026-12-26

The branch's first commit is documents only: the five specs approved on 2026-12-26, their intents, and the research
note.

## Detailed Implementation Plan

### Files that change

| File | Change |
|---|---|
| `packages/shared/src/changes.ts`, exported from `packages/shared/src/index.ts` | new: the types below, `CHANGES_API_PATHS`, `MarkSeenRequestSchema`, `changedFields`, `changesNotice` |
| `packages/shared/src/firewall.ts` | `revealHidden(text)` (step 2) |
| `packages/shared/src/config.ts` | `notifyChanges: z.boolean().optional()` in `serverCommon`; absent means notices are on |
| `packages/shared/src/servers.ts` | `ServerSummary.changes?: ChangeCounts`, absent when nothing is listed |
| `packages/core/src/store/database.ts` | migration 8 (step 1) |
| `packages/core/src/store/tool-changes.ts` | new: `ToolChanges` (steps 1 and 2) |
| `packages/core/src/store/index.ts` | exports it; `openGatewayStore` makes one beside the tool cache, absent without a database |
| `packages/core/src/meta/firewall.ts` | `scanDefinition(definition)` (step 2); the existing rules and functions stay as they are |
| `packages/core/src/manager/manager.ts` | option `toolChanges?`; records each listing of the server's own account; `changes`, `markChangesSeen`; `changes` in `summary`; forgets a removed server; a `changes` event (steps 2 and 3) |
| `packages/core/src/gateway/gateway.ts` | passes `ToolChanges` to the manager; `keepOnly` with the configured names before the manager's first `applyConfig` |
| `packages/core/src/gateway/events.ts` | a manager `changes` event publishes the existing `server_edited` event, as a new icon does |
| `packages/core/src/gateway/change-routes.ts`, registered in `packages/core/src/gateway/app.ts` | new: the two routes (step 3); they use only `services.manager` |
| `apps/cli/src/commands/changes.ts`, registered in `apps/cli/src/mcpier.ts` | new: `list`, `show`, `seen` (step 4) |
| `apps/web/src/lib/queries.ts` | `queryKeys.changes(name)` = `['changes', name]`; what live events refetch (step 5) |
| `apps/web/src/lib/changes.ts` | new: `useServerChanges`, `useMarkSeen`, `useNotifyChanges` |
| `apps/web/src/lib/line-diff.ts` | new: `changedLines` (step 5) |
| `apps/web/src/components/server-changes.tsx` | new: the Changes tab (step 5) |
| `apps/web/src/pages/server-detail.tsx` | the tab, with its count |
| `apps/web/src/components/notifications.tsx` | a **Tool changes** section with a line of its own (step 5) |
| `packages/test-fixtures/src/changing-server.ts`, `changing-server-main.ts`, `index.ts` | new: a server whose tools a test, or a JSON file, can change (step 1) |
| `packages/core/test/tool-changes.test.ts`, `tool-changes-gateway.test.ts`, `migration-8.test.ts` | new |
| `packages/core/test/migration-3.test.ts` to `migration-7.test.ts`, `usage.test.ts` | `SCHEMA_VERSION` is 8; `migration-7` calls `migrate(db, 7)` where it called `migrate(db)` and expected 7 |
| `packages/core/test/security-review.test.ts` | the two routes among those checked |
| `packages/shared/test/changes.test.ts`, `apps/cli/test/changes-commands.test.ts`, `apps/web/test/changes.test.tsx` | new |
| `apps/web/test/notifications.test.tsx` | the section, a silenced server, a changed firewall setting |
| `README.md`; `docs/system-review/01`, `03`, `05`, `10`; `docs/triage.md`; `docs/README.md`; `docs/handover.md`; this folder's `build.md` | brought up to date |

Migration 8: two tables, filled from the tool cache. No new dependency. Two new routes, both under `/api`.

The shared types:

```ts
type ChangeState = 'new' | 'gone' | 'changed' | 'back';
interface ToolDefinition {
  title?: string; description?: string; inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>; annotations?: Record<string, unknown>; card?: ToolUi;
}
interface ChangeWarning { rules: FirewallRule[]; passages: string[] }
interface ChangeEntry {
  name: string; state: ChangeState;
  foundAt: string; changedAt: string;      // ISO 8601; milliseconds in SQLite
  times: number;                           // listings in which it changed, its first appearance included
  before?: ToolDefinition;                 // the seen version; absent when there is none
  after?: ToolDefinition;                  // the latest; absent when the tool is not listed now
  between?: ToolDefinition;                // only for 'back'; absent when the tool was gone in between
  warning?: ChangeWarning;                 // about `after`
  earlierWarning?: { version: ToolDefinition; warning: ChangeWarning };
}
interface ChangeCounts { changed: number; added: number; removed: number; warned: number; silenced?: true }
interface ServerChangesResponse {
  server: string; revision: number; notify: boolean; available: boolean; entries: ChangeEntry[];
}
interface MarkSeenResponse { marked: { name: string; state: ChangeState }[]; left: number } // left: entries still listed
const CHANGES_API_PATHS: { list(server: string): string; seen(server: string): string };
function changedFields(a?: ToolDefinition, b?: ToolDefinition):
  { field: keyof ToolDefinition; before?: string; after?: string }[]; // schemas, hints and card as indented JSON
```

### Order of work

1. **Storing versions.**
   - *Tables.* `kind` is always `tool` here; change 028 adds others.

     ```sql
     CREATE TABLE IF NOT EXISTS seen_lists (
       server TEXT NOT NULL, kind TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
       PRIMARY KEY (server, kind));
     CREATE TABLE IF NOT EXISTS seen_versions (
       server TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL,
       seen TEXT, latest TEXT, between_version TEXT, warned_version TEXT, warning TEXT, state TEXT,
       times INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 0,
       found_at INTEGER, changed_at INTEGER,
       PRIMARY KEY (server, kind, name));
     ```

     A `seen_lists` row means the list has a starting point. The four versions are the tool's JSON as received, or null.
     `warning` is a `ChangeWarning` about `latest`. `state` is null when the tool is not listed as changed.
   - *Upgrade.* Read all rows of `tool_cache` with `.all()` before writing anything: better-sqlite3 refuses to write while it
     iterates. For each row, a `try` around the parsing alone; a row that is not a JSON array is skipped, and that server's
     next listing is then its starting point. Items that are not objects with a non-empty text `name` are skipped. Then a
     `seen_lists` row with revision 0, and each tool with `seen` and `latest` set to it, by `INSERT OR IGNORE`, so the
     first of two tools with one name counts. An error of the database itself is not caught, as in the other migrations.
   - *Comparing.* `definitionOf(tool)` gives the six fields of `ToolDefinition`; absent fields are left out, and `card` is
     `toolUiOf` (the link, and who may call the tool). `canonical(definition)` sorts object keys at every depth and removes
     spaces, tabs and line breaks around every string whose key is `title` or `description`, at every depth, hints
     included. Other characters stay, U+FEFF too, which `trim()` would remove. A value under those keys that is not a
     string is treated like any other. Order in arrays counts. It walks with a list of its own, not by recursion, so any
     definition `JSON.stringify` can send to a client can be compared. Two versions are equal when their canonical JSON
     is. Raw JSON is stored and compared this way each time, so a later change to these rules needs no migration.
   - *`record(server, tools): boolean`,* one transaction. Nameless items are skipped, and of two tools with one name the
     first counts, as when a tool is called.
     - No `seen_lists` row: every tool is stored as seen, nothing is scanned or listed, and the answer is false.
     - Otherwise it changes the row of each tool that has no row, or is not equal to its row's `latest`, or has a `latest`
       and is missing from this listing. A tool already gone is not counted again.
     - A changed row: `between_version` takes the old `latest`; `latest` the new one, or null; `times` goes up by one;
       `changed_at` is now; `found_at` is now if the row is new or its `state` was null, else kept. If the old `latest` had a
       `warning`, that old version goes into `warned_version`, else `warned_version` is kept. `warning` is then the scan of
       the new `latest`, or null.
     - `state`: `back` when `seen` and `latest` are equal or both null; `new` when only `seen` is null; `gone` when only
       `latest` is; else `changed`.
     - The new revision is one more than the highest in the server's `seen_lists` rows. It goes into this list's row and
       every changed row. With nothing changed it stays, and the answer is false.
     - It never throws: any error is logged at `warn` with the server's name, the transaction is undone, and the answer is
       false. It is called inside `refreshTools`, where an error would look like a failed listing.
   - *`list(server)`:* the revision and the raw entries. *`counts(server)`:* the raw counts, kept in memory because `summary`
     runs on every call; `record`, `markSeen`, `forget` and `keepOnly` clear them. Neither knows about settings.
   - *`markSeen(server, revision)`:* each row with a `state` and a revision up to that one gets `seen = latest`; `state`,
     `between_version`, `warned_version` and `warning` become null and `times` 0. A row whose `latest` is null is deleted. A
     row with a higher revision stays as it is, still compared with the old seen version.
   - *`forget(server)`* deletes that server's rows from both tables; *`keepOnly(names)`* those of every server not named.
   - *Fixture.* `startChangingServer({ tools, ttlMs? })` is stateless HTTP with `capabilities: { tools: {} }`. It sets both
     handlers on `McpServer.server`: `tools/list` answers the list last given to `setTools(tools)`, with `ttlMs`, and
     `tools/call` answers `ok`. `changing-server-main.ts --file <json> --port <n>` reads the list from the file at every
     listing, for the walk.
2. **Recording and warnings.**
   - *Where.* In `createRuntime`'s `tools` handler: save the cache, `record`, emit `tools` as today, then emit `changes` when
     `record` answered true. Every way of listing ends there: connecting, the server's `tools/list_changed` notification,
     expiry and Refresh tools. An account's connection has its own handler (`createAccountRuntime`), which does not record.
   - *Log.* One `info` line, `Tools changed`, with the server and how many tools this listing changed, added and removed;
     never a name or text from the server.
   - *Scan.* `scanDefinition` reads every string value and every property name of a definition, at any depth, each on its
     own, without recursion and without a limit on their number, through `scanText`. It answers the rules in
     `FIREWALL_RULES` order and up to 3 passages, or nothing. For a text with `hidden_text` the passages are the 120
     characters around the first invisible one, counted before `revealHidden` replaces them, and what tag characters
     spell, when they spell something; for any other rule, `scanText`'s excerpt of `stripHidden(text)`.
   - *`revealHidden`* writes each of these as `[U+200B]` with its own code, single ones too: U+E0000 to E007F, U+202A to 202E,
     U+2066 to 2069, U+200B, U+200C, U+200E, U+200F, U+2060 to 2064, U+FEFF and U+00AD. The joiner U+200D and variation
     selectors stay, because emoji use them. The firewall's own sets stay narrower: they decide what is a finding, this
     only what is shown.
   - *Settings* are applied by the manager at every read, never stored. With `firewall.mode` `off`, or the server in
     `trustedServers`, `warning` and `earlierWarning` are left out and `warned` is 0; the scan runs all the same, so turning
     the firewall on shows them. `silenced` is true when `notifyChanges` is false.
   - *Counts.* `changed` counts the states `changed` and `back`, `added` counts `new`, `removed` counts `gone`; `warned` counts
     entries with a warning on the latest or an earlier version.
   - *Removal.* `applyConfig` calls `forget` only for a server no longer in the configuration. An edited server keeps its
     rows, so a change that follows from the edit is listed.
3. **API,** in `change-routes.ts`. An unknown server answers 404, like the other server routes.
   - `GET /api/servers/:name/changes` is `ServerManager.changes(name)`: a `ServerChangesResponse`, newest change first, then by
     name. The versions are JSON objects in canonical form. `earlierWarning` is scanned again from `warned_version`.
     `revision` is 0 for a server that never listed its tools. Without a database, `available` is false and `entries` empty.
   - `POST /api/servers/:name/changes/seen` with `{ revision }`, a whole number of 0 or more, is
     `ServerManager.markChangesSeen(name, revision)`: a `MarkSeenResponse`, then the `changes` event when anything was marked.
     A bad body answers 400. Without a database: 409 `conflict`, "Tool changes are not recorded: mcpier.db could not be
     used."
   - The switch is the existing `PATCH /api/servers/:name`: `{ notifyChanges: false }` silences the server, and
     `{ notifyChanges: null }` removes the field, so notices are shown again. The server does not restart.
   - `changesNotice(server, counts)`: "github changed 3 tools and added 1, 1 with a warning". Parts with zero are left out;
     the first number is followed by "tool" or "tools"; three parts read "changed 1 tool, added 2 and removed 1".
4. **CLI.**
   - `changes list [--json]`: from `GET /api/servers`, one row for each server with something listed, silenced ones included:
     SERVER, CHANGED, ADDED, REMOVED, WARNINGS, NOTICES (`on` or `off`). With none: "No tool changes since you last looked."
     `--json` prints `{ servers: [{ name, changes }] }`.
   - `changes show <server> [--json]`: for each entry its name, state, when found, times changed and warning, then the whole
     old value (`- ` lines) and new value (`+ ` lines) of each of `changedFields`; for `back`, the table in step 5. Then an
     earlier version's warning. With no entries: "No tool changes since you last looked."
   - `changes seen <server> [--json]`: reads the list, marks its revision, and prints each name with its state, or "Nothing
     to mark for <server>."
   - Without a database all three print the 409 text above and exit 1; `list` learns it from `callLog.store` being `log` in
     `GET /api/status`.
   - Every text from a server goes through `revealHidden`, and then every other control character is printed as `[U+001B]`
     with its own code, a carriage return included. A line feed stays inside a value and is replaced in a name. `--json`
     relies on JSON's own escaping.
   - Help text says that turning a tool off is `mcpier tools disable <server__tool>`.
5. **Dashboard.**
   - *Tab.* **Changes** is the fourth tab, always there. Its count is `changed + added + removed` of the summary, not shown at
     zero. At its top: **Mark all as seen**, disabled when the list is empty, and the switch **Don't notify me about this
     server**, on when `notify` is false. Empty: "No changes since you last looked." When `available` is false it shows the 409
     text instead, and the button is disabled.
   - *Entry.* The tool's name, a badge (**Changed**, **New**, **Gone**, **Changed back**), when it was found, "changed 3 times"
     when `times` is over 1, and the warning with its rules in words (`FIREWALL_RULE_LABELS`) and its passages. **Turn off
     tool**, or "Turned off" with **Turn on tool** (`useToolToggle`), shows only when `after` is present; which of the two
     comes from the entry's `disabledTools`, not from `enabled`, which is false for every tool of a disabled server.
   - *Old and new.* One block for each of `changedFields`, in two columns from 768 px, headed **Old** and **New**; one column
     for a new or gone tool. `changedLines(old, new)` marks lines by their longest common subsequence, and marks none when
     the product of the line counts is over 4,000,000. Marked lines carry a colour and a `−` or `+`. All text goes through
     `revealHidden` and is drawn as text.
   - *Changed back,* here and in `changes show`:

     | Case | Shown |
     |---|---|
     | `before` and `between` | the two side by side, headed **Seen** and **In between** |
     | `before`, no `between` | "This tool was gone for a while and is back unchanged." |
     | no `before` | `between` alone, with "This tool was added and removed again." |

   - *Earlier warning,* under the entry: "An earlier version had a warning", its rules and passages, and that version in one
     column.
   - *Marking* sends the revision of the list on screen. Marking and the switch refetch `changes(name)`, `server(name)` and
     `servers` when they succeed, as `useToolToggle` does.
   - *Drawer.* Section **Tool changes**: for each server with `changes` that is not silenced, its icon, `changesNotice` in full
     (it wraps) and a link **See changes** to `/servers/<name>?tab=changes`. Each counts as one in the bell.
   - *Live.* `server_added`, `server_edited` and `server_removed` also refetch `changes(name)`; `settings_changed` also
     refetches `servers`, `['server']` and `['changes']`, because the firewall setting decides which warnings show.
6. **Docs and `build.md`,** then the full checks and the walk.

Each step ends with the type check, lint and the tests of its area passing.

### Risks

- **The migration fails and the call log is set aside as damaged:** only parsing can go wrong on ordinary data, and each row
  has its own `try`. Tests cover a row that is not JSON, one that is not an array, a tool without a name and two with one
  name, and check that the rows exist.
- **False notices on upgrade or restart:** the same tools listed again by the real connector are compared in AC-4's test.
- **A server that lists other tools now and then,** for example fewer while it is starting, fills its list. The spec accepts
  this; the switch silences it.
- **A hostile server fills the database:** each tool holds at most four versions, and a tool that is gone is deleted when
  marked. New names at every listing do add rows until then; the tool cache has the same exposure for one list.
- **A slow scan holds the gateway:** it runs only on versions that changed, and the rules are linear (change 026). A test
  records a 1 MB schema within 5 seconds.
- **Recording breaks a listing:** `record` never throws. A test lists a schema nested 10,000 deep, and the tools are still
  found and the next expiry still set.
- **Text from a hostile server reaches the dashboard and the terminal:** it is drawn as text, under a policy that forbids
  inline scripts, and the CLI replaces control characters.

Riskiest step: 1, because it changes the database every installation opens.

### Proof

| Criterion | Shown by |
|---|---|
| AC-1 | `tool-changes-gateway`: each of the six fields in turn, `call_tool` working after each |
| AC-2 | `tool-changes-gateway`, `changes-commands`, `changes.test.tsx`: marked, notice gone, next change listed; also a gone tool after two more listings |
| AC-3 | `tool-changes`: key order at each depth and outer blank space; an array in another order is listed, and U+FEFF at the edge too |
| AC-4 | `migration-8`: a version-7 database with a tool cache; damaged rows; `tool-changes-gateway`: the first listing after the upgrade lists nothing, a later change is listed |
| AC-5 | `tool-changes-gateway`: changed while the gateway is stopped; under a running one, found by expiry (`minTtlRefreshMs` shortened), by Refresh, and by the server's notification (the stdio fixture's `change_tools`) |
| AC-6 | `tool-changes`: marked with the older revision, the entry stays |
| AC-7 | `tool-changes`: `back` with the version in between; also gone and back, and new and gone; `changes.test.tsx` and `changes-commands`: each row of the table |
| AC-8 | `tool-changes-gateway`, `notifications.test.tsx`: silenced at once; the tab still fills; no restart |
| AC-9 | `tool-changes`: an injection in a nested schema description and in a property name, tag characters, zero-width characters, both in one text; `off` and a trusted server, switched while listed; `changes.test.tsx`: the passage shown |
| AC-10 | `tool-changes-gateway`, with `startOAuthWorld` and the header account of `debug-run-behaviour.test.ts` |
| AC-11 | `tool-changes-gateway`: one tool renamed; both named, the new one called |
| AC-12 | `notifications.test.tsx`: one line with the text; walk at 1024 px |

Also tested: a removed server added again starts afresh, its counts too; an edited server keeps its rows; a tool the owner
turned off is listed; `list_servers` and `search_tools` answers do not mention changes; API, tab and CLI without a
database; `changesNotice` for each combination; `revealHidden` for each group and a joined emoji; `changes show` with an
escape sequence and a carriage return.

Commands: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `node scripts/check-docs.mjs`.

Hands-on, on a guarded test gateway (temporary `MCPIER_HOME`, port 47811, `changing-server-main.js`, the built-in
browser at 1024 px): change three tools and add one in the file, one with an injection; press Refresh tools; read the
notice and the entries; turn a tool off and on; mark as seen; change one back; silence the server and change again;
`mcpier changes list`, `show` and `seen`; remove the server. Then start 2.5.0 from npm in a temporary folder with that
fixture, stop it, start this build on the same folder, and see an empty list.

### Rejected alternatives

- **Keep only a hash of the seen version:** smaller, but old and new could not be shown.
- **Compare in the dashboard from the tool cache:** changes while no page is open would be lost.
- **Hold versions in `config.json`:** the owner edits that file and backups carry it; definitions can be large.
- **A `changes_changed` event:** `server_edited` already refetches what shows the counts, and icons use it the same way.
- **Mark entries one by one:** the spec asks for the whole list; one revision number is enough for that.
- **A diff library:** a new dependency for about 40 lines of code.

## Decided while building

- `comparisonOf` in `packages/shared/src/changes.ts` decides what an entry shows, so the tab and `changes show` cannot differ.
- A text with several findings shows one passage besides those for hidden characters: the first `scanText` reports. All its
  rules are named, and the whole new text is right below.
- The gateway test of a failing comparison makes the comparison itself throw; `tool-changes.test.ts` covers the deep schema.
- `changes show` explains `- old, + new` only where an entry has both.

After the review and the verification of the finished code:

- **What is kept** is the compared parts only, not the tool as received (`store/tool-versions.ts`, shared with migration 8).
  One tool whose unrelated data JSON cannot write would otherwise stop the comparison of all of them. A part nested over
  1,000 levels is kept as a fingerprint: a change inside it is still listed, but not shown.
- **Two tools with one name** are one entry with **Also listed under this name**, instead of "the first counts": search
  shows the model both.
- **Tools that came and went unseen:** the newest 100 for each server are kept. A listing is compared without reading the
  versions that are only shown.
- **Rules** also read the text without its invisible characters, and the tool's name. One such character is still no
  finding, but no longer splits a phrase the rules know.
- **What is shown** of one part is at most 50,000 characters, from a little before the first difference; JSON nested over 100
  levels is on one line. `revealHidden` writes control characters out too, so the tab and the CLI show the same, a carriage
  return included, and `--json` escapes what JSON leaves.
- The message after turning a tool on or off (`lib/tool-toggle.ts`) writes hidden characters out as well.

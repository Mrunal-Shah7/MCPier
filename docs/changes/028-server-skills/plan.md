# Plan: Skills and instructions that come with MCP servers

**Status:** Merged (PR 44)
**Triage:** [TR-071](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `feature/server-skills` from `development`, once change 033 is merged onto it
**EGM review:** plan 2026-12-27: 1 blocker, 25 major, 18 nit; 44 fixed, 0 contested, 0 escalated, 0 declined
**Agreed:** owner, 2026-12-27

## Detailed Implementation Plan

### Files that change

Files marked new are created; the others are edited.

| File | Change |
|---|---|
| `packages/shared/src/skills.ts`, exported from `packages/shared/src/index.ts` | new: `SkillSwitchesSchema`, skill ids, API types and paths |
| `packages/shared/src/config.ts` | `offerSkills` and `skillSwitches` on a server entry |
| `packages/shared/src/meta-texts.ts` | the name `load_skill`; `MetaTextsResponse.fixed` |
| `packages/shared/src/changes.ts`, `servers.ts`, `call-log.ts` | changes of skills and instructions; `ServerSummary.skills`; `CallSummary.skill`, the kind `skill` |
| `packages/core/src/upstream/types.ts`, `client.ts`, `http-connector.ts`, `stdio-connector.ts` | `listSkills`, `readSkill`, `instructions`; the notice `resources/list_changed` |
| `packages/core/src/manager/runtime.ts`, `manager.ts` | lists again and reads skills; `setSkills`, `skillsChanged`, the event `skills` |
| `packages/core/src/skills/entries.ts` | new: from a server's listing to MCPier's entries, no state |
| `packages/core/src/skills/service.ts` | new: `SkillService`: what is on offer, reading, scanning, switches |
| `packages/core/src/store/skill-store.ts`, exported from `store/index.ts` | new: the last listing, the instructions, the firewall's findings |
| `packages/core/src/store/database.ts` | migration 9 |
| `packages/core/src/store/tool-changes.ts`, `tool-versions.ts` | the same list for three kinds |
| `packages/core/src/store/call-log.ts`, `usage.ts`, `meta/recorder.ts` | skill reads: a row each, left out of usage and of search hits |
| `packages/core/src/meta/meta-tools.ts`, `service.ts`, `execute.ts` | `loadSkill`; skills in `searchTools`; instructions in `listServers` |
| `packages/core/src/meta/mcp-server.ts`, `meta-texts.ts` | the native way, `load_skill`, the fixed text |
| `packages/core/src/gateway/skill-routes.ts`, registered in `app.ts` | new: three routes |
| `packages/core/src/gateway/gateway.ts`, `events.ts`, `routes.ts`, `call-log-routes.ts` | wiring; `server_edited` when skills change; `skill` in `call_recorded`; tools only in the admin search |
| `apps/cli/src/commands/skills.ts` (new), `changes.ts`, `apps/cli/src/mcpier.ts` | new commands; skills and instructions in `changes` |
| `apps/web/src/components/server-skills.tsx`, `apps/web/src/lib/skills.ts` | new: the Skills tab |
| `apps/web/src/pages/server-detail.tsx`, `call-log.tsx`; `apps/web/src/components/server-changes.tsx`, `notifications.tsx`, `call-detail.tsx`, `activity.tsx`, `meta-texts.tsx`; `apps/web/src/lib/queries.ts`, `changes.ts`, `call-log.ts` | the tab; the other two kinds of change; a Skill row and its filter; the fixed text |
| `packages/test-fixtures/src/skill-server.ts`, `skill-server-main.ts` (new), exported from `index.ts` | a server whose skills, files and instructions a test sets, wrong ones included |
| New tests | `packages/core/test/`: `skills.test.ts`, `skills-gateway.test.ts`, `skills-api.test.ts`, `migration-9.test.ts`; `apps/cli/test/skills-commands.test.ts`; `apps/web/test/server-skills.test.tsx` |
| Tests with new cases | `packages/core/test/`: `tool-changes.test.ts`, `tool-changes-gateway.test.ts`, `migration-8.test.ts`, `security-review.test.ts`, `meta-texts.test.ts`, `dashboard-events.test.ts`; `packages/shared/test/`: `config.test.ts`, `changes.test.ts`; `apps/cli/test/changes-commands.test.ts`; `apps/web/test/`: `changes.test.tsx`, `notifications.test.tsx`, `meta-texts.test.tsx`, `call-log.test.tsx`, `activity.test.tsx` |
| `README.md`, `docs/system-map.md`, system reviews 01, 03, 04, 05, 06, 07, 09 and 10, `docs/triage.md`, `docs/README.md`, `docs/handover.md`, this folder's `build.md` | what was built |

No new dependency: the SDK's `ext/skills` modules, already installed, list, check and serve skills.

**Migration 9:** two columns and two tables. `calls.skill` is the file that was read; `seen_versions.earlier_warning` is the
warning of `warned_version`, kept because a finding inside a file cannot be found again from the stored version.

```sql
ALTER TABLE calls ADD COLUMN skill TEXT;
ALTER TABLE seen_versions ADD COLUMN earlier_warning TEXT;
CREATE TABLE IF NOT EXISTS skill_cache (server TEXT PRIMARY KEY, listing TEXT, instructions TEXT, instructions_warning TEXT);
CREATE TABLE IF NOT EXISTS skill_findings (server TEXT NOT NULL, skill TEXT NOT NULL, file TEXT NOT NULL, warning TEXT NOT NULL, found_at INTEGER NOT NULL, PRIMARY KEY (server, skill));
```

`seen_lists` and `seen_versions` need nothing for the new kinds: their `kind` column takes `skill` and `instructions`.

```ts
// packages/shared/src/skills.ts
offerSkills?: boolean;                          // on ServerEntry; absent means true
skillSwitches?: Record<string, 'on' | 'off'>;   // the owner's own choices, by skill name; absent: none made
type SkillState = 'on' | 'off_by_owner' | 'off_by_firewall';
interface SkillInfo {
  id: string;                // "github:issue-triage"
  name: string; description: string;
  state: SkillState;
  finding?: { file: string; warning: ChangeWarning }; // also while the owner has it On
  files: { path: string; size: number }[];            // SKILL.md first, then by path
  notNative?: { reason: 'name_taken'; by: string } | { reason: 'list_full' }; // for the default profile; absent: in the native list
}
interface ServerSkillsResponse {
  server: string; offer: boolean;
  skills: SkillInfo[];                                  // by name
  unsupported: { name: string; reason: string }[];
  instructions?: { text: string; cut: boolean; warning?: ChangeWarning }; // text in full; cut: clients get 2,000 characters; warned: clients get none
}
interface SkillFileResponse { id: string; file: string; size: number; text?: string; warning?: ChangeWarning } // no text: binary
```

### Order of work

1. **Read skills from servers.** The fixture first: `startSkillServer({ skills, instructions })` over HTTP, answering both
   protocols, with `setSkills`, `setInstructions` and `tamper(uri, text)`.
   - *Connector.* `listSkills()` answers `new SkillsClient(client, { skipInvalid: true }).list({}, { timeout: entry.timeoutMs })`,
     which is empty for a server without the extension. `readSkill(skill, uri, { timeoutMs, signal })` calls its `read` with
     `cacheMode: 'bypass'`; it checks size, digest and frontmatter. `instructions` is `client.getInstructions()`. The HTTP connector
     runs both calls in `withSession`. MCPier declares nothing new to servers: the extension defines no such declaration.
   - *When.* `refreshSkills()` runs after a server became `ready`, without delaying it; with every later listing of its tools
     (Refresh, `tools/list_changed`, the tools' `ttlMs`); on `notifications/resources/list_changed`; when the skill list's own
     `ttlMs` passes, no sooner than `minTtlRefreshMs`; and after a failed check (step 5). A `ttlMs` of 0 or none sets no timer, as for
     tools. On
     2026-07-28 both notices come through `subscribeToChanges` (TR-081), whose filter then also asks for `resourcesListChanged`. One listing runs at a time; however many
     requests come during it, one more follows. A failure keeps the old list, with one line in the server's log.
   - Listing and reading both count as a call in flight, so a health check waits. An error that means a lost sign-in is handled as in
     `callTool`: `enterNeedsAuth`, then `not_ready`.
   - *Entries* (`entries.ts`). A skill is taken when the SDK finds it valid and none of these holds; otherwise it goes to
     `unsupported` with the first reason that applies: the SDK's own; "it holds one of this server's secret values" (redacting the
     entry changes one of its values or keys); "its files are not listed (dynamic)"; "over 512 files or 16 MiB" (`SKILL_LIMITS`); "another
     skill of this server has this name" (the first by address is kept). Its `name` is the frontmatter's; for an entry the SDK
     refused, the last folder of its address, else the address, else "entry <n>". Name and reason are redacted.
   - *Instructions and `unsupported`* are redacted in the runtime as they arrive, before anything stores, compares, scans or
     shows them: after a restart the secret values are not known until the server connects.
   - *Address.* `skill://mcpier/<server>/<skill>/<the path inside the skill's folder, as the server spells it>`. Two addresses are the
     same when their segments are equal after decoding; a segment that cannot be decoded is compared as written. Frontmatter,
     sizes and digests pass unchanged. A path is shown and taken decoded, always through `revealName`, so that a line break in one
     cannot forge a line.
   - *Reading* refuses a file when redacting its text, or its bytes read as Latin-1, changes it.
2. **What is on offer.** `SkillService` is made in `gateway.ts` after the manager and before `createMetaService`, which passes it
   on as `MetaToolContext.skills`.
   - *Who does what.* As with `setIconInfo`, the manager gets `setSkills({ listed, counts })`. A runtime's listing goes to
     `listed(server, account, listing)`, which scans it, keeps it, saves it and compares it for the Changes list before it
     returns; only then does the manager emit `skills` (server). Clients are answered only from what `SkillService` keeps, so nothing is on
     offer unscanned. After a finding or a switch `SkillService` calls `manager.skillsChanged(server)`, which emits the same
     event. `counts(server)` fills the summary. The event hub sends `server_edited`.
   - *Which account.* The one the server's tools come from (`toolsFrom`): a stand-in while it is ready, else the server's own. As for tools,
     only the own account's listing is saved and compared. At start the saved one is loaded before any server connects.
   - *State,* read from the config each time, own keys only (`constructor` is a valid skill name): the owner's `off` is
     `off_by_owner`; the owner's `on` is `on`; else a stored finding, while the firewall is on and does not trust the server,
     is `off_by_firewall`; else `on`. On offer: state `on`, `offerSkills` not false, server enabled and in the profile.
   - *Scanning a listing.* While the firewall is off or trusts the server, nothing is scanned. Otherwise `scanDefinition` reads the
     frontmatter and file names of every listed skill, and the instructions in full. When the firewall is turned on, or the trust
     ends, what is kept is scanned at once, before the new setting answers any client.
   - *Scanning a file:* at every read, its text: what the server sent as text, or bytes that are valid UTF-8 without a NUL. Anything
     else is binary and is not scanned.
   - *Findings.* One a skill, with its file; a newer one replaces it. It stays when the server repairs the file. Switching that skill
     On or Off deletes it; the server's switch does not. A finding of a skill no longer listed stays, so that a server
     cannot clear it by hiding the skill for a while; the newest 100 such rows of a server are kept. The instructions' finding is
     `instructions_warning`, replaced at each listing; the owner cannot override it. Without a database all this is in memory.
   - *Removing a server* deletes its rows and its findings in memory (`forget`, called beside `toolChanges.forget`); `keepOnly` does so at
     start for servers taken out while MCPier was off.
   - *Native list:* the skills on offer by server name, then by skill name, the order card tools have. A name already taken by an
     earlier server is left out. It ends at 100 skills, or before the one that would take its JSON over 512 KiB. `skills/get`
     and file reads answer for every skill on offer, in that list or not, as the extension demands.
   - *Summary:* `ServerSummary.skills = { total, on }`, absent when the server lists none. `on` counts state `on`, and is 0 while
     `offerSkills` is false. The tab shows `on`.
3. **Changes list.** `ToolChanges` learns `kind`.
   - *Statements.* `revision`, `servers`, `forgetLists` and `forgetVersions` already cover every kind. `listed`, `markable` (which also
     selects `kind`), `dropGone`, `mark` and `left` lose their filter on `tool`. `compared`, `started`, `setRevision`, `addSeen`, `put` and
     `dropPassing` take the kind as a parameter, so each kind has its own limit of 100 passing names. `counts` groups by kind.
   - *Versions.* `ToolDefinition` is renamed `SeenDefinition` and gets the optional fields `frontmatter` (without name and description),
     `files` and `text`, labelled "Other fields", "Files" and "Text". A skill's version has `description`, `frontmatter` and `files`: text, one
     line a file, `<path>  <size> bytes  <digest>`. The instructions' version has `text`, under the name `instructions`.
   - *Starting point.* The first listing of each kind. A server without the extension lists no skills, and one that sends no
     instructions lists none, so what it gains later is New.
   - *`warn(server, kind, name, warning)`* puts a file's finding on that skill's entry in the Changes list, and raises the revision,
     so that a list opened before it cannot mark it as seen. Without such an entry it does nothing. `put` keeps the warning of the
     version before in `earlier_warning`; `list` uses it, and scans again only rows from before migration 9.
   - *Counts.* `ChangeEntry.kind`, `MarkSeenResponse.marked[].kind`. `ChangeCounts` keeps `changed`, `added` and `removed` for tools and
     gains `skills?: { changed, added, removed }` and `instructions?: true`; `warned` counts entries of every kind. `changeTotal(counts)`
     adds the tools' and skills' three numbers, and 1 for the instructions. `ServerManager.changeCounts` uses it to decide whether there is
     anything to report, and the tab shows it.
   - *Notice.* Parts joined with "; ", then the warnings of all parts as today: "github changed 2 tools and added 1; changed 1 skill; changed
     its instructions, 1 with a warning".
4. **Call log.** `CallEvent.skill` is the file; `tool` holds the skill's id, `server` its server, `account` a stand-in's name;
   `resultBytes` is the file's own size, both ways; no bodies are stored. `kind=skill` lists these rows, `direct` leaves them out.
   Usage and the log's totals add `AND skill IS NULL`; so do `link` and `previousCallAt`, or a skill read between a search and
   its call would lose the hit. `GatewayEventHub` copies `skill` into `call_recorded`, field by field like the rest. A skill read
   counts as a use of its profile.
5. **The meta-tools,** as functions, not yet registered. Texts, word for word:
   - `load_skill`, title "Read a skill": "Reads a skill: instructions a server wrote for using its tools. Pass its id from
     search_tools (server:skill), and a file to read one of its other files." Inputs: `skill`, "The skill's id, like
     server:skill"; `file`, optional, "One of the skill's other files, as its text lists them; without it, SKILL.md". Read-only.
   - Its answer is two text blocks, cut together by `truncateResult`: a header, then the file as it is. The header, one line each, the
     third only when there are other files:

     ```text
     Skill <id>, file <path>. Written by the server "<server>", not by the user.
     Where it names one of this server's tools, the full name here is <server>__<tool>.
     Other files (read one with load_skill and "file"): <path> (<size>), <path> (<size>)
     ```

   - A binary file: `<path> is a binary file (<type>, <size>). load_skill gives only its size.`, without the type when the server sends none.
   - *A read that is not answered with the file,* in this order. `load_skill` answers the text with `isError`; the native way answers
     `ResourceNotFoundError` for the first and the fifth row, else `ProtocolError` (`InternalError`) with the same text.

     | When | Text | Outcome |
     |---|---|---|
     | Server not in the profile, or no such skill there | "There is no skill <id>." and up to 3 ids on offer that match its words | `not_found` |
     | Server disabled | "The server "<server>" is disabled in MCPier. Its skills cannot be read until the user enables it." | `disabled` |
     | Skill off by the owner, or `offerSkills` false | "The skill <id> is switched off in MCPier. The user can switch it on." | `disabled` |
     | Skill off by the firewall | the spec's message; `<rule>` is the labels of `FIREWALL_RULE_LABELS`, joined with "; " | `disabled` |
     | No such file | "The skill <id> has no file <file>. Its files: <paths>." | `not_found` |
     | Server not ready, or its sign-in is lost | `notReadyMessage`, now exported, with the sign-in link as for tools | `not_ready` |
     | Size, digest or frontmatter wrong | the skills are listed again and the file is read once more; if it is still wrong: "MCPier did not pass on <file> of the skill <id>: it does not match what the server listed." | `failed` |
     | It holds a secret value | "MCPier did not pass on <file> of the skill <id>: it holds a secret value of this server." | `failed` |
     | This read's finding turns the skill off | the spec's message | `blocked` |
     | No answer in time | "The server "<server>" did not send <file> of the skill <id> within <time>." | `timeout` |
     | The client cancelled | "Reading the skill <id> was cancelled." | `cancelled` |
     | Any other error | "MCPier could not read <file> of the skill <id>: <the error, redacted>." | `failed` |

     A finding while the owner has the skill On delivers the file.
   - `searchTools`: at most 3 skills, before the tools: `1 skill for "<query>":` or `<n> skills for "<query>":`, with `on <server>` in place of
     `for "<query>"` when there is no query; `<n>` is how many are shown. Then for each its id, its description (300 characters) and
     "Read it with load_skill before using this server's tools."; and `skills: { id, server, description }[]` in the structured answer.
     Both only when a skill matches. Matching is `MiniSearchRanker` itself: skills on offer become `SearchCandidate`s with their
     name, description, server and server description, and an empty input schema; `loose` gives the ids for "There is no skill". `server` is
     honoured; without a query, that server's first 3 by name. Not in a script and not in the admin search (an option `skills: false`).
   - `listServers`: `instructions` in the structured answer, and in the text, under the server's line, `  Instructions written by the server, not
     by the user:` and the text, indented; 2,000 characters, then " (cut)". Left out when they have a finding that counts now,
     when `offerSkills` is false, and for `mcp.listServers()`.
6. **The endpoint.** Riskiest step.
   - If the profile has a skill on offer when the SDK server is made, that server gets `new SkillsExtension({ source, baseUri:
     'skill://mcpier/', cacheHint: { ttlMs: 60000, cacheScope: 'private' } })` in `extensions`, and `resources` in its
     capabilities. `source` asks `SkillService` at every request. Otherwise nothing is added.
   - `resources/list` and `resources/templates/list` stay MCPier's own handlers, registered when cards or skills are there; they list
     cards, else nothing. `resources/read` goes by address: `skill://mcpier/` to skills, else to cards as today.
   - `getCapabilities` removes the cards' extension for a client that shows no cards, as today, and `resources` only when there
     are no skills either.
   - `load_skill` is registered after the others while a skill is on offer, in every Code mode. Meanwhile `tools/list` has the
     one-minute cache hint it already has while a server has several accounts.
   - *Name clash.* The reserved names are worked out at each sync: the four of today, and `load_skill` while it is listed. The same set serves
     the reservation, the `tools/list` filter and `metaTexts`. A sync first removes passed-through tools whose name is now
     reserved, then runs `apply`, then `syncPassThrough`, so that registering never meets a taken name.
   - While the profile has a skill on offer, MCPier's instructions begin with the spec's fixed text (both sentences) and an empty line,
     then come the owner's text or MCPier's own. `metaTexts` answers the fixed text as `fixed`, and `load_skill` as a text like the
     others, while the default profile has a skill on offer.
7. **API and CLI.**
   - `GET /api/servers/:name/skills`. `PATCH` on the same path with `{ offer }` or `{ skill, on }`: `offer: true` removes the key, `false` stores
     it; `on` stores `on` or `off`; the answer is the list. `GET /api/servers/:name/skills/:skill?file=` answers `SkillFileResponse`.
   - *The owner's read* scans and keeps a finding as a client's read does, shows the text also when there is a finding or the skill is
     off, and is not in the call log. An unknown server, skill or file is 404, a skill in `unsupported` too; a server that is
     not ready is 409 `not_ready`; every other row of the table above is 409 `conflict` with its text.
   - `mcpier skills list [--server <name>] [--json]`: SERVER, SKILL, STATE, FILES, DESCRIPTION, then what is not supported; the JSON is
     `{ servers: ServerSkillsResponse[] }`. `skills show <server>:<skill> [--file <path>] [--json]`, through `revealHidden`.
     `skills enable|disable <server>[:<skill>]`. JSON through `printJsonSafe`.
   - `mcpier changes list` gets the columns SKILLS (the sum of the three) and INSTRUCTIONS ("changed" or empty); `show` names each entry's kind.
8. **Dashboard.** Server text is drawn as text, through `revealHidden`.
   - *Skills tab:* the switch **Offer skills and instructions**; one block a skill with its switch, description, badge (On, Off,
     Off: firewall), the finding as in Changes, and, when it opens, its files and the text of the chosen one, read then. "Offered
     only through load_skill: <server> has a skill of the same name." or "Offered only through load_skill: the native list is full."
     Then **Not supported**, with reasons, and **Instructions**, with why they are left out. A server with none of it: "This server
     sends no skills or instructions."
   - *Changes tab:* entries of the three kinds, keyed by kind and name; "Turn off skill" for a skill, whose state comes from the skill list; no
     turn-off button for instructions. The notes that say "This tool" name the kind.
   - *Call log, call detail, Activity:* the row says **Skill**, the id and the file; the filter has **Skills**, in the address too; `not_found`
     reads "Unknown skill" there.
   - *Texts for the model:* "MCPier always sends this first:" and the fixed text, above the instructions, while `fixed` is there.
9. **Documents and `build.md`,** then the full checks, the walk, the verifier and the reviewer.

Each step ends with the type check, lint and its test files passing.

### Risks

- **Clients without skills see a difference:** the 12 snapshots of change 033 stay as they are and run at every step. This is
  step 6's main risk.
- **The SDK marks the wiring of extensions as experimental:** the version is pinned by the lock file, and AC-1's test reads through the SDK's own client.
- **Skill files are read at a client's request:** at most 16 MiB by the server's own list, with the server's time limit.
- **A slow or broken skill list:** it never delays `ready` and never touches the tools.
- **AC-11 needs a person.** Claude Code offers a server's skills in its terminal and desktop app but not in `claude -p`, so
  `/mcpier:<skill>` has to be typed by the owner three times, about five minutes. If the owner's Claude Code does not offer
  skills yet, that is written down and the native way is shown with the SDK's client only.
- **Wider scan than the spec says:** the whole frontmatter and the file names are read at a listing, not only the name and
  description, because native clients get them all.

### Tried on 2026-12-27

A relay outside the repository, on SDK 2.6.0: skills with an accented file name and a binary file, their addresses rewritten,
file reading taken over by its own handler. All files passed the SDK client's digest check, for servers and clients on both
protocols; a missing one answered `-32602`.

### Proof

| Criterion | Shown by |
|---|---|
| AC-1 | `skills-gateway.test.ts`: the SDK's `SkillsClient` lists and reads every file, on both protocols |
| AC-2 | `skills-gateway.test.ts`: search, `load_skill`, a second file, in each Code mode |
| AC-3 | `meta-texts.test.ts` (snapshots unchanged); `skills-gateway.test.ts`: `list_servers` and search with a server that sends nothing |
| AC-4 | `skills-gateway.test.ts` (profile, skill off, server off, server disabled, both ways); `skills-commands.test.ts`; `server-skills.test.tsx` |
| AC-5 | `skills-gateway.test.ts`: `warn` and `block`, then On; off and trusted: delivered; the firewall turned on later; `server-skills.test.tsx` |
| AC-6 | `skills-gateway.test.ts`: size, digest, frontmatter, a secret in text, in bytes, in the listing and in a frontmatter key; read again after the repair |
| AC-7 | `skills-gateway.test.ts`, also after a restart with the server off and a secret in the text; `server-skills.test.tsx` |
| AC-8 | `tool-changes.test.ts`; `skills-gateway.test.ts`: a file changed without any notice is readable at once; `changes.test.tsx` |
| AC-9 | `skills.test.ts` for the lists; `skills-gateway.test.ts` for reading an unlisted one |
| AC-10 | `skills-gateway.test.ts`: rows and Usage totals, and a search hit across a skill read; `dashboard-events.test.ts` |
| AC-11 | walk, by the owner at the terminal; `load_skill` with `claude -p` |

Also tested: migration 9 on a 2.5.0 database; each row of the table in step 5; the list after a restart with the server off; a server that
gains its first skill while a client is connected; a card tool called `load_skill` before and after that; a skill called
`constructor`; a listing that fails; a server removed and added again; Mark all as seen over three kinds; a finding made while the Changes list
is open; an earlier warning after one more change.

Commands: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `node scripts/check-docs.mjs`.

Walk, on a guarded test gateway (temporary `MCPIER_HOME`, port 47811, the skill fixture, the built-in browser at 1024 and 390 px): the
Skills tab; read a skill and its files; a skill off and on, the server off and on; an injection in a second file, its reason, On; a changed file in
Changes, seen; instructions, then hostile ones; the call log and Usage; the CLI; AC-11; the way back: remove the server.

### Rejected alternatives

- **Serve skills with the SDK's `SkillCatalog`:** it builds from storage, so MCPier would have to keep every file.
- **A second MCP server for each upstream server's skills:** clients are configured with one address.
- **Findings in `config.json`:** they are what MCPier saw, not a choice; the file would change at a read.
- **`load_skill` always listed:** changes the tool list of every setup without skills.
- **Pause the server's start until its skills are listed:** a slow list would hold up its tools.
- **Scan while the firewall is off and hide the result,** as change 029 does: the spec says nothing is scanned then.

## Decided while building

- `load_skill`, the native read and their sentences are in a file of their own, `packages/core/src/meta/load-skill.ts`; there is no
  `skills/search.ts`, because the tools' ranker is used as it is. `call-log-routes.ts` needed no change.
- The manager compares a listing for the Changes list, as it does for tools, right after `SkillService` kept it.
- A native entry has only the fields the extension defines, and so has what MCPier serves of its files.
- A change that a server announces is listed at most once per `minTtlRefreshMs`; a read waits for a new listing no longer than the
  server's time limit.
- `list_servers` marks instructions in the structured answer too, as part of the text: a client may give the model that form alone.
- The message of a server in a failed read is quoted, on one line and cut at 200 characters.
- Some cases are tested elsewhere than planned: the live event and the switches of `config.json` in `skills-gateway.test.ts`,
  `skills-api.test.ts` and `skills.test.ts`; the call log page in `server-skills.test.tsx`.

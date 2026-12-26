# Plan: See and edit what MCPier's own tools tell the model

**Status:** Draft
**Triage:** [TR-078](../../triage.md), with [TR-080](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `feature/meta-tool-texts` from `development`
**EGM review:** not run

## Detailed Implementation Plan

### Files that change

| File | Change |
|---|---|
| `packages/shared/src/meta-texts.ts`, exported from `packages/shared/src/index.ts` | new: the names, the limit, `MetaDescriptionsSchema`, the types below |
| `packages/shared/src/config.ts` | `metaDescriptions: MetaDescriptionsSchema.optional()` in `SettingsSchema` |
| `packages/shared/src/dashboard-api.ts` | `DASHBOARD_API_PATHS.metaTexts`: `/api/meta-texts` |
| `packages/shared/src/backup.ts` | `BackupPreview.metaTexts?: { name: string; text?: string }[]` |
| `packages/core/src/meta/meta-texts.ts`, exported from `packages/core/src/index.ts` | new: every text MCPier has, moved word for word from `mcp-server.ts`, and `ownText`, `textInUse` (step 1) |
| `packages/core/src/meta/mcp-server.ts` | reads its texts there; brings open sessions in line; `metaTexts` (steps 2 and 3) |
| `packages/core/src/gateway/meta-text-routes.ts`, registered in `packages/core/src/gateway/app.ts` | new: `GET /api/meta-texts` (step 3) |
| `packages/core/src/gateway/dashboard-routes.ts` | `PATCH /api/settings` merges `metaDescriptions` text by text (step 3) |
| `packages/core/src/backup/service.ts` | the preview's `metaTexts` (step 4) |
| `apps/cli/src/commands/settings.ts`, `apps/cli/src/commands/backup.ts` | setting and restoring a text; the preview (step 5) |
| `apps/web/src/components/meta-texts.tsx` | new: the panel (step 6) |
| `apps/web/src/pages/settings.tsx` | shows it under Code mode |
| `apps/web/src/lib/queries.ts` | `queryKeys.metaTexts`, `useMetaTexts`; what live events refetch (step 6) |
| `apps/web/src/components/backup.tsx` | the texts a restore changes (step 6) |
| `packages/core/test/meta-texts.test.ts`, `packages/core/test/__snapshots__/meta-texts.json` | new |
| `packages/core/test/security-review.test.ts` | the route among those checked |
| `packages/core/test/backup.test.ts`, `apps/cli/test/commands.test.ts`, `backup-commands.test.ts`, `apps/web/test/backup.test.tsx` | cases added |
| `packages/shared/test/config.test.ts` | the lengths, blank space, unknown names |
| `apps/web/test/meta-texts.test.tsx` | new |
| `README.md`; `docs/system-review/03`, `04`, `09`, `10`; `docs/triage.md`; `docs/README.md`; `docs/handover.md`; this folder's `build.md` | brought up to date |

Migrations: none. No new dependency. One new route, under `/api`.

```ts
const META_TEXT_NAMES = ['instructions', 'list_servers', 'search_tools', 'call_tool', 'execute'] as const;
type MetaTextName = (typeof META_TEXT_NAMES)[number];
const META_TEXT_MAX = 2000;
interface MetaText {
  name: MetaTextName;
  title?: string;                        // a meta-tool's; absent for the instructions
  text: string;                          // what clients get now
  own: string;                           // MCPier's own text, for the current Code mode and accounts
  edited: boolean;
  inputSchema?: Record<string, unknown>; // as tools/list sends it
}
interface MetaTextsResponse { exposure: CodeModeExposure; texts: MetaText[] } // the instructions first
```

### Order of work

1. **Snapshot, then move the texts.**
   - *Snapshot first,* on the code as it is: `meta-texts.json` holds the answer to `initialize` or `server/discover`
     (instructions only) and `tools/list`, for each of the three Code modes, on `2026-07-28` and `2025-11-25`, without and
     with a server that has two accounts. The test reads the file and never writes it unless `UPDATE_META_TEXTS=1`.
   - *Move.* `ownText(name, mode, accounts)` returns the text; `accounts` matters only for `call_tool`. The constants
     `MCP_INSTRUCTIONS`, `CODE_INSTRUCTIONS`, `BOTH_INSTRUCTIONS`, `INSTRUCTIONS` and `EXECUTE_DESCRIPTION` move too, and
     `mcp-server.ts` exports them again, because tests import them from there.
   - The snapshot test passes before and after.
2. **Edited texts in the endpoint.**
   - *Schema.* Each known name is `z.string().trim().min(1).max(META_TEXT_MAX)`, optional, in a `looseObject`, so unknown
     names stay. Messages: "must not be empty (remove it to use MCPier's own text)" and "must be at most 2,000 characters".
     Length is JavaScript's string length. `config.update` writes the parsed config, so a trimmed text is what is stored.
   - *Use.* `textInUse(settings, name, mode, accounts)` is the edited text, else `ownText`. `createMetaServer` uses it for
     the instructions and each `registerTool`. Nothing else about a meta-tool changes, `account` included.
   - *Open sessions* (AC-3, AC-7, TR-080). The entry in `registered` keeps its text. In `apply`, a tool is removed and
     registered again when it is no longer wanted, when `search_tools` moves to or from Classic, or when `call_tool` gains or
     loses `account`, as today. When only the text differs, `entry.tool.update({ description })` changes it in place, so the
     order of the list stays. This also ends TR-080. Instructions are read when a server is made, so an open session keeps
     them.
   - *Change 028* puts its fixed sentence before the instructions; this change adds no place for it yet.
3. **API.**
   - `metaTexts(meta, version, logger): Promise<MetaTextsResponse>` in `mcp-server.ts` makes a server with `createMetaServer`
     and asks the SDK's own `tools/list` handler, which `createMetaServer` already takes hold of
     (`_getRequestHandler('tools/list')`); a `WeakMap` beside `synced` hands it out. So the panel cannot differ from the
     endpoint. Only the names in `META_TEXT_NAMES` are answered.
   - `GET /api/meta-texts` returns it.
   - `PATCH /api/settings`: when `metaDescriptions` is an object, its keys are laid over the stored ones, `null` removes one,
     and with none left the setting is removed. `metaDescriptions: null` removes all. Every other setting is replaced whole,
     as today. `config.update` runs one at a time, so two saves cannot lose each other's text (AC-10).
4. **Backup.** The preview compares the backup's `settings.metaDescriptions` with the ones here, over the known names, and
   lists each that differs, `text` left out when it goes back to MCPier's own. Without that key in the backup, `metaTexts` is
   absent. Restoring needs no change: the settings are laid over key by key, so the backup's set replaces this one, and a
   bad text refuses the restore like any bad setting.
5. **CLI.**
   - `settings set`: the second part of a name may hold underscores. For `metaDescriptions.<name>` the value is taken as
     text, never parsed, except `null`; only that text is sent. It prints the sentence about reconnecting that Code mode has,
     and for a name not in `META_TEXT_NAMES` "MCPier has no text called <name>; it is kept and not used."
   - `mcpier settings` already prints edited texts.
   - `restore`: when settings are in the backup, after the Settings line, "Texts for the model:" with each name and its new
     text, or "back to MCPier's own", through `revealHidden`, since the file may come from someone else.
6. **Dashboard.**
   - *Panel* **Texts for the model,** from `useMetaTexts`. One block for each text: its name (**Instructions** for the
     first), title, the badge **Edited**, and the text with line breaks kept, through `revealHidden`.
   - *Buttons.* **Edit** (`Edit search_tools` for screen readers). When edited, **Show MCPier's own text**, a
     `Collapsible`, and **Restore default**, an `AlertDialog` with "Go back to MCPier's own text? Yours is deleted.",
     **Restore default** and **Cancel**. For meta-tools **Inputs**, a `Collapsible` that lists each property of
     `inputSchema` with its name, "required" when it is, and its description.
   - *Editing.* A `Textarea` with "1,234 characters left" below it, counted after trimming; past the limit the count is
     negative and the message "At most 2,000 characters." shows. An empty one shows "Write a text, or use Restore default."
     **Save** is off while there is a message or the trimmed text equals the one in use. One text is edited at a time;
     **Edit** on another is off meanwhile. `useUnsavedGuard` asks before leaving with a changed text, as for the form.
   - *Saving* sends `PATCH /api/settings` with that one text, or `null` for Restore default, writes the answer into
     `queryKeys.settings` and refetches `queryKeys.metaTexts`. Errors show in the block.
   - *Lines.* "They may need to reconnect to see a change." under the title; "An edited text stays the same in every Code
     mode. Name only tools that clients see." while any is edited; at the end "Clients that show cards also get servers'
     card tools", with a link to `/tools`.
   - *Live.* `settings_changed`, and `server_added`, `server_edited` and `server_removed` (accounts change `call_tool`),
     refetch `queryKeys.metaTexts`. An open edit is kept.
   - *Restore dialog.* Under **Restore settings**, when `metaTexts` has entries: "Changes these texts for the model:" and
     each name with its new text through `revealHidden`, or "back to MCPier's own".
7. **Docs and `build.md`,** then the full checks and the walk.

Each step ends with the type check, lint and the tests of its area passing.

### Risks

- **A text changes while it is moved:** the snapshot of step 1 is made on the old code and compared in every mode.
- **An internal of the SDK is used:** `_getRequestHandler` is already used in this function and still there in 2.6.0; AC-2's
  test compares the panel's answer with a real `tools/list`.
- **An open session's list loses its order or a tool:** `update` keeps the place; AC-3 and AC-7 run on one open session.
- **The new merge touches other settings:** only `metaDescriptions` takes it; a test sends `codeMode` and `searchWeights` and
  sees them replaced whole as before.
- **Text from someone else's backup** is drawn as text and with invisible characters written out, in the dialog, the panel
  and the CLI.

Riskiest step: 2, because every client reads these texts.

### Proof

| Criterion | Shown by |
|---|---|
| AC-1 | `meta-texts`: the snapshot, 12 cases |
| AC-2 | `meta-texts`: the route against `tools/list` and the instructions, in each mode; `meta-texts.test.tsx` |
| AC-3 | `meta-texts`: a new connection on each protocol, one open session on 2025-11-25; `meta-texts.test.tsx` for the badges |
| AC-4 | `meta-texts`, reading `config.json`; `meta-texts.test.tsx`: the question, Cancel, then Restore |
| AC-5 | `config.test.ts` for 0, spaces, 1, 2,000 and 2,001; `meta-texts` (route), `commands.test.ts`, `meta-texts.test.tsx` |
| AC-6 | `meta-texts`, with a server that has two accounts |
| AC-7 | `meta-texts`: `execute` edited, Both, Classic, Both, on an open session and a new one |
| AC-8 | `backup.test.ts`, `backup-commands.test.ts`, `backup.test.tsx` |
| AC-9 | walk: `claude -p` with `--strict-mcp-config` and a temporary `--mcp-config` for the test gateway, asked to quote both texts; the owner's own config is not read or written |
| AC-10 | `meta-texts`: two saves at once; `meta-texts.test.tsx`: one save sends one text |
| AC-11 | `commands.test.ts`: set, shown, `null`; a text of `123`; an unknown name; a second text untouched |
| TR-080 | `meta-texts`: an open 2025-11-25 session, Both to Code: `search_tools` no longer names `call_tool`; run on the code before step 2 to see it fail |

Also tested: a text of 2,001 characters written into `config.json` while the gateway runs keeps the last good config.

Commands: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `node scripts/check-docs.mjs`.

Hands-on, on a guarded test gateway (temporary `MCPIER_HOME`, port 47811, the fixtures, the built-in browser at 1024 and
390 px): read the panel in each Code mode; edit `search_tools` and the instructions, with an accented text; reload; AC-9;
switch Code mode; restore both; set one from the CLI with the page open; back up with settings, restore the text's default,
restore the backup and read the preview.

### Rejected alternatives

- **The dashboard keeps its own copy of the texts:** it would drift from what clients get.
- **A route for each text:** the settings route, its validation and its live event already exist.
- **Remove and register again when only the text changed:** moves the tool to the end of the list.
- **Merge every nested setting key by key:** callers that send a whole object to replace it would change meaning.

## Decided while building

None.

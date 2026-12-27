# Plan: See and edit what MCPier's own tools tell the model

**Status:** Merged (PR 44)
**Triage:** [TR-078](../../triage.md), with [TR-080](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `feature/meta-tool-texts` from `development`
**EGM review:** plan 2026-12-26: 0 blocker, 15 major, 18 nit; 33 fixed, 0 contested, 0 escalated, 0 declined
**Agreed:** owner, 2026-12-26

## Detailed Implementation Plan

### Files that change

| File | Change |
|---|---|
| `packages/shared/src/meta-texts.ts`, exported from `packages/shared/src/index.ts` | new: the names, the limit, `MetaDescriptionsSchema`, the types below |
| `packages/shared/src/config.ts` | `metaDescriptions: MetaDescriptionsSchema.optional()` in `SettingsSchema` |
| `packages/shared/src/dashboard-api.ts` | `DASHBOARD_API_PATHS.metaTexts`: `/api/meta-texts` |
| `packages/shared/src/backup.ts` | `BackupPreview.metaTexts?: { name: MetaTextName; text?: string }[]` |
| `packages/core/src/meta/meta-texts.ts`, exported from `packages/core/src/index.ts` | new: every text MCPier has, moved word for word from `mcp-server.ts`, and `ownText`, `textInUse` (step 1) |
| `packages/core/src/meta/mcp-server.ts` | reads its texts there; brings open sessions in line; `metaTexts` (steps 2 and 3); the comments at `TOOLS_LIST_CACHE_HINT` and `syncExposure`, which say only Code mode changes the list |
| `packages/core/src/gateway/mcp-endpoint.ts` | the same comment above its call of `syncExposure` |
| `packages/core/src/gateway/meta-text-routes.ts`, registered in `packages/core/src/gateway/app.ts` | new: `GET /api/meta-texts` (step 3) |
| `packages/core/src/gateway/dashboard-routes.ts` | `PATCH /api/settings` merges `metaDescriptions` text by text (step 3) |
| `packages/core/src/backup/service.ts` | the preview's `metaTexts` (step 4) |
| `apps/cli/src/format.ts`, `apps/cli/src/commands/changes.ts` | `print` of `changes.ts`, which escapes hidden characters in JSON, moves to `format.ts` as `printJsonSafe` (step 5) |
| `apps/cli/src/commands/settings.ts`, `apps/cli/src/commands/backup.ts`, `apps/cli/src/mcpier.ts` | setting and restoring a text; the preview; the help text (step 5) |
| `apps/web/src/components/meta-texts.tsx` | new: the panel (step 6) |
| `apps/web/src/pages/settings.tsx` | shows it under Code mode; its unsaved guard also covers an open text |
| `apps/web/src/lib/queries.ts` | `queryKeys.metaTexts`, `useMetaTexts`; what live events refetch (step 6) |
| `apps/web/src/components/backup.tsx` | the texts a restore changes; refetches `queryKeys.metaTexts` after it (step 6) |
| `packages/core/test/meta-texts.test.ts`, `packages/core/test/__snapshots__/meta-texts-*.json` | new |
| `packages/core/test/security-review.test.ts` | names `GET /api/meta-texts` among the routes that need the token; the list of public routes stays as it is |
| `packages/core/test/backup.test.ts`, `apps/cli/test/exec.test.ts` (where `mcpier settings` is tested), `apps/cli/test/backup-commands.test.ts`, `apps/web/test/backup.test.tsx` | cases added |
| `packages/shared/test/config.test.ts` | the lengths, blank space, a value that is not text, unknown names |
| `apps/web/test/meta-texts.test.tsx` | new |
| `apps/web/test/pages.test.tsx`, `apps/web/test/code-mode.test.tsx` | a fake `GET /api/meta-texts` where Settings opens |
| `README.md` | the panel and the commands, by "What clients see" |
| `docs/system-review/03-client-endpoint-and-meta-tools.md`, `04-code-mode.md`, `09-backup-and-restore.md`, `10-platform.md` | 03: edited texts, open sessions, TR-080; 04: one text for every Code mode; 09: the preview's texts; 10: the route, and the one setting that is merged |
| `docs/triage.md`, `docs/README.md`, `docs/handover.md`, this folder's `build.md` | states, what was built and checked |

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
  edited: boolean;                       // settings.metaDescriptions holds this name, even if both texts are equal
  inputSchema?: Record<string, unknown>; // as tools/list sends it
}
interface MetaTextsResponse {
  texts: MetaText[];                     // the instructions first, then the meta-tools clients see
  anyEdited: boolean;                    // a known name is stored, hidden by the Code mode or not
}
```

### Order of work

1. **Snapshot, then move the texts.**
   - *Snapshot first,* on the code as it is, with `toMatchFileSnapshot` as `exposure-classic.test.ts` does, MCPier's version
     written as `<version>`: the instructions and the whole answer to `tools/list`, for each of the three Code modes, on
     `2026-07-28` and `2025-11-25`, without and with a server that has two accounts: 12 files. They are written once, before
     the move, and not updated in this change.
   - *Move.* `ownText(name: MetaTextName, exposure: CodeModeExposure, severalAccounts: boolean): string`. `severalAccounts` is
     true while any server has more than one account, and matters only for `call_tool`. For a meta-tool that `exposure` hides
     it answers the text of Both. `MCP_INSTRUCTIONS`, `CODE_INSTRUCTIONS`, `BOTH_INSTRUCTIONS`, `INSTRUCTIONS` and
     `EXECUTE_DESCRIPTION` move too; tests import them from `@mcpier/core`, which exports the new file.
   - The snapshot test passes before the move, after it, and after step 2.
2. **Edited texts in the endpoint.**
   - *Schema.* Each known name is `z.string().trim().min(1).max(META_TEXT_MAX)`, optional, in a `looseObject`, so unknown
     names stay. Messages, seen in
     the CLI, the API and config problems: "must be text", "must not be empty (remove it to use MCPier's own text)" and "must
     be at most 2,000 characters". The dashboard shows the spec's own (step 6). Length is JavaScript's string length. `config.update` writes the parsed config, so a trimmed text is what is stored.
   - *Use.* `textInUse(settings, name, exposure, severalAccounts)` is the edited text, else `ownText`. `createMetaServer` uses it for
     the instructions and each `registerTool`. Nothing else about a meta-tool changes, `account` included.
   - *Open sessions* (AC-3, AC-7, TR-080). Each entry in `registered` gets a field `text`: the description this session has
     now. In `apply`, a tool is removed and registered again when it is no longer wanted, for `search_tools` when Code mode
     changes to or from Classic, and for `call_tool` when it gains or loses `account`, as today. When only `textInUse`
     differs from `text`, `entry.tool.update({ description })` changes it in place, so the order of the list stays, and
     `text` is set. This also ends TR-080. The instructions are read when the SDK server is made, so an open session keeps
     them.
   - Not built here: change 028 adds its fixed sentence before the instructions, its display in the panel, and `load_skill`.
3. **API.**
   - `metaTexts(meta, version, logger): Promise<MetaTextsResponse>` in `mcp-server.ts` makes an SDK server with
     `createMetaServer({ meta, era: 'modern', version, logger })`, no profile, asks its `tools/list` handler, and closes it.
     The handler is the SDK's own, which `createMetaServer` already takes hold of (`_getRequestHandler('tools/list')`); a
     `WeakMap` from SDK server to handler, beside `synced`, hands it out. It is called with `{ method: 'tools/list' }` and an
     empty context, which it does not read. Names, titles, descriptions and inputs come from its answer, only for the names
     in `META_TEXT_NAMES`; the instructions from `textInUse`, as in `createMetaServer`; `own` from `ownText`.
   - `registerMetaTextRoutes(app, services, logger)`: `GET /api/meta-texts` returns it, with MCPier's version from
     `services.status().version`.
   - `PATCH /api/settings`: when `metaDescriptions` is an object, its texts are merged into the stored ones: one that is
     sent is set, `null` removes it, one that is not sent stays. With none left the setting is removed. `metaDescriptions: null` removes all. Every other setting is replaced whole,
     as today. `config.update` runs one at a time, so two saves cannot lose each other's text (AC-10).
4. **Backup.** The preview reads the backup's `settings.metaDescriptions` with `MetaDescriptionsSchema.safeParse`, because
   nothing has checked it yet, and compares the parsed texts with the ones here, over the known names. It lists each that
   differs, `text` left out when it goes back to MCPier's own; none differing is an empty list. `metaTexts` is absent when the
   backup has no `metaDescriptions`, or a value the schema refuses: the restore then refuses the settings and names the
   problem, as for any bad setting. Restoring needs no change: it replaces each top-level setting the backup holds, so the
   backup's texts replace the whole set here. It does not use the merge of step 3.
5. **CLI.**
   - `settings set`: the second part of a name matches `/^[A-Za-z][A-Za-z0-9_]*$/`. For `metaDescriptions.<name>` the value is
     taken as text, never parsed, except `null`; only that text is sent, and the "Saved" line shows the text from the answer.
     For a name in `META_TEXT_NAMES` it then prints "Clients that cached the tool list may need to reconnect to see the
     change.", as for Code mode; for any other name, unless the value is `null`, "MCPier has no text called <name>; it is kept
     and not used."
   - `mcpier settings` prints edited texts already. It, `settings set --json` and `restore --json` now print through
     `printJsonSafe`, since a text may have come from someone else's backup.
   - `restore`: only when `metaTexts` has entries, after the Settings line: "Texts for the model:" with `--settings`, else
     "Texts for the model that --settings would change:". Each has its name, then its new text or "back to MCPier's own".
     Texts go through `revealHidden` and every line is indented, so that none can look like a line of the preview.
   - The help of `settings set` gets two examples: `metaDescriptions.search_tools` with a text, and with `null`.
6. **Dashboard.**
   - *Panel* **Texts for the model,** from `useMetaTexts`: `LoadingRows` ("Loading the texts") first, `ErrorMessage` ("Cannot
     load the texts") when it fails. One block for each text: its name (**Instructions** for the first), its title, the badge
     **Edited** when it is, and the text with line breaks kept, through `revealHidden`. Every button is `type="button"`: the
     panel is inside the page's form.
   - *Buttons.* **Edit** (`Edit search_tools` for screen readers). When edited, **Show MCPier's own text**, a
     `Collapsible`, and **Restore default**, a `ConfirmDialog` with the title "Go back to MCPier's own text?", the text "Yours
     is deleted." and the button **Restore default**. For meta-tools **Inputs**, a `Collapsible` that lists each property of
     `inputSchema` with its name, "required" when it is, and its description, or says "No inputs."
   - *Editing.* A `Textarea` that starts with the raw `text`, never with `revealHidden`'s output, which saving would store.
     Below it "1,234 characters left", counted after trimming; past the limit the count is negative and the message "At most
     2,000 characters." shows. An empty one shows "Write a text, or use Restore default." **Save** is off while there is a
     message or the trimmed text equals the one in use. **Cancel** closes the box and drops the change without asking. One
     text is edited at a time: **Edit** and **Restore default** are off everywhere meanwhile.
   - *Leaving* with a changed text asks, as for the form. The panel reports it through `onDirty`, and the page's one
     `useUnsavedGuard` covers both, so that it asks once.
   - *Saving* sends `PATCH /api/settings` with that one text, or `null` for Restore default, writes the answer into
     `queryKeys.settings` and refetches `queryKeys.metaTexts`; then the box closes. An error shows in the block and the box
     stays open.
   - *Lines.* Under the title "Clients get these texts. They may need to reconnect to see a change." While `anyEdited`: "An
     edited text stays the same in every Code mode. Name only tools that clients see." At the end "Clients that show cards
     also get servers' card tools", with a link to `/tools`.
   - *Live.* `settings_changed`, and `server_added`, `server_edited` and `server_removed` (accounts change `call_tool`),
     refetch `queryKeys.metaTexts`. The panel holds the open edit itself, so a refetch never changes or closes it. If its
     meta-tool is no longer in the answer, its block stays until **Save** or **Cancel**, with "Clients do not see this tool in
     the current Code mode."
   - *Restore dialog.* While **Restore settings** is on and `metaTexts` has entries: "Changes these texts for the model:" and
     each name with its new text through `revealHidden`, or "back to MCPier's own".
7. **Docs and `build.md`,** then the full checks and the walk.

Each step ends with the type check, lint and the test files named for it passing.

### Risks

- **A text changes while it is moved:** the snapshot of step 1 is made on the old code and compared in every mode.
- **An internal of the SDK is used:** `_getRequestHandler` is already used in this function and still there in 2.6.0; AC-2's
  test compares the panel's answer with a real `tools/list`.
- **An open session's list loses its order or a tool:** `update` keeps the place; AC-3 and AC-7 run on one open session.
- **The new merge touches other settings:** only `metaDescriptions` takes it; a test sends `codeMode` and `searchWeights` and
  sees them replaced whole as before.
- **Text from someone else's backup** is drawn as text, with invisible characters written out: in the restore dialog, the
  panel outside the edit box, `mcpier restore` and `mcpier settings`.

Riskiest step: 2, because every client reads these texts.

### Proof

`meta-texts` is `packages/core/test/meta-texts.test.ts`; `meta-texts.test.tsx` is the dashboard's.

| Criterion | Shown by |
|---|---|
| AC-1 | `meta-texts`: the 12 snapshots |
| AC-2 | `meta-texts`: the route against `tools/list` and the instructions, in each mode; `meta-texts.test.tsx` |
| AC-3 | `meta-texts`: a new connection on each protocol, one open session on 2025-11-25; `meta-texts.test.tsx` for the badges |
| AC-4 | `meta-texts`, reading `config.json`; `meta-texts.test.tsx`: the question, Cancel, then **Restore default** |
| AC-5 | `config.test.ts` for 0, spaces, 1, 2,000 and 2,001; `meta-texts` (route), `exec.test.ts`, `meta-texts.test.tsx` |
| AC-6 | `meta-texts`, with a server that has two accounts |
| AC-7 | `meta-texts`: `execute` edited, Both, Classic, Both, on an open session and a new one |
| AC-8 | `backup.test.ts`, with a number, `null` and a padded text in the backup too; `backup-commands.test.ts`, `backup.test.tsx` |
| AC-9 | walk: `claude -p` with `--strict-mcp-config` and a temporary `--mcp-config` for the test gateway, no other tools, asked to quote both texts. Each holds a marker word of its own; it passes when the answer has both. The MCP servers in the owner's config are not loaded, and are compared before and after |
| AC-10 | `meta-texts`: two saves at once; `meta-texts.test.tsx`: one save sends one text |
| AC-11 | `exec.test.ts`: set, shown, a client's `tools/list`, `null`, the list again; a text of `123`; an unknown name, with and without `null`; a second text untouched; U+202E written out |
| TR-080 | `meta-texts`: an open 2025-11-25 session, Both to Code: `search_tools` no longer names `call_tool`; run on the code before step 2 to see it fail |

Also tested: a text of 2,001 characters in `config.json`: a running gateway keeps the last good config, and one started with
it refuses and names the setting; an open edit of `execute` while the mode changes to Classic; Cancel; a failed load.

Commands: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `node scripts/check-docs.mjs`.

Walk, on a test gateway (temporary `MCPIER_HOME`, port 47811, the test guard of `docs/testing.md`, the fixtures, the
built-in browser at 1024 and 390 px): read the panel in each Code mode; edit `search_tools` and the instructions, with an accented text; reload; AC-9;
switch Code mode; restore both; set one from the CLI with the page open; back up with settings, restore the default,
open the restore of that backup, read the preview, restore.

### Rejected alternatives

- **The dashboard keeps its own copy of the texts:** it would drift from what clients get.
- **A route for each text:** the settings route, its validation and its live event already exist.
- **Remove and register again when only the text changed:** moves the tool to the end of the list.
- **Merge every nested setting key by key:** callers that send a whole object to replace it would change meaning.

## Decided while building

- A text's Windows line ends are stored as `\n`, by the schema: a text box in a browser does the same, and the panel would
  otherwise write each out as `[U+000D]`.
- Leaving asks only when the owner changed the text, not when only another page did. **Save** follows the text in use, as
  planned.
- The card server fixture takes `extraTool`, for a server tool with the name of one of MCPier's texts.

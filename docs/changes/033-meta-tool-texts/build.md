# Build note: See and edit what MCPier's own tools tell the model (TR-078, TR-080)

Branch `feature/meta-tool-texts`, from `development` at `437a291`. Built 2026-12-27. Merged into `main` as PR 44.

## Problem

The owner could not see what MCPier's own tools and instructions tell the model, nor change it. What changes:
[spec.md](spec.md). TR-080: an open session on the older protocol kept the old `search_tools` text after Code mode changed.

## Cause

The texts were fixed in `createMetaServer` and `EXECUTE_DESCRIPTION` (`packages/core/src/meta/mcp-server.ts`), and no screen
showed them. For TR-080, `apply` there registered `search_tools` again only when Classic was one of the two modes.

## Change

- **Gateway:** `meta/meta-texts.ts` (every text, moved word for word; `ownText`, `textInUse`); `meta/mcp-server.ts` (uses the
  text in use, updates open sessions in place, `metaTexts`); `gateway/meta-text-routes.ts` (`GET /api/meta-texts`);
  `gateway/dashboard-routes.ts` (`PATCH /api/settings` merges `metaDescriptions` text by text); `backup/service.ts` (the
  preview's `metaTexts`).
- **Shared:** `meta-texts.ts` (names, limit, schema, types); `config.ts`, `backup.ts`, `dashboard-api.ts`.
- **CLI:** `settings set metaDescriptions.<name>`; the texts in the preview of `restore`; `printJsonSafe` in `format.ts`.
- **Dashboard:** the panel Texts for the model (`components/meta-texts.tsx`) in Settings → Tools & search; the texts a restore
  changes (`components/backup.tsx`).
- **Docs:** README.md; system reviews 03, 04, 09 and 10.

## How it was checked

- **Commands:** type check, lint, format check: clean. `pnpm test` on the final code: 1966 passed, 13 failed, 5 skipped, on a
  machine that another program loaded meanwhile; most failures were timeouts, several in code this change does not touch
  (TR-003, TR-016). The ten files they were in, run again two at a time: 129 passed, none failed. The longest new CLI test was
  split between the two runs. The full run before the last fixes: 1974 passed, 1 failed (that CLI test's time limit).
- **Fresh checks:** the verifier walked AC-1 to AC-8, AC-10 and AC-11 on its own gateway: none failed, six minor points. The
  reviewer named one important and five minor ones. All are fixed but one, a text that begins with `-`; see
  "Found while building".
- **Proof on the old code:** with `mcp-server.ts` of `adf5172` put back, the 12 snapshots pass and the TR-080 test fails.
- **New tests:** `meta-texts.test.ts` and 12 snapshots (core); `meta-texts.test.tsx` (dashboard); cases in `config.test.ts`,
  `backup.test.ts`, `security-review.test.ts`, `exec.test.ts`, `backup-commands.test.ts` and `backup.test.tsx`.
- **Hands-on** (guarded test gateway on 47811 with the stdio fixture; a second on 47812 with a fake secret store for backups; the
  built-in browser, dark at 1024 px and light at 390 px):
  - **Edit:** `search_tools` changed in the dashboard with an accented text, the instructions from the CLI while the page was
    open: the panel showed both, each with Edited.
  - **AC-9:** Claude Code (`claude -p`, only the test gateway's config) quoted both texts word for word, marker words included.
    The MCP servers in the owner's config are the same as before.
  - **Code modes:** Classic, Code and Both list their own meta-tools; the edited texts stayed in each.
  - **Backup:** one saved with settings, the instructions restored to the default, then the backup restored from the CLI: they
    came back. A made-up backup with two lines and a hidden character: the CLI preview and the dashboard's dialog showed
    each text that changes, `[U+202E]` written out, and "back to MCPier's own"; restored from the dashboard, exactly those changed.
  - **The way back:** Restore default in the dashboard after its question, and `null` in the CLI.
  - **Refused:** 2,001 characters, with the setting named; the route without the token (401).
  - No console errors; the gateway log's only errors were the test guard refusing the Credential Manager.
- **Run log:** none.
- Test data created was removed: both gateways stopped, their folder deleted, both ports free.

## Found while building

- A server's own card tool called `instructions` showed as a second Instructions in the panel. Fixed, with a test that
  failed before.
- `mcpier settings set … --json` printed text: `settings` took the flag. Older than this change; fixed.
- Also fixed: Save compares with the text in use, not with the one Edit began with; the focus goes back to Edit when its box
  closes; a failed reload is shown beside older texts; Windows line ends are kept as `\n`; `metaDescriptions` set as a
  whole shows what is stored and the reconnect line; `metaDescriptions.constructor null` no longer fails.
- Left as it is: a text that begins with `-` needs `--` before it in the CLI, as every argument does.

## Not checked

- The dashboard was not walked again after the last fixes; its tests pass.
- Clients other than Claude Code.
- Whether an edited text makes a model work better or worse: the owner's choice.
- Accessibility with a screen reader.
- `mcpier backup` and `restore` with the real Credential Manager: the test guard refuses it.

## Way back

Revert the merge. An older MCPier keeps `metaDescriptions` in `config.json` as a setting it does not use, and clients get
MCPier's own texts again.

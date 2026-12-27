# Build note: Tell the owner when a server's tools change (TR-073)

Branch `feature/tool-changes`, from `main` at `0bc0ede`. Built 2026-12-26. Merged into `main` as PR 44.

## Problem

A server can change the text of its tools at any time, and MCPier passed the new text to agents without a word. What
changes: [spec.md](spec.md).

## Cause

A new listing replaced the old one without comparing (`refreshTools`, `packages/core/src/manager/runtime.ts`), and the
firewall read results only.

## Change

- **Gateway:** `store/database.ts` (migration 8: `seen_lists`, `seen_versions`, filled from the tool cache);
  `store/tool-versions.ts` (what is kept of a tool, and when two versions are equal); `store/tool-changes.ts`
  (`ToolChanges`: compares, lists, marks, forgets); `meta/firewall.ts` (`scanDefinition`);
  `manager/manager.ts` (records each listing of the own account, `changes`, `markChangesSeen`, counts in the summary);
  `gateway/change-routes.ts` (two routes); `gateway/events.ts`, `gateway/gateway.ts`.
- **Shared:** `changes.ts` (types, `comparisonOf`, `changesNotice`); `firewall.ts` (`revealHidden`); `config.ts`
  (`notifyChanges`); `servers.ts` (`ServerSummary.changes`).
- **CLI:** `mcpier changes list|show|seen`.
- **Dashboard:** the Changes tab (`components/server-changes.tsx`), a Tool changes section in the notifications drawer,
  `lib/changes.ts`, `lib/line-diff.ts`.
- **Test fixtures:** `changing-server.ts`, a server whose tools a test or a file changes.
- **Docs:** README.md; system reviews 01, 03, 05 and 10; the system map.

## How it was checked

- **Commands:** type check, lint, format check: clean. `pnpm test` on the final code: 1928 passed, 1 failed, 5 skipped. The
  failure is not of this change: see "Found while building".
- **Fresh checks:** the verifier walked the criteria (AC-1 to AC-9, AC-11 and AC-12 seen working; AC-10 by test) and named 5
  problems; the reviewer named 5 important and 5 minor ones. All are fixed; what they changed is in [plan.md](plan.md),
  "Decided while building". After the fixes a schema nested 1,500 levels, which had printed 33 MB, prints a few lines, and
  a phrase split by invisible characters is warned about (test gateway).
- **New tests:** `tool-changes.test.ts`, `tool-changes-gateway.test.ts`, `migration-8.test.ts` (core); `changes.test.ts`
  (shared); `changes-commands.test.ts` (CLI); `changes.test.tsx` and a case in `notifications.test.tsx` (dashboard).
- **Hands-on** (guarded test gateway on 47811, the changing fixture, the built-in browser, dark at 1024 px and light at
  390 px):
  - **Upgrade:** 2.5.0 from npm ran with a server of 4 tools; this build started on the same folder: the database went to
    version 8, no change listed, nothing set aside.
  - **Changes:** three tools changed and one added in the file, then Refresh: the drawer said "github changed 3 tools and
    added 1, 2 with a warning"; the tab showed old and new side by side, the injection's passage, and zero-width spaces as
    `[U+200B]`. No console errors, no error in the gateway log.
  - **The way back:** a tool turned off and on; Mark all as seen emptied the list and the bell; a tool changed and changed
    back showed what it was in between; the server silenced (bell empty, list still filling) and heard again, which
    removed the field from `config.json`; the server removed and added again started with an empty list.
  - **CLI:** `list`, `show`, `seen` and `seen --json` on the same changes; an unknown server is refused.
  - **Awkward data:** an accented tool name, hidden characters, an injection; escape sequences in the tests.
- **Run log:** none.
- Test data created was removed: gateway and fixture stopped, their folder deleted, both ports free.

## Found while building

- The end-to-end test "no CSP violation, console error …" fails now and then: a registry icon's 404, by design, arrives
  after the test has left the registry tab. It failed in both full runs; an untouched `main` fails the same way in 2 of 5 runs. Opened as TR-076.
- `usage.test.ts` "answers in under 200 ms" failed once beside other tests (441 ms) and passed alone and in the full run
  (TR-016).

## Not checked

- A real server's change of tools: only fixtures.
- What agents make of it in a real client: `list_servers` and `search_tools` answers were compared in tests only.
- A stand-in account in the dashboard: core test only.
- Accessibility with a screen reader.
- The dashboard was not walked again after the last fixes, only the CLI; its tests pass.
- A part nested over 1,000 levels is not scanned for warnings; its entry says it cannot be shown.

## Way back

Revert the merge. The two tables stay in `mcpier.db` and nothing reads them; an older MCPier opens the file as before,
and keeps `notifyChanges` in `config.json` as a key it does not use.

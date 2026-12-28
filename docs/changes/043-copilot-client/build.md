# Build note: Copilot as a client, and Grok Build's name (TR-087, TR-088)

Branch `feature/export-and-backup-choices`, from `development` at `2c67d35`. Built 2026-12-28, merged (PR 49).

## Problem

VS Code retires the agent that reads the file Apply writes, in February 2027. Cursor is called Grok Build now. What changes: [spec.md](spec.md).

## Cause

What was missing: Copilot's own file, `.copilot/mcp-config.json`.

## Change

- **Shared:** the client `copilot`, its entry and steps; the name "Grok Build (formerly Cursor)"; VS Code's steps say to set up Copilot too.
- **Core:** Copilot's folder and file on both systems; Import reads GitHub's `local` as stdio.
- **Docs:** README, the system map, system review 08.

## How it was checked

- **Tests** that go through every client now include it: Apply, Undo, states, Import, `doctor`, both systems' paths, the guard on real files.
- **Walked** with the GitHub Copilot CLI 1.0.129 and a temporary folder: after `mcpier apply copilot`, `copilot mcp list` and `copilot mcp get mcpier` show the entry, enabled, with all tools.
  Then Copilot changed its file, and Undo took out MCPier's entry alone.
- **All five changes of this branch together:** type check, lint, format and docs check clean.
  - Ubuntu 24.04, full run: 1,841 passed, 54 skipped, none failed.
  - Windows, full run, with another program using the whole processor: 2,262 passed, 32 skipped, 4 failed (three of the time limits, and a header of a late
    request in `accounts-auth-types.test.ts`). The four files pass alone, that one four times in a row.
  - The packed file installed on Windows: 11 of 11 steps, with every command that the README shows.

## Found while building

- `copilot mcp disable` writes into another file, `settings.json`, so Import brings such a server switched on.

## Not checked

- Copilot calling a tool, and Copilot in VS Code: both need a GitHub account with Copilot.
- The website still says Cursor in places and does not name Copilot; it follows with the next release.

## Way back

Revert the merge. An entry in Copilot's file stays until it is taken out by hand.

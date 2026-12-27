# Build note: Apply and Import for more clients (TR-074)

Branch `feature/more-clients`, from `development` at `5aebf2e`. Built 2026-12-28. Merged into `main` as PR 44.

## Problem

MCPier set up five clients. For Windsurf (now Devin), Cline and OpenCode people had to find the file and write the entry by hand. See [spec.md](spec.md).

## Change

- **Shared:** the three clients, their entries and snippets (`clients.ts`, `connect.ts`).
- **Core:** their files on Windows and Linux; OpenCode's two files and version 2's layout; each client's fields in Import; the Cline CLI's nested form.
- **CLI:** `clients`, `connect`, `apply`, `import-client` and `doctor` know them. **Dashboard:** the apps in Manual setup wrap instead of scrolling sideways; OpenCode's card names the file it leaves alone.
- **Docs:** README, the safety rule in CLAUDE.md, system review 08.

## How it was checked

- **New tests** for each client: states, Apply, Undo with every byte back, Import, a missing folder, an unreadable file, the test guard; OpenCode's own rules; the Cline CLI's form.
- **With the real programs** (AC-8), in a temporary user folder and against a test gateway on port 47834 with the stdio fixture:
  - **OpenCode 1.19.6:** `opencode mcp list` says "mcpier connected"; the gateway's log shows that it listed the tools.
  - **Cline CLI 3.0.77:** run against a stand-in model server, so without an account. It offered the model `mcpier__list_servers`, `mcpier__search_tools`, `mcpier__call_tool` and `mcpier__execute`.
- **Dashboard** at 1024 and 768 px: all eight cards and nine tabs in sight, nothing wider than the window, no error in the console. Before the change the last tabs in Manual setup were out of sight.

- **Reviewer:** see [change 037's note](../037-undo-and-sign-in/build.md), which covers both.
- **Commands:** type check, lint, format and docs check clean; the full suite runs on `development` with everything on it ([handover](../../handover.md)).

## Found while building

- `connect`, `doctor` and the documentation of Cline agree on the flat form, but the CLI writes a nested one. Without the walk, Import would have refused every server added with `cline mcp add`.
- For Claude Desktop, Undo after a move between its two installs would still act on the other file, as before. Only OpenCode refuses. Not changed: the spec leaves the five as they are.

## Not checked

- **Devin:** it needs an account (owner, 2026-12-26: may ship on its documentation).
- The Cline extension inside VS Code. It keeps the same file, by its documentation and source.

## Way back

Revert the merge. Entries already written stay in the clients' files until they are removed by hand.

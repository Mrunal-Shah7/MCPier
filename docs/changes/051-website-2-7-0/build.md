# Build note: The website and the README for 2.7.0 (TR-103)

Branch `chore/website-2.7.0`, from `development` at `1bed7e5`. Built 2026-12-29, merged (PR 56, PR 57). Live the same day.

## Problem

npm has 2.7.0. The website described 2.6.0, and its pictures and the README's showed 2.5.0's dashboard, without Skills and Copilot.

## Cause

Not a bug: the step after each release. What is described is what npm has.

## Change

- **Changelog:** `/changelog/2.7.0/`. The version on the landing page follows from it.
- **Documentation:** new sections: Update MCPier (Installation), Leave the secrets out (Backup), Export calls (Configuration). Copilot and the name Grok Build in Connect
  clients, official servers in the registry, two more commands. The guide for VS Code sets up Copilot with `mcpier apply copilot`.
- **Comparisons:** MCPier's side is 2.7.0, with nine clients. The other products' side was read on 2026-12-28 and stays.
- **README:** a section on updating from the dashboard; the sign-in's window; when to restart by hand.
- **Pictures,** on the landing page and in the README: Servers, Clients, Usage and Calls, and in the README also Edit, taken from the packed 2.7.0 with
  made-up servers, clients and calls over two weeks.

## How it was checked

- Build: 39 pages; build check, against npm: 0 problems; browser tests: 50 passed. Lint, format and docs check: clean.
- Looked at in Edge: landing page, the changelog page, Connect clients, and Installation on a phone's width. Nothing wider than the screen.
- The pictures hold no name of a person and no real path.

## Found while building

- Nothing.

## Not checked

- The README's picture of an OAuth sign-in still shows 2.2.0: the demo may not use the Credential Manager.
- npm shows the README that was packed with 2.7.0, without the new section; its pictures come from GitHub and are new.
- The landing page still says Cursor, as in the owner's text.

## Way back

Revert the merge, and pull on the server.

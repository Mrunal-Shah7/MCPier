# Build note: The website says what 2.6.0 does (TR-092)

Branch `chore/website-2.6.0`, from `development` at `b4c1924`. Built 2026-12-28, merged (PR 47).

## Problem

npm has 2.6.0 since 2026-12-28. The website described 2.5.0: Windows only, five clients, no skills, no notices of changes.

## Cause

Not a bug: the step after each release (CLAUDE.md, Safety). What is described is what npm has, so it waited for the release.

## Change

- **Changelog:** `/changelog/2.6.0/`, with the security hole first. The version on the landing page follows from it.
- **Documentation:** a new page, Skills. New sections: On Linux (Installation), See what a server changed (Approvals and firewall), Texts for
  the model (Configuration). Three more clients, five more commands, skills in backups, where Linux keeps data and secrets.
- **Landing page, `llms.txt`, data for search engines, guides:** Windows and Linux instead of Windows.
- **Comparisons:** MCPier's side is 2.6.0: systems, secrets, eight clients, and the daily question to GitHub about skills from there.
  "You use macOS or Linux" is now "You use macOS". The other products' side was read on the same day and stays.
- **Tests:** the search is still compared with the original page's, now over the original's text, since the site's has grown; a new
  test finds a new section through the search.

## How it was checked

- Build: 38 pages; build check: 0 problems; browser tests: 50 passed. Lint, format and docs check: clean.
- The new commands for skills and changes, run with 2.6.0 from npm in a temporary data folder: they do what the pages say.
- Looked at in Edge: landing page (computer and phone), Skills, Installation (phone), the changelog page. Nothing wider than the screen.

## Found while building

Nothing.

## Not checked

- The steps under On Linux were not run again; they come from the README, tried in change 031.
- `mcpier skills` with a real GitHub address, and `mcpier changes` with a server that changed something: not in this walk (changes 034 and 029).
- Lighthouse was not run again.
- The screenshots still show 2.5.0's dashboard, without Skills in the sidebar.

## Way back

Revert the merge.

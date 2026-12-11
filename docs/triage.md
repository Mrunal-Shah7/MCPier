# Triage log

_Every incoming task, wherever it came from (chat, a teammate, a ticket, a run, a store review, monitoring),
sorted before any work. Newest first. IDs are TR-nnn and are never reused. People are named by role only; names
and emails of real users stay out of this file. Format and rules: [SDLC-GUIDE.md, 7.1](../SDLC-GUIDE.md#71-docstriagemd-the-triage-log)._

**Columns.** _Source_: where it came from. _Raised by_: role. _Module_: the system review it belongs to.
_Verdict_: bug, change, question, not a bug, duplicate. _Why_: what the code or a run shows, with file and line.
_Path_: **tiny** (looks or wording only; the pull request is the record), **light** (a fix with a build note) or
**full** (intent, spec and plan first, because it changes what the product does); — when no work follows. _Change_: link to the change folder. _State_: open, building,
built (branch), merged (PR n), closed (reason).

A cell that needs a `|` writes it as `\|`.

| ID | Date | Source | Raised by | In short | Module | Verdict | Why | Path | Change | State |
|---|---|---|---|---|---|---|---|---|---|---|
| TR-010 | 2026-12-10 | Setup walk | Claude | Clients → History labels a change just made "in 0s" | 08-clients-and-registry | bug | Seen in the 2026-12-10 smoke run (S-14): a past change reads like a future one | tiny | — | open |
| TR-009 | 2026-12-10 | Setup walk | Claude | Manual setup's stdio snippet leaves out the port and data directory of a gateway started with `MCPIER_PORT`/`MCPIER_HOME` | 08-clients-and-registry | bug | Gateway on 47801 by environment variable; the Claude Desktop snippet runs `mcpier.js stdio` with no port, so the bridge would look on the default port. Not intended (owner, 2026-12-10) | light | — | open |
| TR-008 | 2026-12-10 | Setup walk | Claude | Calls page "Calls per server" lists an `execute` script as "(unknown)" | 06-call-log-and-usage | bug | Smoke run S-10: script rows have no server; the owner says the label was not intended (2026-12-10) | light | — | open |
| TR-007 | 2026-12-10 | Setup walk | Claude | Secrets delete confirmation has a see-through background | 02-sign-in-and-secrets | bug | Smoke run S-07: table rows show through the dialog text, still so after 2 s; other confirmation dialogs not checked | tiny | — | open |
| TR-006 | 2026-12-10 | Setup | Claude | SPEC.md stops at 2.0.0 (2026-10-28) and is git-ignored; later features are only in README.md and the code | — | question | SPEC.md 1 says "No approval prompts" and 11 lists approvals and MCP Apps as later work; both are built. Keep SPEC.md as intent, or let the system reviews replace it? | — | — | closed (owner 2026-12-10: SPEC.md stays the intent; bringing it up to date is T-004) |
| TR-005 | 2026-12-10 | Setup checks | Claude | `pnpm format:check` reports 197 files not formatted | 10-platform | question | Prettier `--check` fails on most source folders and on the kit's markdown; is format:check meant to pass? | — | — | closed (decided 2026-12-10: not a gate; a change formats the files it touches; a whole-repo reformat would bury real diffs) |
| TR-004 | 2026-12-10 | Setup checks | Claude | `pnpm lint` fails: 2 `no-empty` errors in `scripts/check-docs.mjs` | 10-platform | bug | The cycle kit's script (lines 67 and 341) is linted by `eslint .`; the project's own code is clean | light | — | open |
| TR-003 | 2026-12-10 | Setup checks | Claude | Two CLI tests cannot start a gateway: `listen EACCES` on a random port | 10-platform | bug | `apps/cli/test/connect-search.test.ts:97` and `stdio-bridge.test.ts` ("survives a gateway restart"); gateway log `listen EACCES: permission denied 127.0.0.1:61788`. Possibly a Windows reserved port range hit by `test/helpers/ports.ts`; not yet reproduced alone | light | — | open |
| TR-002 | 2026-12-10 | Setup checks | Claude | Seven steps of the Edge end-to-end test fail | 10-platform | bug | `test/e2e/dashboard.test.ts` 5c, 5d, 5e, 5h, 5j, 5k, 5l: it looks for a nav link "Call log" (now "Calls", `test/e2e/dashboard.test.ts:126`) and a `<select>` "Profile" (now a drawn combobox, `:394`), after the dashboard redesign | light | — | open |
| TR-001 | 2026-12-10 | Owner | Owner | Set up the development cycle (CLAUDE.md, system map, system reviews, testing guide, smoke checklist) | — | change | The cycle kit was copied in and its templates were empty | light | [001](changes/001-sdlc-setup/build.md) | built (chore/sdlc-setup) |

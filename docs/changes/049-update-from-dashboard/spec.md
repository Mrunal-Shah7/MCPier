# Spec: Update MCPier from the dashboard

**Status:** Accepted (owner, 2026-12-29)
**Triage:** [TR-101](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-29
**Modules:** [10 platform](../../system-review/10-platform.md)
**EGM review:** skipped (Claude, 2026-12-29): the owner asked for the fixes before the next release and left the details to Claude; a fresh reviewer reads the finished change instead

## Summary

When a newer version is there, **Update now** in Settings and in the notifications installs it and restarts MCPier. `mcpier update` does the same in a terminal.

## What will change

- **Update now** asks first: "Update MCPier to 2.8.0? It is installed while MCPier keeps working. Then MCPier and its servers restart: calls that are running are cut off, and clients connect again by themselves."
- **While it installs** MCPier and its servers work on; only a new `mcpier` command can fail for the seconds in which npm changes the files. The dialog shows "Installing…", then "Restarting…", and then loads the dashboard of the new version, which says "MCPier updated to 2.8.0".
- **When it fails** the dialog says why, and MCPier runs on in the version it has.
- **`mcpier update`:** asks the same, waits, and says how it ended. `--yes` without the question, `--check` only looks.
- **API:** `POST /api/update/install` with the version that `GET /api/update` names; the state of it is in `GET /api/update`.
- **Where it cannot be done** the button is not there, and the command is shown as before, with the reason: MCPier runs through npx, from the repository, or was installed by something other than npm; npm is not
  there; the folder belongs to another user (Linux, installed with sudo); MCPier runs in the foreground of a terminal, a
  container or another supervisor, which has to restart it.

## What will not change

- **MCPier never updates itself.** It takes a click or a command each time.
- **Dismiss** and the setting for daily checks.
- **What runs:** npm's ordinary global installation from the registry npm is set to, into the folder that MCPier runs from.

## Rules and edge cases

- Only the version that MCPier itself found can be installed, never one that a request names freely.
- One update at a time.
- Before the restart the new version must answer `--version` with its number, or the old one is put back.
- When the new version does not come up within a minute, the old one is installed again and started, and the dashboard says so.
- Settings, secrets and data are not touched.
- The first version that has this can only be reached the old way: 2.6.0 does not know it.

## Alternatives considered

- **Stopping first, as in the terminal:** a failing download would leave no MCPier. On Windows npm can put a new version beside files in use (tried with 2.5.0 and 2.6.0).
- **By itself at night:** servers would restart under somebody's work.
- **An installer of our own:** npm is there already and checks what it downloads.

## Risks and limits

- **npm runs with the user's rights,** as it does in a terminal. Whoever has the dashboard's session can already add a server that runs any command.
- **A half-finished update,** when the computer goes off in the middle: npm cannot put the old folder back then. `npm install -g mcpier-gateway` repairs it; settings and data are elsewhere.

## Acceptance criteria

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | Update now, installed with npm | The new version runs on the same port, with the same servers and session | walk with two packed versions and a registry of our own |
| AC-2 | npm fails; the version is not there | The reason is shown; the old one runs on, without a restart | core test, walk |
| AC-3 | The new version does not start | The old one is back and says so | walk |
| AC-4 | npx, repository, another installer, no npm, a folder of root | No button; reason and command | core and web tests |
| AC-5 | A request with another version, a second one, without sign-in | 409, 409, 401 | core test |
| AC-6 | `mcpier update`, `--check` | As the button; only looks | CLI test, walk |

## Concerns

The rule "MCPier never updates itself" (decision D-091) gets an exception by a click; the owner asked for it.

## Questions for the owner

None open. The details were left to Claude (owner, 2026-12-29).

## Revisions

- 2026-12-29, after the review of the finished change (Claude; the owner left the details): no button for MCPier in the
  foreground; the two sentences on what npm does in the middle of an installation were wrong and are corrected.

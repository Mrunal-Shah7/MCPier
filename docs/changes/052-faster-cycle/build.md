# Build note: the faster development cycle (TR-105)

Branch `chore/faster-cycle`, from `development` at `c7725ab`. Built 2027-01-01. Merged as PR 60, straight into `main` on the owner's word;
`development` gets it from there.

## Problem

Changes took long, and much of it was not work. Measured on the session logs of this and two other projects on
2026-12-30: the builder, the verifier and the last look before a pull request each ran the same checks; sessions slept
or polled while a run went on; and a full change stopped for the owner up to ten times.

## Cause

The kit asked for it: checks "for each app" in three places, a question before every EGM review and after it, separate
approvals for the intent and the spec, and no rule on waiting.

## Change

The kit's own change is `f5a152c` in its repository. The owner left out one proposal, fewer EGM reviews: every spec and
every plan still gets one.

- **Checks run once:** `scripts/check.mjs` (new) runs the changed modules' checks while building, and everything with
  `--full` once at the end. `scripts/check.config.json` names MCPier's modules. The verifier reads that run's output
  and walks the journey, at the same time as the reviewer.
- **Fewer stops:** the intent and the spec are approved together, questions come with the approval and a recommended
  answer, EGM runs without asking first, and Claude may push a task's own branch and open its pull request into
  `development`. Every merge, every pull request to `main` and every release still waits for the owner.
- **No idle waiting:** `scripts/guard-wait.mjs` (new, a hook) blocks long sleeps in the foreground and sleeping loops
  without a limit.
- **Paths:** `standard` (one `change.md`, approved once) for changes of behaviour that touch nothing risky, and
  `release` (the pull request is the record, no folder).
- **Docs check:** knows the new paths, guards pushes from PowerShell too, lets `git stash push` through, and ignores
  `egm/` folders left by other branches.
- **Kept from MCPier:** every command, convention and safety rule in `CLAUDE.md`, `development` before `main`, the
  do-not-report list in `REVIEW.md`, and all of `docs/testing.md`. `CLAUDE.md` adds how a test that only ran out of time
  is treated, and when the Linux run is needed.
- **`eslint.config.js`:** the two new kit scripts are ignored, like the kit's other scripts.

No product code changed, so no system review changes. Older documents keep their format; the new one applies from here.
TR-104 is marked as merged, which its own pull request had left open.

## How it was checked

- **Full check** (`c7725ab` with this change uncommitted on top, local, 10 minutes): type check, lint and format clean; 2,287 tests
  passed, 32 skipped, none failed; the website's 39 pages built, 0 problems, its tests passed. After it, only the list of
  modules and how `scripts/check.mjs` treats `*.md` files changed; the quick check passed on those.
- **Quick check:** passes on this change. For a trial, a blank line was added to a page of the website: it ran that module's
  checks and nothing of the gateway's tests, and the format check found the blank line. The page was put back.
- **The kit's scripts** (86 cases in the kit's repository): the paths and gates of the docs check, the push guard, the waits that
  are blocked and let through, and `scripts/check.mjs` with failures, a command that hangs, and one that leaves a daemon.
- `node scripts/check-docs.mjs`: no findings.

## Found while building

- `scripts/check.mjs` took every `*.md` file for a document, so a change to a page of the website would have been "nothing to
  check". Fixed here and in the kit: a file inside a named module always counts.
- `sessions-start.test.ts` ("list and revoke, as text and as JSON") ran out of its 30 seconds once while the modules were
  timed, and passed in the full check: the known time limits under load (TR-016).
- A change in `packages/core` runs core's tests in the quick check, not the command line's (4.5 minutes more); the full check
  has them.

## Not checked

- The new flow on a real change: the next one is the first.
- The quick check on a change in `core`, `cli` or `web`: their commands were timed by hand, not through the script.
- The Linux run: nothing that differs between the systems changed.

## Way back

Revert the merge. Changes made on the `standard` or `release` path by then would have to keep `scripts/check-docs.mjs`
as it is, since the old one does not know those paths.

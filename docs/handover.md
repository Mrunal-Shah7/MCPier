# Handover

_Where the work stopped and how to pick it up. Newest first; the next session reads "In progress" and the top
entry before anything else. This file keeps the latest five entries; older ones are in
[handover-archive.md](handover-archive.md)._

## In progress

_One line per open branch: `` `branch` `` (TR-nnn, change NNN): what is left. Added when the branch is cut,
removed after it merges._

- `chore/release-2.1.0` (TR-017, change 004): pack, smoke test, pull request; then the owner publishes.

## 2026-12-10 - Setting up the development cycle (TR-001)

- **Done:** filled in `CLAUDE.md`, `docs/system-map.md`, ten system reviews (`docs/system-review/01` to `10`),
  `docs/testing.md`, the smoke checklist and its first run (16 of 16 pass, `docs/runs/2026-12-10-smoke.md`), the
  docs index, `REVIEW.md`'s generated paths, triage TR-001 to TR-010, and a drift check (1 divergence, fixed).
  Merged the project's old `.gitignore` into the kit's: every old entry kept; `*.md` stays ignored except
  `README.md`, `CLAUDE.md`, `SDLC-GUIDE.md`, `REVIEW.md`, `docs/`, `evals/` and `.claude/`, so `SPEC.md`,
  `SPRINT-*.md` and `old-docs/` stay local (owner, 2026-12-10). `docs/design/mcpier-design-preview.html` shows as
  deleted: the owner had moved it to `old-docs/design/` before the setup.
- **Left for the owner:** the YOU rows Y-01 and Y-02 of the smoke checklist; bringing SPEC.md up to date (T-004).
  Answered the same day: SPEC.md is the intent, `main` needs no protection, `format:check` is not a gate, TR-008
  and TR-009 are bugs.
- **Next:** TR-002 (stale end-to-end test steps) and TR-004 (lint fails on the kit's `scripts/check-docs.mjs`), so
  that `pnpm test` and `pnpm lint` are green before the first full-path change.
- **Still running:** nothing. The dev gateway on port 47801 was stopped; its temporary folders were deleted. The
  built-in browser still has a tab on `127.0.0.1:47801` (signed out).
- **Settings changed and not put back:** none.
- **Slowed down by:**
  - The test guard (`MCPIER_TEST_FORBIDDEN_HOME`) also refuses Credential Manager, so Secrets and backup failed on a
    guarded dev gateway; the two-phase walk is now in `docs/testing.md`, "Before each run".
  - Credential Manager is shared with the owner's real install, so an unguarded dev gateway lists the real
    secrets; now a Safety rule in `CLAUDE.md`.
  - `pnpm test` takes about 5.5 minutes; run it in the background (not likely to need a rule).

<!--
Entry format. Copy it above the newest entry at the end of every session.

## YYYY-MM-DD - what the session was about (TR-nnn, PR n)

- **Done:** what changed and where it is written (change folder, pull request).
- **Left for the owner:** decisions, approvals, things only the owner can run.
- **Next:** the first thing the next session should do.
- **Still running:** servers, watchers, background jobs, or "nothing".
- **Settings changed and not put back:** or "none".
- **Slowed down by:**
  - what cost time (a missing tool, a wrong assumption, a step that had to be rediscovered), and where the rule
    that prevents it now lives (CLAUDE.md section, docs/testing.md), or "not likely to repeat".
-->

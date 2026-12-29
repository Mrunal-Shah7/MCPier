# Handover archive

_Entries moved from [handover.md](handover.md) once it holds more than five, newest first, unchanged._

## 2026-12-27 - MCPier runs on Linux (TR-075, change 031)

- **Done:** `development` pushed. The plan of 031 written, reviewed with EGM (53 points, all fixed) and agreed; built on `feature/linux`, tested on
  Ubuntu 24.04 in WSL and on Windows, walked, and checked by the reviewer and the verifier. Merged onto `development`. TR-076 fixed on the way.
- **Left for the owner:** something to discuss before the next work starts (owner, 2026-12-27). Later, on a server: one restart with nobody
  signed in, and the `ssh -L` tunnel.
- **Next:** TR-082 and TR-083, two older bugs; the plan of 030 (more clients); the spec of 034 (own skills), whose questions the owner has answered.
  014 (hosted gateway) and the laptop link are parked (owner, 2026-12-27: "drop the hosted MCPier option for now and finish all the
  other features").
- **Still running:** nothing. `/var/tmp/mcpier-try` (Node 24 for the Linux tests) stays in the owner's Ubuntu.
- **Settings changed and not put back:** none.
- **Slowed down by:**
  - The usage limit stopped the verifier once.
  - User services in WSL end with the last command: a walk needs one command held open.
  - WSL adds the Windows `PATH`, so a script there finds the Windows pnpm first.

## 2026-12-27 - The owner can edit what MCPier's own tools tell the model (TR-071, TR-078, TR-080, TR-081, changes 028, 033 and 035)

- **Done:** change 033 finished: tests, CLI, dashboard panel, documents. Walked, with a real Claude Code quoting both edited
  texts; the verifier's and the reviewer's points fixed. The plan of 028 written, reviewed with EGM, its 44 points fixed, and agreed. That
  review found TR-081, fixed as change 035. 028 is built, reviewed and shown in Claude Code, natively and through
  `load_skill`. All three are merged onto `development`.
- **Left for the owner:** nothing.
- **Next:** the plan of 031 (Linux), before 014; the open questions of 034; 031 before 014; 030 at any time.
  TR-076, an end-to-end test that fails now and then.
- **Still running:** nothing.
- **Settings changed and not put back:** none.
- **Slowed down by:**
  - The usage limit ended the session twice in the middle of the work, and stopped the Claude Code check until it reset.
  - Another program loaded the machine for an hour: two full test runs had 13 and 22 failures, nearly all time limits.
  - Two halves of the dashboard's tests at once overload the machine: tests time out that pass alone.

## 2026-12-26 - Specs for five features, and tool change notices built (TR-047, TR-071 to TR-076, changes 014 and 028 to 031)

- **Done:** the owner's questions about other gateways, server skills and hosting answered in a
  [research note](research/2026-12-26-gateways-skills-hosting.md). Five intents and five specs accepted by the
  owner, after an EGM review of each spec. The plan of 029 reviewed with EGM and agreed; 029 built, tested and walked,
  the upgrade from 2.5.0 included. It is merged onto `development`, and so is the MCP SDK 2.6.0 (032).
- **Left for the owner:** nothing.
- **Next:** 033's spec (EGM review, approval, plan). Then 028, whose SDK upgrade is done, and 034, whose intent has open
  questions; 031 before 014; 030 at any time.
  TR-076, an end-to-end test that fails now and then.
- **Still running:** nothing.
- **Settings changed and not put back:** none.
- **Slowed down by:**
  - A session ended in the middle of the EGM reviews of 014 and 031, with no handover entry.
  - `scripts/egm-root.mjs` does not find EGM from a worktree; the main checkout's copy of the script does.

## 2026-12-25 - The debug run finished, 2.5.0 published (TR-067 to TR-070, changes 025 to 027)

- **Done:** the spec and plan of change 026 reviewed with EGM and accepted by the owner; built, tested and walked. Tests added
  for the seven fixes of change 025 that had none. Two more bugs found and fixed (TR-068, TR-069). Merged (PR 40).
  2.5.0 merged (PR 41) and published by the owner; the owner's gateway answers as 2.5.0.
- **Left for the owner:** nothing.
- **Next:** nothing open. Three script tests give their fixture server only 300 ms and fail on a busy machine (TR-016).
- **Still running:** nothing. The test gateway is stopped and its folder removed.
- **Settings changed and not put back:** none.
- **Slowed down by:**
  - The full test run takes 7 to 9 minutes, and a few tests time out in it when the machine is busy.
  - Another session's checkout under `.claude/worktrees` broke lint until ESLint was told to skip it.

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

## 2026-12-24 - The debug run and its fixes (TR-059 to TR-067, changes 025 and 026)

- **Done:** 59 bugs found; 55 fixed on `fix/debug-run-59` with tests (change 025). The other four change behaviour: intent
  and spec written (change 026).
- **Left for the owner:** the go-ahead to commit and open the pull request; the plan of change 026, and
  whether to run EGM on it; `npm publish` of 2.4.0, or of a release with these fixes instead.
- **Next:** change 026 once its plan is agreed (done on 2026-12-25).
- **Still running:** nothing. The test gateway is stopped and its folder removed.
- **Settings changed and not put back:** the owner's `config.json` has an empty `profiles` list from the walk.
- **Slowed down by:**
  - The dashboard tests' one-second waits (TR-016); raised to five, which ended most random failures.
  - The push guard also stops `git stash push` while the docs have errors.

## 2026-12-20 - The redesign and its logo (TR-045, TR-046, changes 012 and 013)

- **Done:** the owner's prototype `MCPier-redesign.html` applied to every dashboard page and its SVG mark used as
  the logo everywhere (change 012, light). Change 013 (full; intent, spec and plan accepted by the owner, EGM
  skipped) built: Servers as a table or grid (remembered in `settings.serversView`) with search, a notifications
  drawer replacing the header pills, a Refresh button, Settings and Clients in tabs. Full suite 1681 passed,
  1 failed (TR-016, also fails on `main`); type check, lint and docs check clean; walked on a test gateway. README
  screenshots retaken from a fixture-only gateway. Hosted MCPier (TR-047) handed to its own session, which writes
  change 014's intent and a feasibility note.
- **Left for the owner:** review the pull request; approve change 014's intent when that session reports;
  `MCPier-redesign.html` and `Logo.png` stay untracked in the root (`pnpm format:check` flags the first).
- **Next:** change 014 (hosted gateway) once its intent is accepted; TR-016.
- **Still running:** nothing. Test gateways stopped, their data folders and the fixtures stopped and removed.
- **Settings changed and not put back:** none.
- **Slowed down by:**
  - The prototype is one 216 KB file with embedded fonts; its data URIs had to be stripped to read it.
  - Three tests pin colour values, so a restyle has to update them (found only by the full suite).
  - TR-016's timing failures needed runs on a `main` worktree to tell them apart from this change.
  - A screenshot gateway started without `MCPIER_TEST_FORBIDDEN_HOME` read (not wrote) the real client config
    files: `MCPIER_TEST_CLIENT_ROOT` is honoured only under the test guard. Walks need both variables.

## 2026-12-15 - The official logo and images in results (TR-042, TR-043, changes 009 and 010)

- **Done:** the owner's `Logo.png` as favicon, sidebar brand, sign-in and status pages' mark and README header
  (change 010, light). Images from tool results kept apart from the 64 KB text limit, up to 2 MB per call, served by
  `GET /api/calls/:id/images/:index` and drawn in the call detail and a script's detail; the Tester's drawing proved
  with a real PNG (change 009, full: intent, spec and plan approved by the owner, EGM skipped by the owner). Both
  walked in Chrome; merged as PR 28 (merge `f4b31c5`).
- **Left for the owner:** a release with these changes, if wanted; `Logo.png` (4.7 MB) is still untracked in the
  repository root (only the resized copies are committed); the not-checked lists in both build notes (JPEG, GIF,
  WebP from a real server; a real MCP client; the light theme).
- **Next:** TR-016, now also seen in `apps/web/test/code-mode.test.tsx` ("an error shows its position"); TR-035;
  TR-003.
- **Still running:** nothing. The test gateway is stopped, its data folder deleted, Chrome's tabs closed.
- **Settings changed and not put back:** none.
- **Slowed down by:**
  - `gh` is not installed, so the pull requests went through MCPier's GitHub server.
  - `pnpm test` was first run only after the logo change was called built, so the package test's refusal of the
    new files was found a change later.
  - The full suite's timing failures (TR-016) needed a rerun of each file alone to tell them apart.

## 2026-12-11 - Fixing the dashboard review's findings (TR-019 to TR-035, change 005)

- **Done:** reviewed every dashboard screen (TR-018, [run](runs/2026-12-11-ui-review.md)); fixed TR-019 to TR-034
  with the open TR-007 to TR-010 and TR-015 on `fix/ui-review` (change 005: intent, spec, plan, build note); walked
  them ([run](runs/2026-12-11-ui-review-fixes.md)); full suite green (1644 passed). Also fixed two tests broken
  since the 2.1.0 release (they expected 2.0.0).
- **Left for the owner:** the assumptions A-1 to A-6 in `changes/005-ui-review-fixes/spec.md` (written without
  the owner); an EGM review of that spec and plan if wanted; publishing 2.1.0 (merged as PR 22 on 2026-12-11).
- **Next:** TR-035 (an unexplained browser-side stall), TR-016 and TR-003 (flaky tests).
- **Still running:** nothing. The test gateway, fixtures and walk folder are gone; Chrome's tab is closed.
- **Settings changed and not put back:** none.
- **Slowed down by:**
  - The test guard also refuses Credential Manager for Paste JSON's preview, so its rename could not be walked.
  - `pnpm test` was not run after the version bump in PR 21, so two version tests sat broken on `main`.
  - The Chrome tab was lost mid-walk (a new sign-in was needed).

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

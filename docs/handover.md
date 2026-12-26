# Handover

_Where the work stopped and how to pick it up. Newest first; the next session reads "In progress" and the top
entry before anything else. This file keeps the latest five entries; older ones are in
[handover-archive.md](handover-archive.md)._

## In progress

_One line per open branch: `` `branch` `` (TR-nnn, change NNN): what is left. Added when the branch is cut,
removed after it merges._

- `development`, from `main`: changes 014 and 028 to 031 are merged onto it and tested there together. Only then does it go
  to `main` (owner, 2026-12-26). 033 (TR-078) and 034 (TR-079) joined them the same day. Branches for these changes are cut from it. On it so far: 029 (TR-073,
  `feature/tool-changes`), 032 (TR-077, `chore/mcp-sdk-2.6.0`) and the documents of the others.
- `feature/meta-tool-texts` (TR-078, TR-080, change 033), from `development`: building, not pushed. Plan steps 1 to 4 are
  coded (texts moved, endpoint, route, merge, backup preview). Left: core tests for AC-2 to AC-8 and AC-10, steps 5 (CLI) to
  7 (docs), the full checks, the walk, the verifier.

Change 027 (TR-070) is merged and 2.5.0 is published (PR 41).

Changes 025 and 026 (TR-059 to TR-069) are merged (PR 40) and released in 2.5.0.

Change 024 (TR-058) is merged and 2.4.0 is published (PR 39).

Changes 022 and 023 (TR-056, TR-057) are merged (PR 38) and change 021 (TR-055) is merged (PR 37), to be
released in 2.4.0. 2.3.2 is published (PR 36).

Change 019 (TR-053) is merged (PR 35), to be released in 2.3.2. 2.3.1 is published (PR 34).

Changes 016 and 017 (TR-049, TR-050) are merged (PR 33) and released in 2.3.1. 2.3.0 is published (PR 33's
first commit; changes 012, 013 and 015).

Changes 012 and 013 (TR-045, TR-046) are merged (PR 31; recorded in PR 32) and released in 2.3.0. 2.2.0 is published (PR 30).

Changes 009 (TR-043) and 010 (TR-042) are merged (PR 28) and released in 2.2.0. 2.1.2 is published (PR 26).

Change 007 (TR-040) is merged (PR 25); AC-7 against real GitHub is left for the owner after the release.

2.1.1 is published (PR 24).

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

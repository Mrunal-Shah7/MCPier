# Handover

_Where the work stopped and how to pick it up. Newest first; the next session reads "In progress" and the top
entry before anything else. This file keeps the latest five entries; older ones are in
[handover-archive.md](handover-archive.md)._

## In progress

_One line per open branch: `` `branch` `` (TR-nnn, change NNN): what is left. Added when the branch is cut,
removed after it merges._

- `development`, from `main`: changes 028 to 031 are merged onto it and tested there together. Only then does it go
  to `main` (owner, 2026-12-26). 033 (TR-078) and 034 (TR-079) joined them the same day. Branches for these changes are cut from it. On it so far: 029 (TR-073,
  `feature/tool-changes`), 032 (TR-077, `chore/mcp-sdk-2.6.0`), 033 and 035
  (TR-078, TR-080, TR-081, `feature/meta-tool-texts`), 028 (TR-071, `feature/server-skills`), 031 (TR-075, TR-076, `feature/linux`), the website (036, TR-085, PR 43) and the documents of the others.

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

## 2026-12-27 - The website built, first part (TR-085, change 036)

- **Done:** the landing page, documentation, changelog, files for search engines, build check, workflow and the server's program, on `feature/website`, merged as PR 43 on 2026-12-28; AC-9's two trials done there. `main` then merged into `development`. The design matches the original in
  126 pictures. Text corrected for 2.5.0 ([corrections](changes/036-website/corrections.md)). Reviewer and verifier done, their findings fixed.
- **Left for the owner:** whether to take new dashboard screenshots (they show `v2.2.0`).
- **Next:** the server, each step agreed first; the owner's steps at Cloudflare, Search Console, Bing and GitHub; then `feature/website-guides`, from `development`.
  The product's next work is in the entry below.
- **Still running:** nothing. The test gateway is stopped.
- **Settings changed and not put back:** none.
- **Slowed down by:**
  - The app closed three times in the middle of the work, once during a full test run.
  - The picture comparison takes five minutes, and drew differently with the graphics card on.
  - The app cannot follow the pull request: `gh` is not installed on this machine.
  - `main`'s handover did not say that newer work is on `development`.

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

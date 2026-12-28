# Handover

_Where the work stopped and how to pick it up. Newest first; the next session reads "In progress" and the top
entry before anything else. This file keeps the latest five entries; older ones are in
[handover-archive.md](handover-archive.md)._

## In progress

_One line per open branch: `` `branch` `` (TR-nnn, change NNN): what is left. Added when the branch is cut,
removed after it merges._

- `fix/site-server-ubuntu` (TR-096, change 045): the server's setup, step by step; then the merge.

Changes 040 to 044 (TR-087, TR-088, TR-091, TR-093 to TR-095) are merged (PR 49), not on npm yet.

Change 039 (TR-092) is merged (PR 47).

Change 038 (TR-089, TR-090) is merged (PR 45) and 2.6.0 is published.

Changes 028 to 037 came to `main` together on 2026-12-28 (PR 44), Linux included. They are on npm
since 2.6.0.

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

## 2026-12-28 - Export, backup choice, Copilot, and a look at the server (TR-087, TR-088, TR-091, TR-093 to TR-095, changes 040 to 044)

- **Done:** 2.6.0's website text merged (PR 47, PR 48). On `feature/export-and-backup-choices`: long dialogs stay in the window, the call log can be exported, a backup can leave
  secrets out, GitHub Copilot is a client, Cursor is shown as Grok Build, pnpm and undici updated. A fresh reader's findings are fixed. The website's server was looked at, read-only:
  its nginx file is the one our new one was made from, and nothing is in the way of the setup. On 2026-12-29 the owner chose a simpler setup: one folder, pulled by hand (change 045).
- **Left for the owner:** the go-ahead for each step of the server's setup.
- **Next:** the setup in [apps/site/server/README.md](../apps/site/server/README.md); then a release with this branch, and after it the website's text and new pictures.
- **Still running:** nothing. `/var/tmp/mcpier-try` (Node 24 for the Linux tests) stays in the owner's Ubuntu.
- **Settings changed and not put back:** none.
- **Slowed down by:**
  - Another program used the whole processor: full Windows runs took twice as long, and time limits failed.
  - Files edited while a full run was going made that run worthless.
  - pnpm waited for ever when it should fetch its next version without that version in the lock file.

## 2026-12-28 - Release 2.6.0 prepared, with safer dependencies (TR-089, TR-090, change 038)

- **Done:** 2.6.0 packed and tried on Windows and Ubuntu; the upgrade from 2.5.0 and the way back walked. The audit before packing
  found that an argument for a `.cmd` launcher could run a command on Windows (`cross-spawn`), in 2.5.0 too: fixed by an update, with a test.
  Published by the owner. The website's update for 2.6.0 is built (change 039).
- **Left for the owner:** updating their own gateway to 2.6.0; TR-087 (which name to show for Cursor).
- **Next:** the website's
  server, each step agreed first. TR-091 (pnpm and the website's build tools), TR-088 before February 2027.
- **Still running:** nothing.
- **Settings changed and not put back:** none.
- **Slowed down by:**
  - The two full test runs at once on one machine: time limits fail that pass alone.
  - `pnpm audit` was not part of preparing a release until now, so the findings came as a surprise.

## 2026-12-28 - More clients, your own skills, the website's second part, everything on `main` (changes 030, 034, 036, 037)

- **Done, by Claude alone while the owner slept** (owner: work on autopilot, take the suggested answers, merge to `main`): TR-082 and TR-083 and, found on the way,
  TR-086 (change 037); Apply and Import for Devin (once Windsurf), Cline and OpenCode (change 030); your own skills (change 034); guides, comparisons and new pictures
  for the website (change 036, second part). Each reviewed by a fresh reader, whose findings are fixed. Merged onto `development`, tested there together, then to `main`.
  Windows: 2,236 passed, one test and one clean-up step over their time limit, both files pass alone. Ubuntu 24.04: 1,818 passed, none failed.
- **Left for the owner:** look at what was decided: "Decided for the owner" in [034's spec](changes/034-own-skills/spec.md), "Second part" in [036's build note](changes/036-website/build.md);
  TR-087 (which name to show for Cursor, now Grok Build); the go-ahead for the next version on npm.
- **Next:** the website's server, each step agreed first; the owner's steps at Cloudflare, Search Console, Bing and GitHub; TR-088 (VS Code and Copilot's new file, before
  February 2027). After the next `npm publish`: the website's changelog page and documentation, Linux included.
- **Still running:** nothing. The test gateways are stopped.
- **Settings changed and not put back:** none.
- **Slowed down by:**
  - Prettier started in `apps/site` does not read the root's ignore list and reformatted the original page and the documentation. Start it from the root.
  - Under the test guard a gateway reaches neither GitHub nor the Credential Manager, so a backup and a skill from the real GitHub cannot be walked.
  - `gh` is not installed; pull requests go through the GitHub server in the owner's MCPier.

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

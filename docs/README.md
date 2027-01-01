# MCPier docs

_Index. Start with the [system map](system-map.md), then [handover.md](handover.md) for where the work stopped.
How the cycle works and every format: [../SDLC-GUIDE.md](../SDLC-GUIDE.md)._

## How the pieces fit

| File or folder | Holds | Written when |
|---|---|---|
| `../CLAUDE.md` | The rules every session follows | A rule is learned or stops applying |
| [../SDLC-GUIDE.md](../SDLC-GUIDE.md) | The cycle, the formats, the rules for changing them | The way of working changes |
| [../REVIEW.md](../REVIEW.md) | How pull requests are reviewed | Monthly tuning |
| [system-map.md](system-map.md) | Profile, parts, data, running, testing, deploying | Any of those changes |
| [triage.md](triage.md) | Every incoming task, sorted | Before any work |
| [changes/](changes/) | One folder per change: `change.md`, or intent, spec and plan; the build note | As the change moves through the cycle |
| [system-review/](system-review/README.md) | How each module behaves: the source of truth | Before and with every change to the module |
| [system-review/checklists/](system-review/checklists/README.md) | Hands-on test scripts | With the review; when a row is missing |
| [testing.md](testing.md) | How hands-on checks are done | The tools or setup change |
| [runs/](runs/README.md) | One log per checklist run | After each run |
| [lessons.md](lessons.md) | What real use taught, and the rule from each | After a production incident is fixed |
| [handover.md](handover.md) | Open branches and the latest five sessions | A branch is cut or merges; every session's end |
| [handover-archive.md](handover-archive.md) | Older handover entries | handover.md passes five entries |
| [research/](research/2026-12-26-gateways-skills-hosting.md) | Dated notes on other products and standards; not decisions | The owner asks for research |
| `reference/` | Longer background: architecture, data model, API summary | They drift from the code |
| `../scripts/check-docs.mjs` | Checks the docs against each other and git | A check is wrong or missing |
| `../scripts/check.mjs`, `check.config.json` | Runs the product's checks: the changed modules, or all | A module or a check is added |

## Product documents

_The documents the product started from. They say what is intended until a change is built; then its system
review says what is true. They are the owner's: changed only on the owner's word (SDLC-GUIDE.md, 7.18)._

| Document | What it is | Owner | Last agreed | EGM review |
|---|---|---|---|---|
| `../SPEC.md` (local only, git-ignored) | The specification up to 2.0.0, with its changelog | Owner | 2026-10-28 (Sprint 10) | not reviewed |
| `../README.md` | The user-facing feature list, install and commands; the only description of approvals, firewall, chat sign-in, cards, accounts and backup | Owner | 2026-12-10 (PR 17) | not reviewed |
| `../old-docs/` (local only) | Decision records (`DECISIONS.md`, D-001 to D-121), the v1 acceptance checklist, sprint notes and bugs, and the design preview (`old-docs/design/mcpier-design-preview.html`, moved from `docs/design/`) | Owner | 2026-10-28 | not reviewed |
| `../old-docs/sprints/SPRINT-*.md` (local only) | The sprint prompts 1 to 10, beside their notes and bugs | Owner | 2026-10-28 | not reviewed |

## Changes (`changes/`)

_One line per change folder, newest first: number, title, triage IDs, path, status. Added when the folder is
created._

- 052, The faster development cycle, TR-105, light, [changes/052-faster-cycle](changes/052-faster-cycle/build.md): built (`chore/faster-cycle`).

- 037, Undo leaves nothing behind; a finished sign-in is not called unfinished, TR-082, TR-083, TR-086, light, [changes/037-undo-and-sign-in](changes/037-undo-and-sign-in/build.md): merged (PR 44).
- 051, The website and the README for 2.7.0, TR-103, light, [changes/051-website-2-7-0](changes/051-website-2-7-0/build.md): merged (PR 56).
- 050, Release 2.7.0, TR-102, light, [changes/050-release-2-7-0](changes/050-release-2-7-0/build.md): merged (PR 54, PR 55).
- 049, Update MCPier from the dashboard, TR-101, full, [changes/049-update-from-dashboard](changes/049-update-from-dashboard/spec.md): merged (PR 53).
- 048, Back to Servers after pasting JSON, TR-100, light, [changes/048-back-after-paste](changes/048-back-after-paste/build.md): merged (PR 53).
- 047, A finished sign-in closes its window, TR-099, light, [changes/047-sign-in-tab-closes](changes/047-sign-in-tab-closes/build.md): merged (PR 53).
- 046, Official servers first in the registry, TR-098, full, [changes/046-official-registry-servers](changes/046-official-registry-servers/spec.md): merged (PR 53).
- 045, The website on the server is one folder, TR-096, light, [changes/045-site-server-one-folder](changes/045-site-server-one-folder/build.md): merged (PR 51).
- 044, pnpm and the website's build tools updated, TR-091, light, [changes/044-build-tools-update](changes/044-build-tools-update/build.md): merged (PR 49).
- 043, Copilot as a client, and Grok Build's name, TR-087, TR-088, full, [changes/043-copilot-client](changes/043-copilot-client/build.md): merged (PR 49).
- 042, A backup with or without secrets, TR-095, full, [changes/042-backup-without-secrets](changes/042-backup-without-secrets/build.md): merged (PR 49).
- 041, Export the call log, TR-094, full, [changes/041-call-log-export](changes/041-call-log-export/build.md): merged (PR 49).
- 040, Long dialogs stay on the page, TR-093, light, [changes/040-add-skill-dialog](changes/040-add-skill-dialog/build.md): merged (PR 49).
- 039, The website says what 2.6.0 does, TR-092, light, [changes/039-website-2-6-0](changes/039-website-2-6-0/build.md): merged (PR 47).
- 038, Release 2.6.0, TR-089, TR-090, light, [changes/038-release-2-6-0](changes/038-release-2-6-0/build.md): merged (PR 45).
- 036, A website people and AI searches can find, TR-085, full, [changes/036-website](changes/036-website/build.md): merged (PR 43, PR 44).
- 035, Hear that a server's tools changed on the newer protocol, TR-081, light, [changes/035-tool-change-notices](changes/035-tool-change-notices/build.md): merged (PR 44).
- 034, Add your own skills, TR-079, full, [changes/034-own-skills](changes/034-own-skills/build.md): merged (PR 44).
- 033, See and edit what MCPier's own tools tell the model, TR-078, full, [changes/033-meta-tool-texts](changes/033-meta-tool-texts/build.md): merged (PR 44).
- 032, MCP SDK 2.6.0, TR-077, light, [changes/032-mcp-sdk-2-6](changes/032-mcp-sdk-2-6/build.md): merged (PR 44).
- 031, MCPier on Linux, TR-075, full, [changes/031-linux](changes/031-linux/build.md): merged (PR 44).
- 030, Apply and Import for more clients, TR-074, full, [changes/030-more-clients](changes/030-more-clients/build.md): merged (PR 44).
- 029, Tell the owner when a server's tools change, TR-073, full, [changes/029-tool-change-review](changes/029-tool-change-review/build.md): merged (PR 44).
- 028, Skills and instructions that come with MCP servers, TR-071, full, [changes/028-server-skills](changes/028-server-skills/build.md): merged (PR 44).
- 027, Release 2.5.0, TR-070, light, [changes/027-release-2-5-0](changes/027-release-2-5-0/build.md): merged (PR 41).
- 026, Four debug-run bugs that change behaviour, TR-067, full, [changes/026-debug-run-behaviour](changes/026-debug-run-behaviour/build.md): merged (PR 40).
- 025, The bugs of the debug run, TR-059 to TR-066, TR-068, TR-069, light, [changes/025-debug-run-fixes](changes/025-debug-run-fixes/build.md): merged (PR 40).
- 024, Release 2.4.0, TR-058, light, [changes/024-release-2-4-0](changes/024-release-2-4-0/build.md): merged (PR 39).
- 023, Sign in another browser from the dashboard, TR-057, full, [changes/023-sign-in-another-browser](changes/023-sign-in-another-browser/build.md): merged (PR 38).
- 022, Accounts with their own way of signing in, TR-056, full, [changes/022-account-auth-types](changes/022-account-auth-types/build.md): merged (PR 38).
- 021, Microsoft 365 sign-in refused with AADSTS9010010, TR-055, light, [changes/021-oauth-no-resource](changes/021-oauth-no-resource/build.md): merged (PR 37).
- 020, Release 2.3.2, TR-054, light, [changes/020-release-2-3-2](changes/020-release-2-3-2/build.md): merged (PR 36).
- 019, Microsoft 365 sign-in sends `prompt` twice, TR-053, light, [changes/019-duplicate-prompt](changes/019-duplicate-prompt/build.md): merged (PR 35).
- 018, Release 2.3.1, TR-052, light, [changes/018-release-2-3-1](changes/018-release-2-3-1/build.md): merged (PR 34).
- 017, Dashboard polish after the redesign, TR-050, light, [changes/017-dashboard-polish](changes/017-dashboard-polish/build.md): merged (PR 33).
- 016, Server icons blank on the redesigned dashboard, TR-049, light, [changes/016-icon-tiles](changes/016-icon-tiles/build.md): merged (PR 33).
- 015, Release 2.3.0, TR-048, light, [changes/015-release-2-3-0](changes/015-release-2-3-0/build.md): merged (PR 33).
- 014, A self-hosted MCPier for all the owner's devices, TR-047, full, [changes/014-hosted-gateway](changes/014-hosted-gateway/spec.md): spec accepted, parked (owner, 2026-12-27).
- 013, The redesign's new features, TR-046, full, [changes/013-redesign-features](changes/013-redesign-features/build.md): merged (PR 31).
- 012, The redesign and its logo, TR-045, light, [changes/012-redesign](changes/012-redesign/build.md): merged (PR 31).
- 011, Release 2.2.0, TR-044, light, [changes/011-release-2-2-0](changes/011-release-2-2-0/build.md): merged (PR 30).
- 010, The official logo, TR-042, light, [changes/010-official-logo](changes/010-official-logo/build.md): merged (PR 28).
- 009, Images in the Tester and call log, TR-043, full, [changes/009-images-in-results](changes/009-images-in-results/build.md): merged (PR 28).
- 008, Release 2.1.2, TR-041, light, [changes/008-release-2-1-2](changes/008-release-2-1-2/build.md): merged (PR 26).
- 007, Cards setting also stops the claim to servers, TR-040, full, [changes/007-cards-switch-upstream](changes/007-cards-switch-upstream/build.md): merged (PR 25).
- 006, Release 2.1.1, TR-038, light, [changes/006-release-2-1-1](changes/006-release-2-1-1/build.md): merged (PR 24).
- 005, Fix what the dashboard review found, TR-019 to TR-034 with TR-007 to TR-010 and TR-015, full, [changes/005-ui-review-fixes](changes/005-ui-review-fixes/build.md): merged (PR 22).
- 004, Release 2.1.0, TR-017, light, [changes/004-release-2-1-0](changes/004-release-2-1-0/build.md): merged (PR 21), not published yet.
- 003, Make the checks pass, TR-002 TR-004 TR-005, light, [changes/003-green-checks](changes/003-green-checks/build.md): merged (PR 20).
- 002, Approvals and restore fixes, TR-011 to TR-014, light, [changes/002-approvals-restore-fixes](changes/002-approvals-restore-fixes/build.md): merged (PR 19).
- 001, Set up the development cycle, TR-001, light, [changes/001-sdlc-setup](changes/001-sdlc-setup/build.md): merged (PR 18).

## System review (`system-review/`)

| # | Module | Status |
|---|---|---|
| 01 | [Servers](system-review/01-servers.md) | From the code, 2026-12-10; smoke-walked |
| 02 | [Sign-in and secrets](system-review/02-sign-in-and-secrets.md) | From the code, 2026-12-10; smoke-walked; 1 problem |
| 03 | [Client endpoint and meta-tools](system-review/03-client-endpoint-and-meta-tools.md) | From the code, 2026-12-10; smoke-walked |
| 04 | [Code mode](system-review/04-code-mode.md) | From the code, 2026-12-10; smoke-walked |
| 05 | [Approvals and firewall](system-review/05-approvals-and-firewall.md) | From the code, 2026-12-10; settings seen only |
| 06 | [Call log and usage](system-review/06-call-log-and-usage.md) | From the code, 2026-12-10; smoke-walked; 1 problem |
| 07 | [Profiles](system-review/07-profiles.md) | From the code, 2026-12-10; smoke-walked |
| 08 | [Clients and registry](system-review/08-clients-and-registry.md) | From the code, 2026-12-10; smoke-walked; 3 problems |
| 09 | [Backup and restore](system-review/09-backup-and-restore.md) | From the code, 2026-12-10; CLI walked |
| 10 | [Platform](system-review/10-platform.md) | From the code, 2026-12-10; smoke-walked; 2 problems |
| 11 | [Website](system-review/11-website.md) | Written with change 036, 2026-12-27; not live yet |

## Questions

_Every open question, grouped by topic, each pointing at the document that holds the details. When answered:
write the answer into that document and remove the line here._

None open. Answered 2026-12-15: change 009 has no total cap on stored images, and a script's detail shows its
inner calls' images. Answered 2026-12-10: SPEC.md stays the statement of intent (TR-006); `main` needs no protection;
`format:check` fails only because of CRLF checkouts (TR-005, reopened 2026-12-11); TR-008 and TR-009 are bugs.

## Later work (agreed, not scheduled)

_Each gets a triage line when it is picked up._

| ID | What | Why |
|---|---|---|
| T-001 | CI that runs install, type check, lint and tests on every pull request | Nothing runs the gateway's checks before a merge today; the only workflow is the website's |
| T-002 | A written and practised rollback for an npm release (`npm deprecate`, a fixed patch) | A bad release reaches every user who updates |
| T-003 | A reproducible seed for hands-on walks (a script that builds a dev data directory with fixture servers) | `.dev-home/` is hand-made; each walk rebuilds its data by hand |
| T-004 | Bring SPEC.md up to date with the features merged after 2.0.0 (approvals, firewall, chat sign-in, cards, accounts, backup), on the owner's word | SPEC.md is the statement of intent but stops at 2.0.0 |

## Drift checks

_One row per check of the system reviews against the code (drift-check skill), newest first. The reports
themselves are in `drift/`, which git ignores._

| Date | Modules | Divergences | Triage |
|---|---|---|---|
| 2026-12-10 | 01 to 10 | 1 (review 03 named two of the three Tools tabs; review corrected) | none |

## Runs (`runs/`)

_One line per run, newest first: date, checklist, build, result in a sentence, triage IDs it opened._

- 2026-12-11, [Walk of change 005](runs/2026-12-11-ui-review-fixes.md), `fix/ui-review`: 11 pass, 1 blocked (paste
  preview needs Credential Manager); two slips found and fixed during the walk; TR-035.
- 2026-12-11, [UI review](runs/2026-12-11-ui-review.md), `main` b1d6b1b: 15 findings across every screen; TR-019 to
  TR-033.
- 2026-12-10, [00-smoke](runs/2026-12-10-smoke.md), `main` 35e5bfe: 16 of 16 pass; TR-002, TR-007, TR-008, TR-009,
  TR-010.

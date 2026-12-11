# Build note: Set up the development cycle (TR-001)

Branch `chore/sdlc-setup`, from `main`. Built 2026-12-10. Merged as PR 18 (merge `fb7b541`).

## Problem

The development cycle kit (CLAUDE.md, SDLC-GUIDE.md, REVIEW.md, `docs/`, `.claude/skills/`, `scripts/check-docs.mjs`)
was copied into the repository with its templates empty, so nothing told a session how this project is built,
run, tested or released.

## Cause

What was missing: a project description, real commands, a system map, system reviews per module, a hands-on
testing guide and a smoke checklist.

## Change

- **Repository:**
  - `.gitignore`: the project's old entries kept; `*.md` still ignored except `README.md` and the cycle's documents;
    `old-docs/` ignored (owner, 2026-12-10). The design preview moved by the owner from `docs/design/` to
    `old-docs/design/` shows as deleted here.
  - The kit's files: `CLAUDE.md`, `SDLC-GUIDE.md`, `REVIEW.md`, `.claude/` (settings, skills, agents),
    `scripts/check-docs.mjs`, `scripts/egm-root.mjs`, `evals/README.md`.
- **Docs:** `CLAUDE.md` filled in; `docs/system-map.md`; system reviews 01 to 10; `docs/testing.md`; the smoke
  checklist; the first run log; `docs/README.md` (product documents, modules, later work, drift check, runs);
  `docs/triage.md` TR-001 to TR-010; `docs/handover.md`. No product code changed.

## How it was checked

- **Commands** (2026-12-10, before the docs were written): install passes; type check clean; lint fails with 2
  errors in `scripts/check-docs.mjs` (TR-004); tests 1603 passed, 8 failed, 9 skipped (TR-002, TR-003);
  `format:check` fails on 197 files (TR-005, not a gate). These are the state of `main`, not caused by this change.
- **Hands-on** (repository build, the built-in browser, a dev gateway on port 47801 with a temporary data folder):
  - **Smoke checklist:** 16 of 16 rows pass ([run](../../runs/2026-12-10-smoke.md)).
  - **The way back:** profile deleted, secret deleted, Apply undone, browser signed out, gateway stopped.
- **Drift check:** the reviews against the code, 1 divergence found and corrected (`docs/README.md`, Drift checks).
- **Docs check:** `node scripts/check-docs.mjs` prints `docs: no findings`.
- **Run log:** [2026-12-10-smoke.md](../../runs/2026-12-10-smoke.md).
- Test data created was removed: profile `smoke-test`, secret `mcpiertest-smoke` (checked with `mcpier secret
  list`), the temporary data and client folders.

## Found while building

- Opened TR-002 to TR-010 (failing checks, four product problems, SPEC.md's role).

## Not checked

- The two YOU rows of the smoke checklist (a real MCP client app; a real OAuth provider).
- Module 05 (approvals, firewall) was not exercised, only its settings seen.
- `pnpm package:pack` and the install smoke test were not run.

## Way back

Revert the merge commit. Only documents, ignore rules and the kit's scripts and skills change; no product data is
touched.

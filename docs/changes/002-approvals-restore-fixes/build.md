# Build note: Approvals and restore fixes from the review of PRs 1-17 (TR-011, TR-012, TR-013, TR-014)

Branch `fix/review-approvals-restore`, from `main`. Built 2026-12-11. Merged as PR 19 (merge `b2ca477`).

## Problem

A review on 2026-12-11 of everything merged since 2026-12-08 found four bugs:

- **TR-011:** a tool that needs approval, called inside a code-mode script, could never be approved in that run.
  The model saw a script timeout instead of "approve it in the dashboard".
- **TR-012:** one Approve in the dashboard ran every identical call waiting on the same request.
- **TR-013:** after an approved call's server asked a question of its own, the signed state could be replayed for
  15 minutes to run the tool again without asking.
- **TR-014:** a restore could overwrite secrets in Credential Manager and then fail to save the config, leaving
  the old secret values lost.

## Cause

- **TR-011:** inner calls waited `approvals.waitSeconds` (50 s by default, `packages/core/src/meta/meta-tools.ts`)
  while a script stops at 30 s (`CODE_MODE_LIMITS.timeoutMs`).
- **TR-012:** `ApprovalService.decide()` settled every waiter with "approved" (`packages/core/src/approvals/service.ts`).
- **TR-013:** the state signed `approval.approved: true` with nothing that could be used up
  (`packages/core/src/meta/meta-tools.ts`, `request-state.ts`).
- **TR-014:** `BackupService.restore()` stored secrets before the one `config.update`, which can still refuse the
  change (`packages/core/src/backup/service.ts`).

## Change

- **Gateway (`packages/core`):**
  - `src/code/sandbox.ts`: host calls get the script's deadline as a fourth argument.
  - `src/meta/execute.ts`: a script's tool call waits for approval at most until 1 s before the deadline
    (`APPROVAL_ANSWER_MARGIN_MS`), then the script gets `needs_input` with the dashboard message.
  - `src/meta/meta-tools.ts`: `CallToolOptions.approvalWaitMs` caps the dashboard wait; the approved upstream
    round carries a one-time ticket that the retry must use up, else the state is refused.
  - `src/meta/request-state.ts`: the signed state carries the ticket (`ar`).
  - `src/approvals/service.ts`: Approve once with several identical calls waiting releases one; the others keep
    waiting on the same request. `grantRound` and `useRound` issue and use the tickets (memory only, at most
    1,000, expiring with the state).
  - `src/backup/service.ts`: when the config save fails, every secret the restore stored is put back (or deleted
    if it did not exist before), then the error is raised.
- **Tests:** `packages/core/test/approvals.test.ts` (TR-012), `meta-tools.test.ts` (TR-013),
  `execute.test.ts` (TR-011), `backup.test.ts` (TR-014). Each failed before the fix (shown below).
- **Docs:** system reviews 04, 05 and 09; triage TR-011 to TR-014; TR-005 corrected (its cause is CRLF checkouts).

## How it was checked

- **Before the fix:** the four new tests failed: TR-012 and TR-013 on their assertions; TR-014 with
  `expected 'gh-abcdefgh' to be 'gh-here-old'`; TR-011 with `expected 2595 to be less than 2500`.
- **Commands** (2026-12-11, on this branch): `pnpm typecheck` clean. `pnpm lint`: the 2 known errors in
  `scripts/check-docs.mjs` only (TR-004), nothing in the changed files. `pnpm test`: 1610 passed, 9 failed, 5
  skipped. The 9: the 7 known end-to-end steps (TR-002); `apps/cli/test/account-commands.test.ts` (30 s timeout)
  and `apps/web/test/authorization.test.tsx` (region not found in time), both while the hands-on walk ran a
  gateway at the same time; run alone they pass (16 of 16). The four new tests pass.
- **Formatting:** the changed files were run through `pnpm exec prettier --write`.
- **Hands-on** (repository build, the built-in browser, a dev gateway on port 47801 with a temporary data folder,
  the stdio fixture with `echo` marked destructive, `approvals.mode destructive`):
  - **TR-011, script asking for approval:** Tester → Script, `tools.fixture__echo({ text: "walk" })` with the
    default 50 s wait: after 29.0 s the call answered `needs_input` with the dashboard message; the script
    finished OK at 29.2 s, inside its 30 s limit. The approval card appeared; Approve; the same script ran again
    and returned `"walk"` in 68 ms.
  - **The way back:** a third run asked again (the approval was used up); Deny on the card; `GET /api/approvals`
    then showed `{"pending":[],"always":[]}`.
  - **TR-014, failed restore** (CLI, without the test guard, secret `mcpiertest-restore` only): backed up a
    server using it, changed the secret here, set `logRetentionDays: 0` in the backup file, restored with
    `--overwrite-secret` and `--settings`: refused with "settings.logRetentionDays: must be at least 1", exit 1,
    and `secret list` still showed this computer's value (last four `alue`, not the backup's `1234`). With the
    file fixed, the same restore stored the backup's value (last four `1234`).
- Test data created was removed: secret `mcpiertest-restore` deleted (`secret list` count 0); servers and the
  temporary data folders deleted; gateway stopped.

## Found while building

- The approval message names port 47800 when the gateway runs on another port set by `MCPIER_PORT` (seen in the
  walk); the same environment-port problem as TR-009, added to that line.
- TR-005 was misread at setup: the committed files are Prettier-clean; the working tree has CRLF line endings
  from `core.autocrlf=true`. Corrected in triage.

## Not checked

- TR-012 and TR-013 by hand: they need concurrent identical calls, or a client replaying a state, which the
  dashboard cannot produce. The automated tests cover them.

## Way back

Revert the merge commit. No data format changes: a state issued before this change (without a ticket) is refused
once, and the client asks again.

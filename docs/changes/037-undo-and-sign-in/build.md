# Build note: Undo leaves nothing behind, and a finished sign-in is not called unfinished (TR-082, TR-083, TR-086)

Branch `fix/undo-and-sign-in`, from `development` at `cda8198`. Built 2026-12-28. Merged into `main` as PR 44.

## Problem

- **TR-083:** Undo of an Apply left an empty `mcpServers` in a client's file that had none before.
- **TR-082:** `mcpier auth login` now and then said "The sign-in to … did not finish" although it did.

## Cause

- **TR-083:** `planUndo` (`packages/core/src/clients/service.ts`) took MCPier's entry out again, but not the member that Apply had added to hold it.
- **TR-082:** `completeSignIn` (`packages/core/src/oauth/service.ts`) used up the waiting sign-in first and saved the tokens after the exchange with the provider.
  In between, the status said neither "waiting" nor "signed in", and the command took that for a failure. `status()` also read the saved
  sign-in before the waiting one, which left the same gap once more.

## Change

- **Undo:** a file that is still as the change left it gets its old bytes back, all of them. In a file that was edited since, the container goes when
  the change had added it and it is left empty; a comment or another server in it keeps it.
- **Sign-in:** one that is being finished counts as waiting until its tokens are saved or it has failed. The dashboard shows it the same way.
- **Docs:** system reviews 02 and 08.

## How it was checked

- **Before the fix** 8 of the new tests failed: seven kinds of files in `client-service.test.ts`, and in `oauth-api.test.ts` a status asked for all the time while a
  sign-in ends. After it they pass, with the OAuth, client and CLI sign-in tests around them, three times in a row.
- **Test changed on purpose:** "an entry edited since is flagged" expected the empty `mcpServers` in a file that was `{}` before, which is the bug itself.
- **Commands:** in the note of the merge to `main` ([handover](../../handover.md)): the full suite runs on `development` with everything on it.

- **Reviewer** (with change 030): 3 important findings, 5 nits, all fixed with tests. Undo of a Restore over an unreadable file always failed (a regression of this change); a file that Apply had made and the client
  had added to kept the empty container; and in change 030, Devin's `transport` was not compared.

## Found while building

- TR-086, older than this change: a sign-out during the moment in which a sign-in is finished did not stop it, and its tokens were saved. Fixed here too: it is cancelled, and the browser's page says so. The provider keeps the token it
  gave out until it expires.

## Not checked

- A sign-in at a real provider, and a real client's file: only the owner can.

## Way back

Revert the merge. No data changes.

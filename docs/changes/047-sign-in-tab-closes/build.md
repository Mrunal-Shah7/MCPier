# Build note: The window of a finished sign-in closes by itself (TR-099)

Branch `feature/update-and-registry`, from `development` at `524aca4`. Built 2026-12-29, merged (PR 53).

## Problem

After an OAuth sign-in the browser window stayed open with "You can close this tab."

## Cause

The page had no script (`packages/core/src/gateway/oauth-page.ts`).

## Change

- `packages/core/src/gateway/oauth-page.ts`, `app.ts`: the page of a sign-in that worked loads `/oauth/callback.js`, which closes the
  window after 1.5 seconds. The script is public and holds nothing; the page allows scripts of MCPier itself only.
- The page of a sign-in that failed has no script and stays, with its reason.

## How it was checked

- **Tests:** `oauth-flow.test.ts` (both pages), `security-review.test.ts` (the public route), `dashboard.test.ts` (Edge: a sign-in from the
  dashboard, and its window is gone).
- The full runs are in the note of [change 049](../049-update-from-dashboard/build.md).

## Found while building

- A browser closes only a window that a page opened. After a link from a chat or `mcpier auth login` the tab can stay, so the page
  says: "If it stays open, you can close it."

## Not checked

- A real provider; Firefox and Safari.

## Way back

Revert the merge.

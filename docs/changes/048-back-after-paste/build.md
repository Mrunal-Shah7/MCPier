# Build note: Back to the Servers page after pasted JSON (TR-100)

Branch `feature/update-and-registry`, from `development` at `524aca4`. Built 2026-12-29, merged (PR 53).

## Problem

After saving servers from pasted JSON the page stayed on the preview.

## Cause

`PasteJson` (`apps/web/src/pages/add-server.tsx`) only showed what it had saved.

## Change

- `apps/web/src/pages/add-server.tsx`: once everything is saved it goes to the Servers page. It stays when a server could not be saved, or when a
  part of the block was not taken: the reasons are on that page.

## How it was checked

- **Tests:** `add-server.test.tsx`: goes back; stays with an entry that was not taken.
- The full runs are in the note of [change 049](../049-update-from-dashboard/build.md).

## Not checked

- Nothing else known.

## Way back

Revert the merge.

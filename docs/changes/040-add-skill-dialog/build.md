# Build note: Long dialogs stay in the window (TR-093)

Branch `feature/export-and-backup-choices`, from `development` at `2c67d35`. Built 2026-12-28, merged (PR 49).

## Problem

Adding a skill shows its whole text, and the popup then grew past the top and the bottom of the page. Save and Cancel could not be reached.

## Cause

`DialogContent` (`apps/web/src/components/ui/dialog.tsx`) is fixed in the middle of the window and had no greatest height, so nothing scrolled. Every dialog with
much in it had this; only Restore had a rule of its own.

## Change

- **Every dialog** is at most as high as the window. What is inside scrolls, the buttons stay at the bottom and the X at the top (`dialog.tsx`). Confirmations scroll as a
  whole (`alert-dialog.tsx`).
- **Widths:** dialogs that ask for more than the usual width now get it on a computer, and keep a margin on a phone: `sm:max-w-…` instead of `max-w-…`, which the
  usual width had overruled.

## How it was checked

- **New test,** in Edge (`dashboard.test.ts`, 5m): a long skill at 1280 × 640 and 390 × 600; the dialog and Cancel, Save and Close are inside the window, the
  last field can be reached and is not behind the buttons. It fails with the dialog of before.
- Looked at: Add a skill and Export at 1280 × 700, 1100 × 560 and 390 × 640.
- **All five changes of this branch together:** type check, lint, format and docs check clean.
  - Ubuntu 24.04, full run: 1,841 passed, 54 skipped, none failed.
  - Windows, full run, with another program using the whole processor: 2,262 passed, 32 skipped, 4 failed (three of the time limits, and a header of a late
    request in `accounts-auth-types.test.ts`). The four files pass alone, that one four times in a row.
  - The packed file installed on Windows: 11 of 11 steps, with every command that the README shows.

## Found while building

- The first version left a gap below the buttons through which text showed. Seen by eye, not by the test, which now measures it.

## Not checked

- Firefox, Safari and real phones; each other dialog by eye.

## Way back

Revert the merge.

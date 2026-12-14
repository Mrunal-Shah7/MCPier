# Intent: Images a tool returns are shown in the Tester and the call log

**Status:** Accepted (owner, 2026-12-15)
**Triage:** [TR-043](../../triage.md) · **Raised by:** owner · **Written:** 2026-12-15 by Claude, for the owner
**From:** none
**Build order:** none

## Problem

When a tool answers with an image (a screenshot, a chart, a photo), the user cannot see it in the dashboard:

- **Call log:** a call's detail shows the stored result only as JSON text, and the result is cut at 64 KB when it
  is stored. A screenshot is usually hundreds of KB of base64, so what is kept is a cut string that cannot be
  drawn, and a wall of base64 is what the user sees.
- **Tester:** the page has code to draw image blocks, but it has only been tested with an 8-byte stub; no
  fixture server returns a real image and no walk has seen one drawn. The owner reports images do not show.

## Proposed outcome

- In the Tester, an image a tool returns is drawn in the result, at its own size up to the panel's width, in
  both modes (as the model sees it, and raw).
- In the call log, a call's detail draws each image of the result in place of its base64, with its type and
  size, as long as call bodies are stored. The JSON stays available, with the image data shortened, for copying.
- Images are kept whole when the call is stored, apart from the 64 KB text limit, up to a cap per call (owner,
  2026-12-15: "store images apart"). An image over the cap says so instead of being drawn.
- Images follow the same rules as other bodies: only with **Store call bodies** on, deleted with the retention
  and with "Clear log", and included or not in a backup as the call log is.

## Affected users and systems

- **Users:** the owner, trying a tool in the Tester or looking back at a call that returned an image.
- **Modules:** 06-call-log-and-usage (storage, API, call detail), 03-client-endpoint-and-meta-tools (the
  Tester), 09-backup-and-restore (if backups carry the call log).
- **Outside systems:** none. Tests use a new fixture tool that returns a real PNG.

## Constraints

- The dashboard's policy allows no `data:` or `blob:` images (`img-src 'self'`): images are drawn on a canvas
  as the Tester does now, or served by the gateway from its own origin behind the session.
- A new SQLite migration at the end of `database.ts`; old migrations are not edited.
- What reaches the model does not change: this is about what the dashboard shows and stores.
- The database must not grow without limit: a cap per image and per call, and the retention applies.

## Open questions

1. The cap: 2 MB is the suggestion. Per image, per call, or both?
   **Answer (owner, 2026-12-15):** 2 MB per call.
2. Audio blocks and embedded image resources: drawn too, or images only?
   **Answer (owner, 2026-12-15):** images only.
3. Does a backup carry the stored images?
   **Answer (owner, 2026-12-15):** no. (Backups carry no call log at all today.)
4. Images inside a script's inner calls: in each inner call's detail only, or also in the script's?
   **Answer (owner, 2026-12-15, in the spec):** also in the script's.

## Revisions

None.

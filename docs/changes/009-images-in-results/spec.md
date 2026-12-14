# Spec: Images a tool returns are shown in the Tester and the call log

**Status:** Accepted (owner, 2026-12-15)
**Triage:** [TR-043](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-15
**Modules:** [06 call log and usage](../../system-review/06-call-log-and-usage.md),
[03 client endpoint and meta tools](../../system-review/03-client-endpoint-and-meta-tools.md) (the Tester),
[10 platform](../../system-review/10-platform.md) (a new admin route)
**EGM review:** skipped (owner, 2026-12-15): owner chose to skip; no reason given

## Summary

When a tool answers with an image, the Tester draws it, and the call log keeps it whole (up to 2 MB per call,
separately from the 64 KB text limit) and draws it in the call's detail. The stored JSON of the result keeps a
short note in place of the image data, so it stays readable and usually fits in 64 KB.

## What will change

- **Which blocks count as images:** content blocks of `type: "image"` with a `data` string, at the top level of
  a result's `content`. Images can be drawn when their `mimeType` is `image/png`, `image/jpeg`, `image/gif` or
  `image/webp`. Any other type (for example `image/svg+xml`) is stored as a note only (see Rules).
- **Storing a call** (only when **Store call bodies** is on, as for every body):
  - Each image's data is decoded from base64 and kept whole, apart from the text body, in the order the blocks
    come, while the call's images add up to at most **2 MB (2,097,152 bytes) of decoded data**. An image that
    would take the call past 2 MB is not kept, and nor is any image after it.
  - In the stored result text, each image block's `data` becomes a note, the block's other fields unchanged:
    `"[image kept apart by MCPier: 312.4 KB]"`, or `"[image not stored by MCPier: 2.6 MB, over the 2 MB per call
    limit]"`, or `"[image not stored by MCPier: image/svg+xml is not shown]"`. The 64 KB limit then applies to
    that text as today.
  - What the caller (the model or the Tester) received does not change, and nor does the call's size and
    estimated tokens (`resultBytes`): they still count the full image.
- **API:**
  - `GET /api/calls/:id` gains `images`, present when the call has at least one image block: one entry per image
    block, in order: `{ callId, index, mimeType, bytes, stored }`, where `callId` is the call that holds it,
    `index` counts that call's image blocks from 0 and `stored` says whether its data was kept. For a script
    (`execute`), `images` gathers its inner calls' images, in the order of the calls (owner, 2026-12-15).
  - New: `GET /api/calls/:id/images/:index`, with the token or a session like every `/api` route. It answers
    200 with the image's bytes, `content-type` its MIME type, `cache-control: private, max-age=3600`,
    `x-content-type-options: nosniff` and `content-disposition: inline`. It answers 404
    `not_found` "No stored image <index> for call <id>." when the call, the image or its data does not exist, and
    409 as the other call log routes do without a usable `mcpier.db`.
- **Call detail (Calls page, a call's panel):** above the Result body, an **Images** section draws each stored
  image from that route, as wide as its own size up to the panel's width, each with a line
  `image/png · 312.4 KB`. An image that was not kept shows its line and the reason instead:
  "Not stored: over the 2 MB per call limit." or "Not stored: image/svg+xml is not shown." The Result body below
  shows the stored text with the notes in place of the data.
- **Tester:** in both modes, an image block in the response is drawn in the result (it already has code for
  this: a canvas, since the page's policy allows no `data:` or `blob:` images). This change proves it with a real
  PNG from a fixture tool and fixes what does not work. An image of a type that cannot be drawn says
  "Image (image/svg+xml, about 2.1 KB) that cannot be shown here."
- **Test fixture:** a fixture server tool that returns a real PNG (and, for the tests, a large one and an SVG).

## What will not change

- **What reaches the model or any client:** results pass through as today; `call_tool`'s result size limit
  already lets images through untouched.
- **The 64 KB text limit** on arguments and results.
- **Audio, embedded resources and resource links:** shown as today (owner, 2026-12-15: images only). An image
  inside an embedded `resource` (a `blob`) is not drawn.
- **Backups:** they carry no call log, so they carry no images (owner, 2026-12-15).
- **Calls recorded before this change:** they keep their cut text bodies and show no Images section.
- **Usage, call counts and estimated tokens.**
- **Events:** `call_recorded` still carries summaries only, never images.

## Rules and edge cases

- **Store call bodies off:** no images are stored and the detail says, as today, that bodies were not stored.
- **Retention and Clear log:** a call's images go with the call: deleted by `logRetentionDays` and by "Clear
  log", in the same operation.
- **Many small images:** kept in order until the 2 MB; the 2 MB counts decoded bytes, not base64.
- **One image over 2 MB:** not kept; later smaller images are not kept either, so what is kept is always a run
  from the first image.
- **Data that is not valid base64, or empty:** not kept; its note says "[image not stored by MCPier: the data is
  not valid base64]".
- **Data that decodes but is not a picture of its declared type:** kept as received; the call detail shows
  "This image could not be drawn." where the browser fails to draw it.
- **No `mimeType`:** stored as `image/png`, as the Tester assumes today.
- **Errors (`isError: true`) with images:** treated the same as other results.
- **Scripts (`execute`):** an image a tool returns inside a script is stored on that inner call (the 2 MB counts
  per inner call) and shown in the inner call's detail. The script's detail also shows an **Images** section with
  every inner call's images, each line naming its tool, for example `github__screenshot · image/png · 312.4 KB`,
  and opening that call's detail on click (owner, 2026-12-15). The script's own result never holds images, since
  scripts are not passed image blocks.
- **Several browsers or a call still being written:** the detail reads what is stored when opened; a call not yet
  flushed (within 250 ms) answers 404 as `GET /api/calls/:id` does today.
- **Signed out:** the image route answers 401 like every `/api` route.
- **Database damaged:** if the image table cannot be written, the call is still recorded without its images, and
  a warning goes to `gateway.log`.

## Alternatives considered

- **Raise the 64 KB limit for every body:** it grows the database for every large text result too, not only
  images (owner chose against, 2026-12-15).
- **Send the image data inside `GET /api/calls/:id` and draw it on a canvas:** the detail answer would weigh up to
  2.7 MB of base64 for each opening, and the panel needs no script decoding. A route on the gateway's own
  origin fits the policy (`img-src 'self'`) and lets the browser cache and decode.
- **Store images as files in the data folder:** a second place to delete with retention and Clear log, and a
  second thing that can disagree with the database. One SQLite table goes with the calls in one transaction.
- **A total cap on the stored images (for example 500 MB, oldest first):** the owner chose none (2026-12-15);
  the per-call cap, retention, Clear log and **Store call bodies** are the limits.

## Risks and limits

- **Database growth:** up to 2 MB per call that returns images, for `logRetentionDays` (30 by default). A tool
  that returns a 1 MB screenshot 500 times a day adds about 15 GB over 30 days. Limited by the per-call cap,
  retention, Clear log and **Store call bodies**; no total cap (owner, 2026-12-15).
- **Images are not redacted:** secret values are replaced in text, but a picture of a secret (a screenshot of a
  page with a token) is kept as it is, as the client already received it. The settings text for **Store call
  bodies** will say "Images in results are kept as they are."
- **Untrusted bytes served by the gateway:** a server could return anything as an "image". Only the four raster
  types are served, with `nosniff` and the session check, under the dashboard's policy, so the bytes are never run
  as script or HTML. SVG, which can carry script, is never served.
- **Recording speed:** decoding and writing 2 MB happens in the queued flush, not on the call's path; the call's
  answer to the client is not delayed.

## Acceptance criteria

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | A tool returns a 300 KB PNG and bodies are stored | `GET /api/calls/:id` has `images: [{ index: 0, mimeType: "image/png", bytes: 307200, stored: true }]`; the image route answers 200 with the same bytes and `image/png`; the result text holds the note, not the data, and is not cut | `packages/core/test/call-images.test.ts` |
| AC-2 | A call returns images of 1.5 MB, 1 MB and 10 KB | the first is stored; the second and third are not, with the over-limit note | `call-images.test.ts` |
| AC-3 | An image is `image/svg+xml`, or its data is not base64 | not stored, with its note; the image route answers 404 | `call-images.test.ts` |
| AC-4 | **Store call bodies** is off | no images are stored and `images` is absent | `call-images.test.ts` |
| AC-5 | Retention removes a call, or Clear log runs | its images are gone from the database | `call-images.test.ts` |
| AC-6 | The image route is asked without a token or session | 401 | `security-review.test.ts` (route list), `call-images.test.ts` |
| AC-7 | The model or the Tester gets a result with an image | it gets the image data unchanged; `resultBytes` counts it | `call-images.test.ts` |
| AC-8 | A call's detail with a stored and a not-stored image is opened | the stored one is drawn, with "image/png · 312.4 KB"; the other shows "Not stored: over the 2 MB per call limit." | `apps/web/test/call-log.test.tsx`; walk |
| AC-9 | The Tester runs the fixture's image tool, in model and raw mode | the PNG is drawn in the result | `apps/web/test/tester.test.tsx`; walk |
| AC-10 | The database from before the change is opened | the migration runs; old calls open as before, with no Images section | `migration-7.test.ts` |
| AC-11 | A script calls the image tool twice | each inner call's detail shows its image; the script's detail shows both, in call order, each naming its tool and opening its call | `call-images.test.ts`, `call-log.test.tsx`; walk |

## Concerns

- A new `/api` route: it sits behind the token or session like the others and needs no entry in the public list of
  `security-review.test.ts`, but its headers (types served, `nosniff`) are new and should be reviewed there.
- The intent's constraint said "a cap per image and per call"; the owner chose per call only, so this spec has no
  per-image cap beyond the 2 MB.

## Questions for the owner

1. Is a total cap on stored images wanted (for example 500 MB, deleting the oldest images first), or are the
   per-call cap and retention enough?
   **Answer (owner, 2026-12-15):** no total cap.
2. Assumption A-1 (scripts): an image from a tool inside a script shows in that inner call's detail only. Is that
   right?
   **Answer (owner, 2026-12-15):** no: the script's detail also shows its inner calls' images.

## Revisions

None.

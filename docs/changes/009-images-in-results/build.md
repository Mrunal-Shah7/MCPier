# Build note: Images a tool returns are shown in the Tester and the call log (TR-043)

Branch `feature/official-logo`, from `main`, shared with TR-042 (owner). Built 2026-12-15. Merged as PR 28 (merge `f4b31c5`).

## Problem

Images a tool returns could not be seen in the call log, and the Tester's drawing of them had never been seen
working. See [spec.md](spec.md).

## Cause

The call log kept bodies only as text, cut at 64 KB, so most images were cut and shown as base64. The Tester had
drawing code, tested only with an 8-byte stub; no fixture returned an image.

## Change

- **Shared** (`packages/shared/src/call-log.ts`): `CALL_IMAGE_LIMIT_BYTES` (2 MB), `CALL_IMAGE_TYPES`, `CallImage`,
  `CallDetail.images`, `CALL_LOG_PATHS.callImage`, `formatImageSize`.
- **Core:**
  - `store/database.ts`: migration 7, `call_images` and the trigger `calls_delete_images`.
  - `store/call-images.ts` (new): `splitImages`, which takes the images out of a result and leaves notes.
  - `store/call-log.ts`: `writeCall` stores the images in a savepoint of their own; `getCall` lists them (a
    script: its inner calls'); `getImage`.
  - `gateway/call-log-routes.ts`: `GET /api/calls/:id/images/:index`.
- **Fixtures:** `png.ts` (new: `makePng`, `pngOfSize`); tool `image` behind `imageTools` /
  `MCPIER_FIXTURE_IMAGES=1`.
- **Web:** `components/call-images.tsx` (new); `components/call-detail.tsx` (Images sections); `pages/settings.tsx`
  (Store call bodies tip). `pages/tester.tsx` unchanged: it worked.
- **Tests:** new `call-images.test.ts` (19), `migration-7.test.ts` (2); `call-log.test.tsx` +2; `tester.test.tsx`
  +1; schema version 6 → 7 in `migration-3` to `-6` and `usage.test.ts`; `test/package.test.ts` allows TR-042's logo
  files.
- **Docs:** system reviews 06, 03, 10; smoke row S-09 and its setup; plan "Decided while building".

## How it was checked

- **Commands:** `pnpm typecheck` clean; `pnpm lint` clean; `pnpm format:check` clean. `pnpm test`: first run
  1670 passed, 2 failed: `test/package.test.ts` (the logo files, fixed) and `apps/cli/test/account-commands.test.ts`
  (30 s timeout, the known TR-016; passes alone). Second full run (`pnpm test:only`): 1668 passed, 4 failed,
  all timing under load: `clients.test.tsx` (2) and `account-commands.test.ts` (TR-016), and
  `code-mode.test.tsx` "an error shows its position" (button "Run" not found in time, the same pattern; not named
  in TR-016 yet). The three files run alone: 17 passed. No file this change touches failed.
- **Flush time:** five 400 KB images flushed in 15.5 ms on this machine (test "five 400 KB images flush…").
- **Hands-on** (`pnpm build`, gateway on port 47811 with a temporary `MCPIER_HOME`, the stdio fixture with
  `MCPIER_FIXTURE_IMAGES=1`, Chrome):
  - **Tester:** `shots__image` kb 300: drawn in "As the model sees it" and in Raw.
  - **Call detail:** 3 × 800 KB: two drawn with `image/png · 800.0 KB`, the third "Not stored: over the 2 MB per
    call limit."; the Result shows `[image kept apart by MCPier: 800.0 KB]`. SVG: listed as not stored, route 404.
  - **Script** calling `image` twice: its detail shows **Images (2)**, each naming `shots__image`; clicking the
    second opens call 8.
  - **Route:** 200 with the token, 401 without.
  - **The way back:** Clear log deleted 8 calls; the image route then answered 404 and `call_images` had 0 rows.
    Store call bodies off: a new image call was recorded without bodies and stored no image.
- **Run log:** none.
- Test data created was removed: the gateway was stopped, the temporary data folder deleted, the tab closed.

## Found while building

- The logo files of TR-042 were missing from the package test's allowed list (fixed here).

## Not checked

- Opening a real version-6 database from 2.1.2 in the walk: covered by `migration-7.test.ts` only.
- A JPEG, GIF or WebP from a real server: only PNG was drawn; the other types go the same way.
- A real MCP client (Claude Code) calling the image tool through the gateway: only the Tester and scripts.
- Database size over weeks of image calls.

## Way back

Revert the merge. A database that ran migration 7 keeps `call_images` and its trigger: an older MCPier opens it
as it is (`migrate` only moves versions up; nothing refuses a higher one, `store/database.ts`), never reads the
table, and the trigger still removes images when retention or Clear log deletes their calls. Images stored
meanwhile stay until then.

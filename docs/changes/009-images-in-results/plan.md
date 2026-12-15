# Plan: Images a tool returns are shown in the Tester and the call log

**Status:** Merged (PR 28) (agreed by the owner, 2026-12-15)
**Triage:** [TR-043](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `feature/official-logo` from `main`, shared with TR-042 (owner, 2026-12-15: one pull request for both)
**EGM review:** skipped (owner, 2026-12-15): owner chose to skip; no reason given

## Detailed Implementation Plan

### Files that change

| File | Change |
|---|---|
| `packages/shared/src/call-log.ts` | edited: `CALL_IMAGE_LIMIT_BYTES = 2 * 1024 * 1024`; `CALL_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']`; `CallImage { callId: number; index: number; mimeType: string; bytes: number; stored: boolean; notStored?: 'over_limit' \| 'type' \| 'invalid' }`; `CallDetail.images?: CallImage[]`; `CALL_LOG_PATHS.callImage(id, index)` = `/api/calls/<id>/images/<index>`; `formatImageSize(bytes)` (below 1,048,576 bytes: `312.4 KB`, else `2.6 MB`, one decimal, 1 KB = 1024) |
| `packages/core/src/store/database.ts` | edited: migration 7 appended (below) |
| `packages/core/src/store/call-images.ts` | new: `splitImages(result: unknown): { result: unknown; images: SplitImage[] }`, pure, no database |
| `packages/core/src/store/call-log.ts` | edited: `writeCall` calls `splitImages` when bodies are stored, caps the text of the returned result, and inserts the images inside a nested `db.transaction` (a savepoint) wrapped in `try/catch`; `getCall` adds `images`; new `getImage(callId, index)` |
| `packages/core/src/gateway/call-log-routes.ts` | edited: `GET /api/calls/:id{[0-9]+}/images/:index{[0-9]+}` |
| `packages/test-fixtures/src/png.ts` | new: `makePng(width, height, padBytes = 0): Buffer`: a real RGB gradient PNG (zlib deflate, `zlib.crc32`), padded with a private ancillary chunk `mcPd` to reach a size; still a valid PNG |
| `packages/test-fixtures/src/tools.ts`, `stdio-server.ts` | edited: option `imageTools` (env `MCPIER_FIXTURE_IMAGES=1` for the stdio fixture) adds tool `image`, input `{ kind?: 'png' \| 'svg' \| 'invalid' (default 'png'), kb?: integer 0 to 4096 (default 0: about 1 KB, 64 × 48 px), count?: integer 1 to 5 (default 1) }`, answering `count` image blocks plus one text block `"<count> image(s)"`. Behind an option so no existing tool-count test changes |
| `apps/web/src/components/call-images.tsx` | new: `CallImages({ images, callTools?, onOpen? })`: one `<img src={CALL_LOG_PATHS.callImage(...)} loading="lazy" className="h-auto max-w-full rounded-md border">` per stored image, alt `Image <n> of the result (image/png)`, the line `image/png · 312.4 KB` (in a script: `<tool> · image/png · 312.4 KB`, the tool a button that opens the call); not stored: the line and "Not stored: over the 2 MB per call limit." / "Not stored: image/svg+xml is not shown." / "Not stored: the data was not valid base64."; `onError`: "This image could not be drawn." |
| `apps/web/src/components/call-detail.tsx` | edited: an **Images** section above Result for a call, and after "Tool calls" for a script, when `images` is non-empty |
| `apps/web/src/pages/tester.tsx` | edited only if the walk with the real PNG fails (the cause and fix go under "Decided while building") |
| `apps/web/src/pages/settings.tsx` | edited: the Store call bodies tip ends "Images in results are kept as they are, up to 2 MB per call." |
| `packages/core/test/call-images.test.ts` | new: `splitImages` unit cases and the store and API cases (Proof) |
| `packages/core/test/migration-7.test.ts` | new: a database at version 6 with calls migrates; old calls read the same |
| `apps/web/test/call-log.test.tsx` | edited: Images section cases |
| `apps/web/test/tester.test.tsx` | edited: a real PNG from `makePng` gives a canvas, not the "cannot be shown" line (jsdom: `createImageBitmap` stubbed) |
| `docs/system-review/06-…`, `03-…`, `10-…`, `checklists/00-smoke.md` | edited: storage, route, Tester; smoke row S-12 gains "a call with an image shows it" |

Migrations: **7**, `call_images`:

```sql
CREATE TABLE call_images (
  call_id INTEGER NOT NULL,
  idx INTEGER NOT NULL,
  mime_type TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  not_stored TEXT,          -- NULL when stored; else 'over_limit' | 'type' | 'invalid'
  data BLOB,                -- NULL when not stored
  PRIMARY KEY (call_id, idx)
);
CREATE TRIGGER calls_delete_images AFTER DELETE ON calls
BEGIN DELETE FROM call_images WHERE call_id = OLD.id; END;
```

The trigger makes retention (`runPurge`) and Clear log (`clear`) remove images in the same statement, with no
change to either. The database runs without `foreign_keys`, so a trigger is used rather than `ON DELETE CASCADE`.

### How `splitImages` works

- Looks at `result.content` when `result` is an object with an array `content`; anything else returns
  `{ result, images: [] }` unchanged. Only blocks with `type === 'image'` and a string `data`.
- Never changes its input: it returns a copy of the result with copied blocks.
- For each image block, in order, with `used` decoded bytes so far (starts 0) and `full` (starts false):
  - `mimeType` = the block's `mimeType` or `image/png`.
  - `data` with whitespace removed must match `^[A-Za-z0-9+/]+={0,2}$` and have a length divisible by 4, else
    `invalid`, bytes 0, note `[image not stored by MCPier: the data is not valid base64]`.
  - `bytes` = the decoded length (`Buffer.from(data, 'base64')`).
  - `mimeType` not in `CALL_IMAGE_TYPES`: `type`, note `[image not stored by MCPier: <mimeType> is not shown]`.
  - `full`, or `used + bytes > CALL_IMAGE_LIMIT_BYTES`: `over_limit`, `full = true`, note `[image not stored by
    MCPier: <size>, over the 2 MB per call limit]`.
  - Else stored, `used += bytes`, note `[image kept apart by MCPier: <size>]`.
  - The copy's `data` becomes the note; `index` is the count of image blocks before it.
- `type` and `invalid` images do not set `full`: they take no room.

### Order of work

1. **Shared and storage:** the constants, types, path and `formatImageSize`; migration 7; `call-images.ts` with
   its unit tests; `writeCall` and `getCall` and `getImage`; `migration-7.test.ts`. The call log keeps working
   for every existing test (results without images are unchanged by `splitImages`).
2. **Route:** the image route and its API tests (AC-1 to AC-7, AC-11's storage part).
3. **Fixture:** `png.ts` and the `image` tool behind `imageTools`; end-to-end store test through a gateway with
   the stdio fixture (`MCPIER_FIXTURE_IMAGES=1`), model and raw Tester modes, and inside a script.
4. **Dashboard:** `call-images.tsx`, the call detail sections, the settings text; web tests.
5. **Tester:** the web test with a real PNG; then the walk. Fix only what the walk shows.
6. **Docs:** system reviews, smoke row, build note.

### Risks

- **The migration on the owner's real database:** it only adds a table and a trigger, in its own transaction as
  the others are; noticed by `migration-7.test.ts`, which starts from a version-6 file with rows.
- **A failed image insert losing the whole batch of calls:** the inserts run in a savepoint inside `try/catch`;
  on failure the savepoint rolls back, the call row stays, `gateway.log` gets "Could not store a call's images".
  Tested by making the insert throw (a stub statement).
- **The flush getting slow:** decoding 2 MB of base64 in the 250 ms flush. Measured in a test with five 400 KB
  images; if a flush of that takes over 50 ms on this machine, it is written down in the build note.
- **Purge holding the database longer:** deleting a batch of 1000 calls now also deletes their images; the batch
  stays 1000 and yields between batches as today.
- **Riskiest step:** 1, as it touches every recorded call's write path.

### Proof

| Criterion | Shown by |
|---|---|
| AC-1 | `call-images.test.ts` "stores a 300 KB PNG apart and serves it" |
| AC-2 | `call-images.test.ts` "keeps images in order until 2 MB" (1.5 MB, 1 MB, 10 KB) |
| AC-3 | `call-images.test.ts` "SVG and invalid base64 are noted, not stored, and answer 404" |
| AC-4 | `call-images.test.ts` "nothing kept with Store call bodies off" |
| AC-5 | `call-images.test.ts` "retention and Clear log delete the images" |
| AC-6 | `call-images.test.ts` "the image route answers 401 without the token or a session" (it is under `/api`, so the public-route list in `security-review.test.ts` does not change) |
| AC-7 | `call-images.test.ts` "the caller gets the image unchanged; resultBytes counts it" |
| AC-8 | `apps/web/test/call-log.test.tsx` "draws stored images and says why others were not stored"; walk |
| AC-9 | `apps/web/test/tester.test.tsx` "draws a real PNG"; walk in both modes |
| AC-10 | `migration-7.test.ts` |
| AC-11 | `call-images.test.ts` "a script's detail gathers its inner calls' images"; `call-log.test.tsx` "a script's Images name the tool and open the call"; walk |

Commands: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` (full), `node scripts/check-docs.mjs`.
Hands-on, in Chrome on a gateway with a temporary `MCPIER_HOME`, port 47811, the stdio fixture with
`MCPIER_FIXTURE_IMAGES=1`: run `image` in the Tester (model and raw: drawn); open the call (drawn, size line);
`image` with `kb: 2100` (not stored, reason shown); `kind: svg`; a script calling `image` twice (script detail
shows both, each opens its call); the way back: Clear log (images gone: the route answers 404), Store call bodies
off (no image kept); old calls from before the migration open as before.

### Rejected alternatives

- **`ON DELETE CASCADE`:** needs `PRAGMA foreign_keys = ON` on every connection, a database-wide switch for one
  table; the trigger stays local to this change.
- **A `data:` URL or canvas in the call detail:** the spec rejected sending the data in the detail answer; the
  route lets `<img>` load and cache under `img-src 'self'`.
- **Generating the fixture PNG from a file in the repository:** sizes for the limit tests would need several
  files; `makePng` makes any size.

## Decided while building

- **Migration 7 uses `IF NOT EXISTS`** for the table and the trigger: `call-log.test.ts` rebuilds a "version 0"
  database by dropping the old tables only, so a plain `CREATE TABLE` failed there. Harmless for a real database.
- **Tests that pin the schema version** (`migration-3`, `-4`, `-5`, `-6`, `usage.test.ts`) now expect 7, as they
  were moved to 6 when migration 6 came; `migration-6.test.ts` migrates to 6 explicitly.
- **The image-write failure test** uses a trigger that aborts inserts into `call_images`, not a dropped table
  (reading a call needs the table).
- **The Images section sits between Arguments and Result** for a call, and after Tool calls for a script.
- **The Tester needed no fix:** a real PNG was drawn in both modes in the walk.
- **The smoke row is S-09** (Calls), not S-12 (Usage), with the fixture's `MCPIER_FIXTURE_IMAGES=1` in setup.
- **`test/package.test.ts`** now allows the logo files of TR-042 by name; the full suite showed them as
  unexpected in the package.

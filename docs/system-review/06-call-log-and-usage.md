# 06. Call log and usage

_2026-12-10. Made from the code, SPEC.md (2.0.0, 3.3 and 8) and README.md. Marks: see [README.md](README.md)._

## Planned changes

| Change | Kind | What will change | Triage | State |
|---|---|---|---|---|
| [041](../changes/041-call-log-export/spec.md) | full | The calls or searches that the filters show as a JSON or CSV file; `mcpier calls export` | TR-094 | built (`feature/export-and-backup-choices`) |
| [028](../changes/028-server-skills/spec.md) | full | Reads of skills are rows of their own kind; migration 9 | TR-071 | merged (PR 44) |
| [025](../changes/025-debug-run-fixes/build.md) | light | The debug run's bugs | TR-059 to TR-066 | built (`fix/debug-run-59`) |
| [009](../changes/009-images-in-results/spec.md) | full | Images in results kept apart (2 MB per call) and drawn in a call's detail; `GET /api/calls/:id/images/:index`; migration 7 | TR-043 | merged (PR 28) |
| [005](../changes/005-ui-review-fixes/spec.md) | full | Calls stats leave the script row out, as Usage does | TR-008, TR-026 | merged (PR 22) |

## What it is for

A record of every tool call and search, and the views over it: the Call log, Usage, and each server's Activity.

## Who uses it, and where

- **People:** the user.
- **Screens:** `/calls` (Calls and Search tabs, detail panel) (`apps/web/src/pages/call-log.tsx`,
  `components/call-detail.tsx`), `/usage` (`pages/usage.tsx`, `components/charts.tsx`), the Activity tab of
  `/servers/:name` (`components/activity.tsx`) [code]
- **Backend:** `packages/core/src/store/` (database, call-log, usage, tool-cache), `meta/recorder.ts`,
  `gateway/call-log-routes.ts`; schema `packages/shared/src/call-log.ts`, `usage.ts` [code]

## How it works

- **Storage:** `mcpier.db`, better-sqlite3 in WAL mode, written only by the gateway; tables `calls`, `searches`,
  `tool_cache`, `schema_version`; six forward-only migrations run at start, each in its own transaction
  (`packages/core/src/store/database.ts`) [code].
- **Recording:** calls carry time, client, era, tool, server, duration, outcome, trace id, profile, account,
  card URI, parent script, result size in bytes, and the bodies when `storeCallBodies` is on (default `true`);
  each body is cut at 64 KB (`CALL_BODY_LIMIT_BYTES`) [code].
- **Images (change 009):** with bodies stored, each top-level `image` block of a result is kept apart in
  `call_images` (migration 7), decoded, while the call's images add up to at most 2 MB (`CALL_IMAGE_LIMIT_BYTES`);
  only PNG, JPEG, GIF and WebP. The stored text holds a note in place of each image's data
  (`[image kept apart by MCPier: 312.4 KB]`, or why it was not kept: over the limit, a type not shown, not
  base64) (`packages/core/src/store/call-images.ts`). A trigger deletes a call's images with the call, so
  retention and Clear log remove them. A failed image write leaves the call recorded and logs "Could not store a
  call's images" [code; tested: `call-images.test.ts`, `migration-7.test.ts`]. Images are not redacted. Writes are queued and flushed every 250 ms and on
  shutdown (`FLUSH_INTERVAL_MS`) [code].
- **Retention:** `logRetentionDays`, 30 by default, at least 1; old rows deleted in batches of 1,000 [code].
- **Export** (`GET /api/calls/export`, `/api/searches/export`; `store/call-export.ts`) writes every record that matches, a page at a time, scripts' own
  calls included. Bodies only with `bodies=true`; images never. In CSV a text that a spreadsheet would run as a formula begins with `'` [tested:
  `call-export.test.ts`; walked].
- **Clear log** (`DELETE /api/calls?confirm=true`) deletes every call and search [code; SPEC.md 8].
- **Estimated tokens:** computed when read, `ceil(bytes / 4)` (`estimateTokens`, `packages/shared/src/usage.ts`)
  [code].
- **Damage:** an unopenable or failing file is renamed `mcpier.db.corrupt-<time>` and recreated; if that fails,
  calls go to `gateway.log` as metadata only [code; SPEC.md 3.3].
- **API:** `GET /api/calls` (filters `from`, `to`, `server`, `client`, `outcome`, `tool`, `kind`, `profile`,
  `account`; cursor), `GET /api/calls/:id`, `GET /api/calls/stats`, `DELETE /api/calls`, `GET /api/searches`,
  `GET /api/usage` [code]. `GET /api/calls/:id` lists `images` (a script: its inner calls', in call order);
  `GET /api/calls/:id/images/:index` serves one stored image with its type, `nosniff`, `private, max-age=3600`;
  404 when not stored [code; tested]. New calls reach the dashboard as `call_recorded` events with summaries only [code].
- **Usage:** 24 hours (hourly), 7 days or 30 days (daily) in local time; calls, tokens, error rate, by server,
  client, profile and tool; scripts and tokens kept out [code; SPEC.md 8].

## Rules it enforces

- Resolved secret values and OAuth tokens are replaced by their references before a body is queued; never stored:
  `requestState`, `inputResponses`, elicitation answers, headers [code; SPEC.md 3.3;
  `packages/core/test/call-log.test.ts`].
- Events never carry arguments, results or error text [code].
- Without a usable `mcpier.db` the call log routes answer 409 [code; SPEC.md 8].

## Counting (change 005)

- The Calls page's figures count tool calls, direct or inside a script; a script row is not a call, as on the
  Usage page; tokens are what reached the model [tested: `call-log.test.ts`, TR-026].

## Since change 025

- A live call that arrives while its list is being fetched stays on the list [tested: `call-log.test.tsx`, `activity.test.tsx`].
- Account and outcome filters include calls inside scripts [tested: `debug-run.test.ts`]. A database that is only locked is left as it is, and calls
  are not recorded until a restart [tested: `debug-run.test.ts`].
- The earlier period of a trend counts only when the log still holds all of it [tested: `usage.test.ts`].

## Since change 028

- Each read of a skill's file, natively or through `load_skill`, is a row with the skill's id as `tool`, the file in `skill`
  (migration 9) and the file's size; no text is stored. `kind=skill` lists them [tested: `skills-gateway.test.ts`].
- They are no tool calls: Usage, the Calls figures and the search hits leave them out [tested: `skills-gateway.test.ts`].

## Problems found

| # | Problem | Status |
|---|---|---|
| 1 | "Calls per server" on the Calls page lists an `execute` script as "(unknown)" [observed] (TR-008) | fixed, change 005 |
| 2 | Calls and Usage count the same calls differently (TR-026) [observed] | fixed, change 005 |

## Questions

None yet.

## How to test it

Checklist: [00-smoke.md](checklists/00-smoke.md) rows S-09 and S-12. Tests: `packages/core/test/call-log.test.ts`,
`call-log-api.test.ts`, `call-log-gateway.test.ts`, `call-images.test.ts`, `usage.test.ts`, `usage-api.test.ts`, `migration-3.test.ts` to
`migration-7.test.ts`, `apps/web/test/call-log.test.tsx`, `usage.test.tsx`, `activity.test.tsx`. Test data: calls
made through the Tester against the fixture servers.

## Not yet checked

Calls, a call's detail and Usage walked by the smoke checklist on 2026-12-10 ([run](../runs/2026-12-10-smoke.md)) [observed]. Behaviour with a large real database (months of calls) not measured.

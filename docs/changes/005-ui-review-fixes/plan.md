# Plan: Fix what the dashboard review found

**Status:** Merged (PR 22)
**Triage:** [TR-019 to TR-034](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `fix/ui-review` from `main`
**EGM review:** skipped (Claude, 2026-12-11): written with the build on the owner's instruction to fix everything at once; for review in the pull request

## Detailed Implementation Plan

1. **Tools and Try a tool (TR-034, TR-025):** `apps/web/src/pages/tools.tsx` (Search lists every tool, `ToolRow`),
   `apps/web/src/pages/tester.tsx` (`ToolPicker` with words and server, `toolMatches`, Run blocked on problems,
   the schema dump behind Raw response).
2. **Add server (TR-020 to TR-022):** `apps/web/src/lib/entry-form.ts` (`splitCommandLine`),
   `apps/web/src/pages/add-server.tsx` (required fields, slug suggestion, Split it, rename on clash),
   `apps/web/src/components/connection-test.tsx` (the reason it is disabled).
3. **A missing command (TR-023, TR-020):** `packages/core/src/platform/errors.ts` (`CommandNotFoundError`, the
   message), `platform/windows/index.ts`, `upstream/stdio-connector.ts` and `upstream/types.ts` (a permanent
   `ConnectError`), `manager/runtime.ts` (no retry); `apps/web/src/pages/server-detail.tsx` (the banner).
4. **Gateway answers (TR-024, TR-026, TR-027, TR-028, TR-019):** `gateway/routes.ts` (`internalErrorMessage`),
   `gateway/app.ts`; `store/call-log.ts` (stats); `meta/search.ts` (stop words, words needed);
   `registry/client.ts`, `registry/service.ts` (`matchScore`, ranked pages); `registry/icons.ts`,
   `gateway/registry-routes.ts` (2.5 s wait); `apps/web/src/components/registry.tsx` (two icons at a time, retry,
   suggested searches).
5. **Dashboard looks (TR-029 to TR-033, TR-007, TR-010):** `components/layout.tsx`, `command-palette.tsx`,
   `server-detail.tsx`, `authorization.tsx`, `clients.tsx`, `profile-filter.tsx`, `profiles.tsx`,
   `schema-form.tsx`, `settings.tsx`, `call-detail.tsx`, `lib/accounts.ts`, `common.tsx`, `index.css`.
6. **Port and data folder (TR-009):** `packages/shared/src/connect.ts` (`bridgeOverrides`, `withBridge`), the
   dashboard route, the gateway's client check, `apps/cli/src/commands/connect.ts`, `apps/cli/src/mcpier.ts`
   (`stdio --home --port`), `meta/meta-tools.ts` and `meta/service.ts` (the port in the approval message),
   Settings.
7. **TR-015:** `approvals/service.ts`, `backup/service.ts` (`keepStricter`, profile names), `backup/crypto.ts`,
   `registry/icons.ts` (slot hand-over).
8. **Tests** beside each (see build.md), then the checks, the walk, the docs.

## Risks

- TR-027 hides weak matches the model used to get: covered by A-2 in the spec.
- The sidebar moving to 1024 px changes every page at 768-1023 px: walked at 768 px.

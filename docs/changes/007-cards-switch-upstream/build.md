# Build note: The cards setting also stops MCPier claiming cards to servers (TR-040)

Branch `fix/cards-switch-upstream`, from `main` at `61e7b29`. Built 2026-12-12. Merged as PR 25 (merge `bca6397`).

## Problem

GitHub's `create_pull_request`, called through MCPier from Claude Code, answered "An interactive form has been
shown to the user" and opened nothing; no form appeared, by `call_tool` or by the tool's own name.

## Cause

MCPier declared the MCP Apps extension (`io.modelcontextprotocol/ui`) to every server, always: a constant,
`UPSTREAM_CAPABILITIES` in `packages/core/src/upstream/client.ts`, used in `initialize` and restated per request.
GitHub's server defers its form-backed write tools to a form whenever its client declares the extension
(`shouldDeferToForm` in github-mcp-server). The "Cards in the chat" setting only governed the pass-through to
chat apps, so turning it off did not help.

## Change

- `upstream/client.ts`: `upstreamCapabilities(cards)` replaces the constant; `createUpstreamClient` reads the
  setting when the client is made; `callUpstreamTool` always states the capabilities per request on 2026-07-28
  connections, so the next call follows a change.
- Both connectors take a required `cards: () => boolean`; `runtime.ts` and `connection-test.ts` pass
  `appsEnabled(settings())`.
- `manager.ts`: a change of `apps.enabled` restarts each ready server or account on an older connection, logging
  "Cards setting changed; restarting it".
- Settings hint and README say what off now does.
- Fixtures: `draft_form` on the card server (a form for card clients, otherwise done, like GitHub's tools);
  `client_caps` on the stdio fixture behind `MCPIER_FIXTURE_CLIENT_CAPS=1`.
- Tests: `packages/core/test/cards-upstream.test.ts` (new), `apps.test.ts` (tool list), `connectors.test.ts`
  (the new option), `apps/web/test/code-mode.test.tsx` (the hint).

## How it was checked

- **Fail before, pass after:** `cards-upstream.test.ts` before the fix: 2 of 3 failed (no restart, the claim
  stayed). After: 3 of 3 pass, with `apps.test.ts` and `connectors.test.ts` (46 passed).
- **Checks:** type check, lint and format clean. `pnpm test`: 130 files passed, 1 skipped; 1647 tests passed, 5
  skipped, 1 failed: `apps/cli/test/account-commands.test.ts` timed out at 30 s, the known suite-load flake
  (TR-016); it passed twice on its own.
- **Walk** (Windows, dev gateway on port 47801 with a temporary `MCPIER_HOME`, the card fixture and the stdio
  fixture; built dashboard in the browser pane):
  - Cards on: Try a tool on `board__draft_form` answered `{"status":"awaiting_user_submission"}`.
  - Settings → Cards in the chat off → Save: "Settings saved."; the gateway log read
    `"server":"caps","msg":"Cards setting changed; restarting it"`; `board` (2026-07-28) was not restarted.
  - `draft_form` then answered `{"status":"done"}`; `caps__client_caps` answered `{}`.
  - Way back, `mcpier settings set apps.enabled true`: `caps__client_caps` showed the extension again and
    `draft_form` answered `awaiting_user_submission`.
  - Awkward: off and on again in quick succession: each change restarted `caps` once, and it ended ready with
    the extension.
  - The Settings hint shows the new wording (screenshot in the session).
- `node scripts/check-docs.mjs`: no findings.

| Criterion | Result |
|---|---|
| AC-1 | pass (`cards-upstream.test.ts`, walk) |
| AC-2 | pass (`cards-upstream.test.ts`) |
| AC-3 | pass (`apps.test.ts`, `cards-upstream.test.ts`, walk) |
| AC-4 | pass (`cards-upstream.test.ts`, walk) |
| AC-5 | pass (`cards-upstream.test.ts`, walk) |
| AC-6 | pass (`code-mode.test.tsx`, walk) |
| AC-7 | pass, 2026-12-12: with 2.1.2 installed and cards off, GitHub's `create_pull_request` through `call_tool` opened PR 27 and returned its link, no form |

## Found while building

- On a 2026-07-28 connection only tool calls follow a change at once; `tools/list` and `resources/read` keep
  the capabilities the connection was opened with until it reconnects (as the plan expected).

## Not checked

- A server on an older connection with several accounts: the account restart path has no test of its own; it
  is the same check as the server's.
- Whether Claude Code shows cards elsewhere (outside the desktop app's Code tab): not investigated.

## Way back

Revert the merge. The setting itself is unchanged, so no data needs undoing.

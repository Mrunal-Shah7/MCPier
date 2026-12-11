# Plan: The cards setting also stops MCPier claiming cards to servers

**Status:** Merged (PR 25)
**Triage:** [TR-040](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `fix/cards-switch-upstream` from `main`
**EGM review:** skipped (owner, 2026-12-12): the owner agreed the plan without one

## Detailed Implementation Plan

### Files that change

| File | Change |
|---|---|
| `packages/core/src/upstream/client.ts` | edited: the constant `UPSTREAM_CAPABILITIES` becomes `upstreamCapabilities(cards: boolean)`, which returns `{ extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [...] } } }` when `cards` is true and `{}` when false. `createUpstreamClient(mode, hooks)` reads `hooks.cards()` once for the `initialize` capabilities. `callUpstreamTool` on a 2026-07-28 connection always sets the per-request envelope `_meta[CLIENT_CAPABILITIES_META_KEY]` to `{ ...upstreamCapabilities(options.cards), ...(options.elicitation ? { elicitation } : {}) }`, so a change of the setting reaches the next call; legacy connections are unchanged (no envelope). |
| `packages/core/src/upstream/types.ts` | edited: `CallOptions` gains `cards: boolean` (required, so no caller can forget it). |
| `packages/core/src/upstream/stdio-connector.ts`, `http-connector.ts` | edited: their options gain `cards: () => boolean`, passed to `createUpstreamClient` and into each `callUpstreamTool` as `cards: this.options.cards()`. |
| `packages/core/src/manager/runtime.ts` | edited: both connector constructions pass `cards: () => appsEnabled(this.context.settings())`. |
| `packages/core/src/manager/connection-test.ts` | edited: passes `cards: () => appsEnabled(context.settings())`, so Test connection sees what a real start would. |
| `packages/core/src/manager/manager.ts` | edited: `applyConfig` computes `cardsChanged` (previous settings known and `appsEnabled(previous) !== appsEnabled(next)`). For each server runtime and each account runtime with state `ready` whose `protocolVersion` is not `2026-07-28`, it logs `{ server[, account] }, 'Cards setting changed; restarting it'` and calls `restart()`. A runtime not `ready` (starting, retrying, needs_auth, stopped) is left alone: its next connect reads the new value. A runtime already restarting for a connection change is not restarted twice (the cards check runs only when the connection check did not restart it). |
| `packages/test-fixtures/src/card-server.ts` | edited: a new tool `draft_form`: answers `{"status":"awaiting_user_submission"}` when the request's capabilities carry the card extension, otherwise `{"status":"done"}`, like GitHub's form-backed tools. Added to `CARD_TOOL_NAMES`. |
| `packages/test-fixtures/src/stdio-server.ts`, `tools.ts` | edited: with `MCPIER_FIXTURE_CLIENT_CAPS=1`, the stdio fixture also registers `client_caps`, which returns the capabilities its client sent in `initialize`. Off by default, so no other test's tool list changes. |
| `packages/core/test/apps.test.ts` | edited: the "MCPier tells servers it can show cards" and elicitation tests stay (AC-3); new tests for AC-1, AC-2, AC-4, AC-5 (below). Any test that counts the card fixture's tools takes `draft_form` into account. |
| `apps/web/src/pages/settings.tsx` | edited: the "About cards in the chat" hint text becomes the spec's wording. |
| `apps/web/test/code-mode.test.tsx` | edited: a test that opens Settings and reads the "About cards in the chat" hint (this file already covers the Settings page's code-mode panel) (AC-6). |
| `README.md` | edited: "Cards in the chat": turning it off also tells servers MCPier cannot show cards, so servers that would ask through a card (GitHub's pull request and issue forms) act directly. |
| `docs/system-review/03-client-endpoint-and-meta-tools.md`, `01-servers.md` | edited: the cards row says what the setting now does upstream; servers restart on a cards change on older connections; a planned-change row for change 007. |
| `docs/changes/007-cards-switch-upstream/build.md` | new. |

Migrations: none (the setting `apps.enabled` already exists).

### Order of work

1. Fixtures: `draft_form` on the card server, `client_caps` on the stdio fixture behind the variable; build
   test-fixtures. Fix any card-tool count in `apps.test.ts`. Checks pass (nothing else changed).
2. Write the new core tests for AC-1, AC-2, AC-5 and AC-4; run them and see them fail.
3. `client.ts`, `types.ts`, both connectors, `runtime.ts`, `connection-test.ts`: the capability follows the
   setting. AC-1, AC-2, AC-3, AC-5 pass.
4. `manager.ts`: the restart on a change. AC-4 passes.
5. Settings hint, its web test, README. AC-6 passes.
6. Full checks (`pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`), the walk, system reviews,
   `build.md`, `node scripts/check-docs.mjs`.

### Risks

- **A server stops offering card tools once cards are off** (it checks the capability before listing them):
  expected and stated in the spec; MCPier already handles tool-list changes. Noticed by the AC-5 test and the
  walk.
- **Other requests on a 2026-07-28 connection** (`tools/list`, `resources/read`) still carry the capabilities the
  connection was opened with until it reconnects; only tool calls follow the setting at once. Acceptable: forms
  come from tool calls, which is what the spec promises. Written into the build note.
- **Restarting legacy servers on a change** can fail a call in flight. Limited to `ready` legacy servers and to a
  deliberate change in Settings. Riskiest step: 4 (restarts touch every server and account runtime).
- **Forgetting a connector construction site:** `cards` is a required option, so the type check catches it.

### Proof

| Criterion | Shown by |
|---|---|
| AC-1 | `apps.test.ts`: with `apps.enabled: false`, the stdio fixture (legacy handshake, `MCPIER_FIXTURE_CLIENT_CAPS=1`) reports no `io.modelcontextprotocol/ui` in its `initialize` capabilities |
| AC-2 | `apps.test.ts`: with cards off, the card fixture's `seenCapabilities()` for a `board__client_caps` call has no extension; turned back on, the next call has it again, with no restart |
| AC-3 | the existing "MCPier tells servers it can show cards" and "keeps the card extension when it forwards elicitation" tests |
| AC-4 | `apps.test.ts`: changing `apps.enabled` restarts the ready legacy stdio fixture once (its pid changes, its log has "Cards setting changed; restarting it"), leaves the 2026-07-28 card fixture running and a stopped server stopped |
| AC-5 | `apps.test.ts`: `board__draft_form` through `call_tool` answers `awaiting_user_submission` with cards on and `done` with cards off |
| AC-6 | web test of the Settings page hint; the walk |
| AC-7 | the owner, against real GitHub after the release |

Commands: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `node scripts/check-docs.mjs`.
Hands-on, Windows, on a dev gateway (temporary `MCPIER_HOME`, port 47801) with the card fixture and the stdio
fixture: turn cards off in Settings and save; the stdio server restarts (its log line), the card server does not;
Try a tool on `draft_form` answers `done`. Way back: turn cards on again; `draft_form` answers
`awaiting_user_submission` and the card tools are offered again.

### Rejected alternatives

- **Restart every server on a change, modern ones too:** simpler, but the spec promises no restart for
  2026-07-28 connections and the per-request envelope makes one unnecessary.
- **Rebuilding the SDK client's own capabilities in place:** the SDK has no supported way to change them after
  `connect`; the per-request envelope is the documented route on 2026-07-28 connections.
- **A `client_caps` tool on every fixture server:** would change the tool count in many unrelated tests; the
  variable keeps it to the tests that ask for it.

## Decided while building

- `cards` is a fifth parameter of `callUpstreamTool`, filled by each connector from its `cards()` option,
  instead of a field of `CallOptions`: `CallOptions` is built by the runtime and meta layers, which have no
  reason to know the setting, and the connector already holds it. Still required, so the type check catches a
  missed call.
- AC-1, AC-2, AC-4 and AC-5 are tested in a new file, `packages/core/test/cards-upstream.test.ts`, with its own
  gateway (the card fixture, a legacy stdio fixture with `client_caps`, a disabled server), instead of
  `apps.test.ts`: changing the setting restarts servers, which would disturb the other card tests sharing that
  gateway. `apps.test.ts` only gains `draft_form` in its expected tool list.

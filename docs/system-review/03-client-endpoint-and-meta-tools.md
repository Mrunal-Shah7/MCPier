# 03. Client endpoint and meta-tools

_2026-12-10. Made from the code, SPEC.md (2.0.0, sections 2, 4 and 5) and README.md. Marks: see
[README.md](README.md)._

## Planned changes

| Change | Kind | What will change | Triage | State |
|---|---|---|---|---|
| [034](../changes/034-own-skills/spec.md) | full | The owner's own skills beside the servers'; `list_servers` names them | TR-079 | built (`feature/own-skills`) |
| [028](../changes/028-server-skills/spec.md) | full | Skills natively and through `load_skill`; servers' instructions in `list_servers` | TR-071 | built (on `development`) |
| [033](../changes/033-meta-tool-texts/spec.md) | full | The owner can edit the meta-tools' descriptions and the instructions | TR-078, TR-080 | built (on `development`) |
| [029](../changes/029-tool-change-review/spec.md) | full | Nothing for clients: changed tools are listed for the owner only | TR-073 | built (on `development`) |
| [025](../changes/025-debug-run-fixes/build.md) | light | The debug run's bugs | TR-059 to TR-066 | built (`fix/debug-run-59`) |
| [009](../changes/009-images-in-results/spec.md) | full | The Tester draws image results, proved with a real PNG | TR-043 | merged (PR 28) |
| [007](../changes/007-cards-switch-upstream/spec.md) | full | The cards setting also decides what MCPier tells servers | TR-040 | merged (PR 25) |
| [005](../changes/005-ui-review-fixes/spec.md) | full | search_tools cuts weak matches; Tools and Try a tool list every tool | TR-025, TR-027, TR-034 | merged (PR 22) |

## What it is for

What MCP clients see: one MCP endpoint that exposes a few meta-tools instead of every upstream tool, so the
model finds and calls tools across all servers with a small context. Also the dashboard's Tools page and Tester.

## Who uses it, and where

- **People:** MCP clients (Claude Code, Claude Desktop, Codex, Cursor, VS Code, others) and the model in them;
  the user on the Tools page and in the Tester.
- **Endpoints:** `/mcp` (every enabled server) and `/mcp/p/<profile>` (module 07) (`packages/core/src/gateway/app.ts`,
  `mcp-endpoint.ts`) [code]
- **Screens:** `/tools` with the Search (the default), Catalog and Try a tool tabs (`apps/web/src/pages/tools.tsx`, `tester.tsx`;
  `/tester` redirects) [code]
- **CLI:** `mcpier tools list|search|call|enable|disable`, `mcpier stdio` / `bridge` (module 10) [code]
- **Backend:** `packages/core/src/meta/` (meta-tools, mcp-server, search, validation, truncate, signature, apps,
  request-state, recorder), `manager/catalog.ts`, `store/tool-cache.ts` [code]

## How it works

- **Protocol:** the client side is a stateless 2026-07-28 MCP server; older clients on `2025-11-25` sessions are
  served on the same endpoint [code; README.md]. The MCP SDK v2 packages are used, not a hand-rolled protocol
  (`packages/core/package.json`) [code].
- **Meta-tools** (`packages/core/src/meta/meta-tools.ts`) [code]:
  - `list_servers`: each server's status, accounts and default account, with a hint and a sign-in link when one
    needs sign-in.
  - `search_tools`: MiniSearch over every tool of the caller's profile (`meta/search.ts`); limit 5 by default,
    at most 20; results carry TypeScript signatures (`meta/signature.ts`).
  - `call_tool`: validates arguments with Ajv against the tool's schema (`meta/validation.ts`), applies approvals
    and the firewall (module 05), takes `account`, cuts results over the size limit (`meta/truncate.ts`), records
    the call (module 06).
  - `execute`: module 04. The `codeMode.exposure` setting shows `call_tool` (`classic`), `execute` (`code`) or
    both (`both`, the default) (`packages/shared/src/code-mode.ts`) [code].
  - Failures a model can act on are error results (`isError`), never protocol errors [code].
- **Elicitation:** `input_required` with MCPier's signed `requestState` (HMAC key in `state-key`)
  (`meta/request-state.ts`) [code].
- **Cards in the chat (MCP Apps):** for clients that declare the `io.modelcontextprotocol/ui` extension, each
  server's card tools are listed under their own names with card URIs rewritten to `ui://mcpier/<server>/…`,
  tools a card may call are listed with visibility `app`, and cards are read through MCPier; every call still
  takes the `call_tool` path. Off with `apps.enabled: false` (`meta/apps.ts`, `packages/shared/src/apps.ts`) [code].
  The same setting decides what MCPier tells servers (`upstreamCapabilities`, `upstream/client.ts`): with cards
  off it declares no card extension, in `initialize` and per request on 2026-07-28 connections, so servers that
  would answer with a form (GitHub's write tools) act directly [tested: `cards-upstream.test.ts`, TR-040]
- **Tools page:** per-tool enable switches (`POST /api/tools/:fullName/{enable|disable}`), and the search exactly
  as `search_tools` runs it (`GET /api/tools/search`) [code].
- **Tester:** a form generated from the tool's schema; runs "as the model sees it" (the `call_tool` path) or raw
  (`POST /api/tools/:fullName/test`, recorded as client `dashboard-tester`); validation through
  `POST /api/tools/:fullName/validate` [code]. Image blocks are drawn on a canvas (the page allows no `data:` or
  `blob:` images); seen working with a real PNG in both modes on 2026-12-15 (change 009) [observed; tested:
  `tester.test.tsx` "draws a real PNG"].

## Rules it enforces

- Tool names are `server__tool` [code].
- Disabled tools are not found or callable [code].
- Arguments are validated before a call; schema depth limit and the result size limit apply [code; SPEC.md 5.1].
- A name taken by a meta-tool or an earlier server is not passed through as a card tool [code].
- `search_tools` leaves stop words out and returns a tool only when it matches every word of a one- or two-word
  query, two thirds of a longer one [tested: `meta-search.test.ts`, TR-027].
- The dashboard's Tools → Search and Try a tool list every tool before anything is typed, with a server filter
  [tested: `pages.test.tsx`, `tester.test.tsx`, TR-034]; as the model sees it, Try a tool does not run a form with
  problems [tested: `tester.test.tsx`, TR-025].

## Since change 025

- The account of a call is always passed on, `default` too, so a profile's limit holds [tested: `debug-run.test.ts`].
- In code-only mode `list_servers` points at `execute`, not `call_tool` [code]. Symbols in a search are not words [tested: `debug-run.test.ts`].

## Since change 026

- `list_servers` shows a server whose own sign-in is missing as `ready`, without a sign-in link, when the account the
  caller's calls use is the one its tools come from; a profile whose calls use another account sees the server's own
  state [tested: `debug-run-behaviour.test.ts`].
- Run in Try a tool works right after typing (TR-068) [tested: `debug-run.test.tsx`].
- MCPier's signed state names the account an approval was asked for (key `ac`), on servers with several; a retry with
  another account, or a state without one, is refused [tested: `debug-run-behaviour.test.ts`].

## Since change 029

- `list_servers` and `search_tools` say nothing of changed tools; a new definition reaches the model at the next listing,
  as before [tested: `tool-changes-gateway.test.ts`].

## Since change 033

- Every text of the meta-tools and the instructions is in `packages/core/src/meta/meta-texts.ts`. The owner's own, in
  `settings.metaDescriptions`, takes its place in every Code mode, for all clients and profiles; names, titles, inputs and
  behaviour stay [tested: `meta-texts.test.ts`].
- With nothing edited, clients get what they got before, in each Code mode and on both protocols [tested: 12 snapshots].
- An open 2025-11-25 session gets a changed description with its next list, in the same place, also when only Code mode
  changed (TR-080). It keeps the instructions it began with [tested: `meta-texts.test.ts`].
- `GET /api/meta-texts` answers what `tools/list` and the instructions say now, with MCPier's own text beside each
  [tested: `meta-texts.test.ts`].

## Since change 028

- While the profile has a skill on offer, `/mcp` declares the Skills extension and serves `skill://mcpier/<server>/<skill>/…`; only the
  addresses are MCPier's. The list holds at most 100 skills and 512 KiB, a name once; every skill on offer answers by its
  address [tested: `skills-gateway.test.ts`, `skills.test.ts`].
- Then `load_skill` is listed too, in every Code mode; `search_tools` puts up to 3 matching skills above the tools; the
  instructions begin with a fixed text on who wrote a skill, also before the owner's own [tested: `skills-gateway.test.ts`].
- With nothing on offer, clients see what they saw before: tools, capabilities, search answers [tested: `skills-gateway.test.ts`, the 12
  snapshots of `meta-texts.test.ts`].
- `list_servers` passes on each server's instructions, marked as the server's, 2,000 characters at most, not in scripts [tested:
  `skills-gateway.test.ts`].
- An open session on the older protocol gets and loses `load_skill` at its next request; the native way needs a new connection
  [tested: `skills-gateway.test.ts`].

## Since change 034

- The owner's skills have ids `@own:<name>` and addresses `skill://mcpier/@own/<name>/…`. They come before a server's of the same name, and the
  header says "Added to MCPier by the user" with the GitHub address, if any [tested: `own-skills.test.ts`].
- `list_servers` names the first 20 with their descriptions, in the text and as `ownSkills`; scripts do not get them. Without any, its answer
  is what it was [tested: `own-skills.test.ts`; Claude Code found and followed one in 3 of 3 runs].

## Problems found

| # | Problem | Status |
|---|---|---|
| 1 | Try a tool runs a form that shows errors and answers with a dump of the whole schema (TR-025) [observed] | fixed, change 005 |
| 2 | `search_tools` returns unrelated tools when nothing fits (TR-027) [observed] | fixed, change 005 |
| 3 | MCPier told every server it can show cards, even with cards off, so GitHub's write tools answered with a form no chat app showed (TR-040) [observed] | fixed, change 007 |
| 4 | An open session on the older protocol kept the old `search_tools` text after Code mode changed between Code and Both (TR-080) [code] | fixed, change 033 |

## Questions

None open. SPEC.md is the statement of intent (owner, 2026-12-10); it does not describe cards in the chat (its section 11 still lists MCP Apps as later work) yet, so README.md and this review stand in for it until the owner updates SPEC.md (T-004).

## How to test it

Checklist: [00-smoke.md](checklists/00-smoke.md) rows S-08 and S-09. Tests: `packages/core/test/meta-tools.test.ts`,
`meta-tools-live.test.ts`, `meta-search.test.ts`, `mcp-endpoint.test.ts`, `mcp-sessions.test.ts`, `apps.test.ts`,
`cards-upstream.test.ts`,
`exposure.test.ts`, `signature.test.ts`, snapshots in `packages/core/test/__snapshots__/`,
`apps/web/test/tester.test.tsx`. Test data: the fixture servers, the card fixture
(`packages/test-fixtures/src/card-server.ts`).

## Not yet checked

The Tester (model mode) walked by the smoke checklist on 2026-12-10 ([run](../runs/2026-12-10-smoke.md)) [observed]. Not walked with a real MCP client.

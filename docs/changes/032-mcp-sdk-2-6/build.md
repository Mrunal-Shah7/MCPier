# Build note: MCP SDK 2.6.0 (TR-077)

Branch `chore/mcp-sdk-2.6.0`, from `development` at `3ae723b`. Built 2026-12-26. Merged into `main` as PR 44.

## Problem

Server skills ([change 028](../028-server-skills/spec.md)) need the MCP SDK's Skills extension, which came with 2.4.0.
MCPier used 2.3.1. 2.6.0 is the current version, and serves skills through the `extensions` option; the way of 2.4.0 is
deprecated.

## Cause

Not a bug.

## Change

- **Packages:** `@modelcontextprotocol/client` and `server` 2.3.1 → 2.6.0 in `packages/core`, `packages/test-fixtures` and
  `apps/cli`. `@opentelemetry/api` comes with them; MCPier does not turn it on.
- **Gateway:** `packages/core/src/oauth/service.ts` no longer removes a second `prompt` from a sign-in address (TR-053): the
  SDK now replaces it itself.
- **Tests:** a tool that declares an output schema can ask for input (`manager-calls.test.ts`), with a `call` option for the
  changing fixture. `changes-commands.test.ts` "lists, shows and marks" may take 90 s: it runs the CLI ten times.
- **Docs:** system reviews 01, 02 and 10.

What changes for people, all from the SDK:

- A tool with an output schema that asks the user something no longer fails with "did not return structured content".
- On 2026-07-28 HTTP connections, a tool that marks a `number` input with `x-mcp-header` is left out of the list, as the
  protocol now says.
- An output schema whose `$id` or `$ref` has an invalid scheme (`my_tool:output`) no longer compiles, so calling that tool
  answers an error.
- A large message from a stdio server is read in linear time, and one too long to read no longer loops for ever.

## How it was checked

- **Commands:** type check, lint, format check: clean. `pnpm test`: 1929 passed, 1 failed (TR-076, as on `main`), 5 skipped.
  `pnpm package:pack`, then `scripts/smoke-install.mjs`: 11 of 11 steps, the installed package with `/mcp` for an old and a
  new client, a profile, the dashboard, the bridge, doctor and npx.
- **The new test** fails on 2.3.1 ("Tool ship has an output schema but did not return structured content") and passes on
  2.6.0. The three `prompt` tests of TR-053 pass without the workaround; on 2.3.1 without it one fails.
- **Hands-on** (guarded test gateway on 47811, fixtures): a stdio, a stateless HTTP and an older HTTP server connected; an
  accented text through a tool of each; a 3 MB answer over stdio; one script with tools of all three; a failing tool; a
  crash, after which the server was ready again; a client over the stdio bridge.
- **Run log:** none.
- Test data created was removed: gateway and fixtures stopped, folders deleted, ports free.

## Found while building

- Loading the SDK takes about 60 ms longer (`import` of client or server, median of 9 runs), beside a CLI start of over a
  second.

## Not checked

- OAuth by hand: the 67 sign-in tests run against the fixture, not a real provider. Microsoft 365 (TR-053) was not signed in
  to again.
- Real MCP servers and real client apps.
- The two stricter rules (`x-mcp-header`, `$id`) are from the SDK's changelog, not tried.
- No fresh-context review: the only product code changed is the removed workaround (four lines).

## Way back

Revert the merge; the workaround comes back with it. No stored data changes.

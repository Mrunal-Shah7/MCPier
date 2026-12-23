# Build note: Microsoft 365 sign-in sends `prompt` twice (TR-053)

Branch `claude/project-thread-o8lpf8`, from `main` (`018b7c4`). Built 2026-12-23; merged in PR 35, released in 2.3.2.

## Problem

Signing in to the hosted Microsoft 365 server (`https://microsoft365.mcp.claude.com/mcp`) with `offline_access`
among the scopes ends on Microsoft's page with AADSTS9000411: the parameter `prompt` is duplicated.

## Cause

The authorization endpoint this server advertises already carries `prompt=select_account` (read from its
`/.well-known/oauth-authorization-server` on 2026-12-23). For `offline_access` the MCP SDK's `startAuthorization` adds `prompt=consent`
with `searchParams.append`, so the address holds both. MCPier calls it in `packages/core/src/oauth/service.ts`
(`startSignIn`) and passed the result on unchanged. MCPier uses `@modelcontextprotocol/client` 2.3.1, which still
appends; 2.6.0 uses `set`.

## Change

- **Core:** `packages/core/src/oauth/service.ts`: after the SDK builds the address, only the last `prompt` (the
  SDK's) is kept. Without `offline_access` the endpoint's own `prompt` stays. The SDK was not upgraded: three minor
  versions is a wider change than this bug needs.
- **Fixture:** `packages/test-fixtures/src/http-oauth.ts`: the authorization endpoint can carry a query, and refuses
  any repeated parameter, as Microsoft does.
- **Docs:** system review 02, triage, handover.

## How it was checked

- **New tests** in `packages/core/test/oauth-scopes.test.ts`, through a real gateway and the OAuth fixture: a prompt
  in the endpoint is replaced and sign-in completes (failed before the fix with the fixture's 400, passes after);
  the endpoint's own prompt stays without `offline_access`; a plain endpoint still gets one prompt.
- `pnpm typecheck`, `pnpm lint`, the docs check: clean.
- **Full suite, on Linux** with stand-ins for `whoami.exe` and `icacls.exe`: 1632 passed, 19 failed, 42 skipped. The
  same 19 tests fail on unchanged `main` in the same environment (Windows paths and tools, Node 22 instead of 24).

## Not checked

- The full suite on Windows.
- The dashboard's sign-in button by hand; the tests start the sign-in through the admin API.
- A real Microsoft sign-in; only the server's public metadata was read. It advertises `offline_access`, so MCPier
  asks for it even when it is not among the configured scopes: removing it there does not avoid the bug.
- Whether the hosted server then accepts MCPier. Anthropic's
  [setup page](https://claude.com/docs/cowork/3p/connectors-m365) describes it for Claude Desktop with an app
  registered in the user's own Entra tenant and allowlisted by Anthropic. The server also offers dynamic
  registration, which MCPier uses when no client ID is set; whether Microsoft accepts MCPier's redirect address
  (`/oauth/callback`) for that client is unknown. The endpoint is Microsoft's `organizations` one: work or school
  accounts only.

## Way back

Revert the commit. Nothing stored changes.

# Build note: Microsoft 365 sign-in refused with AADSTS9010010 (TR-055)

Branch `fix/oauth-no-resource`, from `main` at `b294cd0`. Built 2026-12-24; merged in PR 37, released in 2.4.0.

## Problem

On the owner's gateway, after updating to 2.3.2, signing in to the hosted Microsoft 365 server
(`https://microsoft365.mcp.claude.com/mcp`) fails: Microsoft answers AADSTS9010010, the `resource` parameter does
not match the scope.

## Cause

That server publishes no protected-resource metadata (its metadata URL answers 404). `discover()` in
`packages/core/src/oauth/service.ts` then fell back to the server URL as the RFC 8707 `resource` and sent it with
the authorization request, the code exchange and every refresh. Microsoft does not know that URL as a resource
and refuses it. The MCP SDK's own `selectResourceURL` sends no `resource` when there is no metadata.

## Change

- `packages/core/src/oauth/service.ts`: `DiscoveryInfo.resource` is optional and set only from the server's
  protected-resource metadata (still checked against the server URL). Without metadata no `resource` goes into
  the authorization request, the stored record, the pending sign-in, and so neither into the code exchange nor
  a refresh.
- `packages/test-fixtures/src/http-oauth.ts`: a `protectedResourceMetadata: false` mode that behaves like the
  Microsoft server: metadata URL 404, no `resource_metadata` in the 401, the authorization server on the MCP
  server's own origin, and any `resource` refused with `invalid_target` (AADSTS9010010).
- `packages/core/test/oauth-no-resource.test.ts`: sign in, call, refresh with no `resource` anywhere; a server
  with metadata still sends the resource it names.

## How it was checked

- The new test fails before the fix (the sign-in page says "invalid_target (AADSTS9010010 …)") and passes after.
- Every test that uses the OAuth fixture: `oauth-flow`, `oauth-api`, `oauth-scopes`, `oauth-store`,
  `accounts-oauth`, `security-review`, `call-log-gateway`, `chat-sign-in`, `icons-gateway`, the fixture's own
  tests and the CLI's `auth.test.ts`: 123 passed.
- `pnpm test` (with build): 1688 passed, 5 skipped, 1 failed: `tester.test.tsx` (a dashboard page this change
  does not touch), which passes alone (TR-016). `pnpm typecheck`, lint and the docs check: clean.

## Not checked

- Signing in to the real Microsoft 365 server: it needs the owner's own Entra app and Anthropic's allowlist
  (change 019's note), so the fixture stands in for it. The owner checks it on their gateway after the release.

## Found while building

- Nothing.

## Way back

Revert the commit. A server without metadata gets the server URL as `resource` again. Records signed in with this
fix carry no `resource`; after a revert their refreshes send none, which works for the servers that accepted it.

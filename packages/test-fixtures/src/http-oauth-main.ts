#!/usr/bin/env node
// Runs the OAuth fixture as its own process, for manual checks: `node http-oauth-main.js`.
// Prints "READY <mcp url> <issuer>" on stdout once both servers are listening. The
// authorization endpoint approves every request at once (test mode). With
// MCPIER_FIXTURE_API_KEY set, an `X-Api-Key` header with that value also opens the MCP endpoint
// (a server that takes a key or OAuth; change 022's walk).
import { startOAuthFixture } from './http-oauth.js';

const apiKey = process.env.MCPIER_FIXTURE_API_KEY;
const fixture = await startOAuthFixture({
  accessTokenLifetimeSeconds: 120,
  ...(apiKey ? { apiKey: { header: 'X-Api-Key', value: apiKey } } : {}),
});
process.stdout.write(`READY ${fixture.mcpUrl} ${fixture.issuer}\n`);

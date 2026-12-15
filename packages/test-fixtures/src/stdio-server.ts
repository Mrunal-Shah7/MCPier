#!/usr/bin/env node
// Fake MCP server over stdio. Serves both protocol eras (2026-07-28 and the 2025 handshake);
// with --modern-only it rejects the 2025 handshake, like a modern-only server would.
// Writes a line to stderr on startup, on every tool call and on every cancellation, so log
// capture can be tested.
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createFakeServer, type FixtureServerInfo } from './tools.js';

const log = (line: string) => process.stderr.write(`[fake-stdio] ${line}\n`);
const modernOnly = process.argv.includes('--modern-only');
// Logos and a website for icon tests, as JSON in this variable.
const infoText = process.env.MCPIER_FIXTURE_SERVER_INFO;
const serverInfo = infoText ? (JSON.parse(infoText) as FixtureServerInfo) : undefined;
// Sprint 9: "1" marks echo as destructive (a script may call it all the same).
const destructiveEcho = process.env.MCPIER_FIXTURE_DESTRUCTIVE === '1';
// TR-040: "1" adds client_caps, which reports the capabilities MCPier sent in initialize.
const clientCaps = process.env.MCPIER_FIXTURE_CLIENT_CAPS === '1';
// Change 009: "1" adds image, which returns real PNGs, an SVG or data that is not base64.
const imageTools = process.env.MCPIER_FIXTURE_IMAGES === '1';

serveStdio(
  () =>
    createFakeServer('fake-stdio', {
      stdioTools: true,
      onCall: (tool) => log(`call ${tool}`),
      onCancelled: (tool) => log(`cancelled ${tool}`),
      ...(serverInfo ? { serverInfo } : {}),
      ...(destructiveEcho ? { destructiveEcho } : {}),
      ...(clientCaps ? { clientCaps } : {}),
      ...(imageTools ? { imageTools } : {}),
    }),
  { legacy: modernOnly ? 'reject' : 'serve' },
);
log(`ready pid=${process.pid}${modernOnly ? ' modern-only' : ''}`);

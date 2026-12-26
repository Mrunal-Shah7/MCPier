#!/usr/bin/env node
// Runs the changing fixture as its own process: `node changing-server-main.js --file tools.json --port 0`.
// The file holds a JSON array of tools and is read at every listing, so editing it changes the server.
// Prints "READY <url>" on stdout once it is listening.
import { readFileSync } from 'node:fs';
import { portFromArgs } from './http-common.js';
import { startChangingServer, type ChangingTool } from './changing-server.js';

const file = process.argv[process.argv.indexOf('--file') + 1];
if (!process.argv.includes('--file') || !file) throw new Error('Give the tools file: --file <json>');

const fixture = await startChangingServer({
  tools: () => JSON.parse(readFileSync(file, 'utf8')) as ChangingTool[],
  port: portFromArgs(process.argv),
});
process.stdout.write(`READY ${fixture.url}\n`);

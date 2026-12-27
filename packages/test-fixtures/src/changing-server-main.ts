#!/usr/bin/env node
// Runs the changing fixture as its own process: `node changing-server-main.js --file tools.json --port 0`.
// The file holds a JSON array of tools and is read at every listing, so editing it changes the server.
// With `--announce` it tells subscribed clients when the file changed.
// Prints "READY <url>" on stdout once it is listening.
import { readFileSync, watchFile } from 'node:fs';
import { portFromArgs } from './http-common.js';
import { startChangingServer, type ChangingTool } from './changing-server.js';

const file = process.argv[process.argv.indexOf('--file') + 1];
if (!process.argv.includes('--file') || !file) throw new Error('Give the tools file: --file <json>');

const tools = () => JSON.parse(readFileSync(file, 'utf8')) as ChangingTool[];
const announce = process.argv.includes('--announce');
const fixture = await startChangingServer({
  tools,
  ...(announce ? { notices: 'serve' as const } : {}),
  port: portFromArgs(process.argv),
});
if (announce) watchFile(file, { interval: 200 }, () => fixture.setTools(tools()));
process.stdout.write(`READY ${fixture.url}\n`);

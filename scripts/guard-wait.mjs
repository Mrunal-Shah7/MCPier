#!/usr/bin/env node
// PreToolUse hook for shell commands: blocks waiting that holds the session up (SDLC-GUIDE.md, 6.8).
//
//   - in the foreground: sleeps that add up to more than a minute, and loops that sleep with no count
//   - in the background: loops that sleep with no count and no `timeout`, since nothing would ever end them
//
// Short waits (a server starting) pass. Reads the hook's JSON on stdin; exit 2 blocks and explains. When it is wrong
// for this project, change it in a pull request.

import fs from 'node:fs';

const LIMIT = 60; // seconds

let input = {};
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8'))?.tool_input || {};
} catch {}
const background = input.run_in_background === true;

// Text that is not run here: heredoc bodies and quoted strings (a commit message may say "sleep 90").
const command = String(input.command || '')
  .replace(/<<-?\s*(['"]?)(\w+)\1[\s\S]*?^\s*\2\s*$/gm, '')
  .replace(/@(['"])\r?\n[\s\S]*?^\1@/gm, '')
  .replace(/'[^']*'/g, "''")
  .replace(/"(?:[^"\\$`]|\\.)*"/g, '""');

const UNIT = { s: 1, m: 60, h: 3600, d: 86400 };
function sleeps(text) {
  let total = 0;
  for (const m of text.matchAll(/(?:^|[\s;&|({])sleep\s+(\d+(?:\.\d+)?)([smhd]?)(?=$|[\s;&|)}])/g))
    total += Number(m[1]) * (UNIT[m[2]] || 1);
  for (const m of text.matchAll(/\bStart-Sleep\s+(?:-(?:s|Seconds)\s+)?(\d+(?:\.\d+)?)/gi))
    total += Number(m[1]);
  return total;
}
const waits = (text) => /(?:^|[\s;&|({])sleep\s+["$\d]|\bStart-Sleep\b/i.test(text);

function times(head) {
  let m;
  if ((m = head.match(/seq\s+(?:(-?\d+)\s+)?(-?\d+)\s*\)/))) return Number(m[2]) - Number(m[1] ?? 1) + 1;
  if ((m = head.match(/\{(\d+)\.\.(\d+)\}/))) return Number(m[2]) - Number(m[1]) + 1;
  if ((m = head.match(/(\d+)\.\.(\d+)/))) return Number(m[2]) - Number(m[1]) + 1;
  if ((m = head.match(/<=?\s*(\d+)|-l[te]\s+(\d+)/))) return Number(m[1] ?? m[2]);
  if ((m = head.match(/\bin\s+([^;\n]+)/)) && !/[$`*]/.test(m[1])) return m[1].trim().split(/\s+/).length;
  return Infinity;
}

let seconds = 0;
let endless = false;
let rest = command;
const loop = (whole, head, body) => {
  if (!waits(head + body)) return whole;
  const n = times(head);
  if (n === Infinity) endless = true;
  else seconds += n * sleeps(body);
  return ' ';
};
rest = rest.replace(/\b((?:for|while|until)\b[\s\S]*?)[;\n]\s*do\b([\s\S]*?)\bdone\b/g, loop);
rest = rest.replace(
  /((?:\b(?:for|foreach|while)\s*\([^{]*\)|\d+\.\.\d+\s*\|\s*(?:ForEach-Object|%))\s*)\{([\s\S]*?)\}/gi,
  loop,
);
seconds += sleeps(rest);

if (/(?:^|[\s;&|(])timeout\s+(?:-\S+\s+)*\d/.test(command)) endless = false;

function block(what) {
  console.error(`Blocked: ${what} (SDLC-GUIDE.md, 6.8).
- Waiting for your own command or agent: start it with run_in_background. Its end wakes the session; do not poll it.
- Waiting for CI or anything else outside: do the next step that does not need it, or end the turn and say what is awaited.
- A server starting: a counted loop of up to ${LIMIT} seconds is allowed.
- Nothing will wake the session: run the wait in the background with a count or \`timeout\`, so that it ends.`);
  process.exit(2);
}

if (endless) block('this loop sleeps and has no limit');
if (!background && seconds > LIMIT)
  block(`this command sleeps for up to ${Math.round(seconds)} seconds in the foreground`);

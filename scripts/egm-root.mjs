#!/usr/bin/env node
// Prints the folder where the EGM (Elephant-Goldfish Model) plugin is installed, so a skill can read EGM's own
// SKILL.md files and review standards. EGM's skills cannot be called by the model, and ${CLAUDE_PLUGIN_ROOT} only
// works inside EGM's own files, so the cycle's skills find the folder here instead of guessing a cache path.
//
//   node scripts/egm-root.mjs     prints the folder; exit 1 with the reason when EGM is not installed
//
// Reads ~/.claude/plugins/installed_plugins.json (written by `claude plugin install`). Accepts the install made for
// this project, or a user-wide one.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const record = path.join(os.homedir(), '.claude', 'plugins', 'installed_plugins.json');
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

function fail(why) {
  console.error(`EGM not found: ${why}`);
  console.error('Install it from this repository: claude plugin install egm@egm --scope project');
  process.exit(1);
}

let installs;
try {
  installs = JSON.parse(fs.readFileSync(record, 'utf8'))?.plugins?.['egm@egm'];
} catch (e) {
  fail(`cannot read ${record} (${e.code || e.message})`);
}
if (!Array.isArray(installs) || installs.length === 0) fail(`no egm@egm entry in ${record}`);

// Only an install that is active here counts: one made for this project, or one for every project (user scope).
// An install for another project leaves EGM's reviewers unregistered in this one.
const active = [
  ...installs.filter((i) => i.projectPath && same(i.projectPath, project)),
  ...installs.filter((i) => i.scope === 'user'),
];
if (!active.length) fail(`EGM is installed for other projects but not for ${project}`);
const found = active.find((i) => i.installPath && fs.existsSync(path.join(i.installPath, 'skills', 'egm-review', 'SKILL.md')));
if (!found) fail('the recorded install folder does not contain skills/egm-review/SKILL.md');

console.log(found.installPath);

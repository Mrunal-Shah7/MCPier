#!/usr/bin/env node
// Runs the project's own checks, so that each is run once and nobody waits on one that hangs. SDLC-GUIDE.md, 6.4.
//
//   node scripts/check.mjs          quick: the checks of the modules this branch changed. Use it while building.
//   node scripts/check.mjs --full   every check. Run it once, in the background, when the code is finished.
//
// The output is also kept in .checks/quick.txt or .checks/full.txt (git-ignored), headed by the commit it ran on, so
// the verifier and build.md read that run instead of repeating it. Every command runs even after one fails: one run
// shows every failure. A command that passes its time limit is stopped and counts as failed.
//
// Exit 0: all passed. 1: something failed. 2: nothing could be checked (not set up, or no base to compare with).
//
// Set up in scripts/check.config.json:
//   base               what the branch is compared with, for example "origin/main"
//   timeLimitMinutes   the limit for each command
//   modules            [{ "name", "paths": ["apps/api/"], "run": ["<command>"] }]. A path is a folder or a file. Shared
//                      code belongs in the paths of every module that uses it, so that a change to it checks them all.
//                      Files under docs/ and *.md count as documents, and are not checked, unless a module names them.
//   full               ["<command>"]: every check in CLAUDE.md, "Commands", except the docs check
//
// Commands run from the repository root. No dependencies.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const full = process.argv.includes('--full');

function stop(why) {
  console.error(`check: ${why}`);
  process.exit(2);
}

function git(...args) {
  try {
    return execFileSync('git', ['-c', 'core.quotepath=off', ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}
const lines = (s) => (s || '').split(/\r?\n/).filter(Boolean);

let config;
try {
  config = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'check.config.json'), 'utf8'));
} catch (e) {
  stop(`cannot read scripts/check.config.json (${e.message})`);
}
const { base = 'origin/main', timeLimitMinutes = 20, modules = [], full: everything = [] } = config;
if (!(timeLimitMinutes > 0)) stop('timeLimitMinutes in scripts/check.config.json must be more than 0');

const within = (file, p) => file === p || file.startsWith(p.endsWith('/') ? p : `${p}/`);
const covered = (file) => modules.some((m) => m.paths.some((p) => within(file, p)));
// Documents need no check, unless a module names them: a website's pages, data files the product reads.
const isDoc = (f) => (f.startsWith('docs/') || f.endsWith('.md')) && !covered(f);

const commands = [];
const add = (command) => commands.includes(command) || commands.push(command);
let uncovered = [];

if (full) {
  if (!everything.length)
    stop('"full" in scripts/check.config.json is empty: list the project\'s checks there');
  everything.forEach(add);
} else {
  if (!modules.length)
    stop('"modules" in scripts/check.config.json is empty: list the project\'s modules there');
  const from = git('merge-base', base, 'HEAD');
  if (!from) stop(`cannot compare with "${base}": fetch it, or correct "base" in scripts/check.config.json`);
  const changed = [
    ...new Set([
      // --no-renames lists a moved file under its old path too, so the module it left is checked as well.
      ...lines(git('diff', '--name-only', '--no-renames', from)),
      ...lines(git('ls-files', '--others', '--exclude-standard')),
    ]),
  ].filter((f) => !isDoc(f));
  if (!changed.length) {
    console.log('check: no product file differs from the base; nothing to check');
    process.exit(0);
  }
  const touched = modules.filter((m) => changed.some((f) => m.paths.some((p) => within(f, p))));
  uncovered = changed.filter((f) => !covered(f));
  touched.forEach((m) => m.run.forEach(add));
  console.log(`check: modules changed: ${touched.map((m) => m.name).join(', ') || 'none'}`);
}

const outDir = path.join(root, '.checks');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, full ? 'full.txt' : 'quick.txt');
const out = fs.openSync(outFile, 'w');
const say = (text) => {
  process.stdout.write(text);
  fs.writeSync(out, text);
};

function run(command) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(command, {
      cwd: root,
      shell: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let timedOut = false;
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ command, result, seconds: Math.round((Date.now() - started) / 1000) });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      // The command is a shell: stop what it started too.
      if (process.platform === 'win32')
        spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {}
      }
      finish(`stopped at the ${timeLimitMinutes}-minute limit`);
    }, timeLimitMinutes * 60000);
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => settled || say(d.toString()));
    child.on('error', (e) => finish(`failed (${e.message})`));
    // "exit", then a moment for the last output: a daemon the command left behind can hold the pipes open for ever.
    child.on(
      'exit',
      (code) => timedOut || setTimeout(() => finish(code === 0 ? 'passed' : `failed (exit ${code})`), 500),
    );
    child.on('close', (code) => timedOut || finish(code === 0 ? 'passed' : `failed (exit ${code})`));
  });
}

const dirty = lines(git('status', '--porcelain'))
  .map((l) => l.replace(/^\s*\S+\s+/, ''))
  .filter((f) => !isDoc(f));
say(`Commit: ${git('rev-parse', 'HEAD') || 'none'}\n`);
say(`Product files not committed: ${dirty.join(', ') || 'none'}\n`);
say(`Started: ${new Date().toISOString()}\n`);

const results = [];
for (const command of commands) {
  say(`\n=== ${command}\n`);
  results.push(await run(command));
}

say('\n=== Summary\n');
for (const r of results) say(`${r.result}, ${r.seconds} s: ${r.command}\n`);
if (uncovered.length) say(`Not covered by any module, so not checked here: ${uncovered.join(', ')}\n`);
const failed = results.some((r) => r.result !== 'passed');
say(`${failed ? 'FAILED' : results.length ? 'PASSED' : 'NOTHING RUN'} (${full ? 'full' : 'quick'})\n`);
fs.closeSync(out);
console.log(`Output: ${path.relative(root, outFile).split(path.sep).join('/')}`);
process.exit(failed ? 1 : results.length ? 0 : 2);

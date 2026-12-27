#!/usr/bin/env node
// Runs the skill fixture as its own process: `node skill-server-main.js --dir <folder> --port 0`. Every
// folder under it that holds a SKILL.md is a skill; `instructions.md` beside them is what the server
// sends when a client connects. The folder is read again whenever something in it changes, and clients
// that subscribed are told. Prints "READY <url>" on stdout once it is listening.
import { existsSync, readdirSync, readFileSync, statSync, watch } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { portFromArgs } from './http-common.js';
import { startSkillServer, type SkillFileMap } from './skill-server.js';

const dir = process.argv[process.argv.indexOf('--dir') + 1];
if (!process.argv.includes('--dir') || !dir) throw new Error('Give the folder: --dir <folder>');

function readSkills(): SkillFileMap {
  const files: SkillFileMap = {};
  for (const name of readdirSync(dir!, { recursive: true }) as string[]) {
    const full = join(dir!, name);
    const path = relative(dir!, full).split(sep).join('/');
    if (!statSync(full).isFile() || !path.includes('/')) continue;
    const bytes = readFileSync(full);
    files[path] = bytes.includes(0) ? new Uint8Array(bytes) : bytes.toString('utf8');
  }
  return files;
}
const readInstructions = () => {
  const file = join(dir, 'instructions.md');
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
};

const instructions = readInstructions();
const fixture = await startSkillServer({
  skills: readSkills(),
  ...(instructions !== undefined ? { instructions } : {}),
  port: portFromArgs(process.argv),
});
let timer: NodeJS.Timeout | undefined;
watch(dir, { recursive: true }, () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    fixture.setSkills(readSkills());
    fixture.setInstructions(readInstructions());
    fixture.announce();
  }, 200);
});
process.stdout.write(`READY ${fixture.url}\n`);

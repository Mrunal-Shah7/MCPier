// `mcpier skills add|update|check|set|remove` (change 034): the user's own skills. Nothing is saved before
// it was shown; everything a skill says is printed with what is hidden written out.
import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import {
  FIREWALL_RULE_LABELS,
  OWN_SKILL_HIDDEN_LABELS,
  OWN_SKILL_MAX_BYTES,
  OWN_SKILL_MAX_FILES,
  OWN_SKILLS,
  OWN_SKILLS_API_PATHS,
  revealHidden,
  revealName,
  SKILL_STATE_LABELS,
  type OwnSkillInfo,
  type SkillChangeRequest,
  type SkillCheckResponse,
  type SkillPreview,
  type SkillPreviewRequest,
  type SkillPreviewResponse,
} from '@mcpier/shared';
import { connectApi, type Api } from '../api.js';
import { CliError } from '../errors.js';
import { printJsonSafe } from '../format.js';
import { isInteractive, terminalPrompter, type Prompter } from '../prompt.js';

export interface AddSkillOptions {
  server?: string;
  profile?: string[];
  acceptFindings?: boolean;
  dryRun?: boolean;
  yes?: boolean;
  json?: boolean;
}

/** `release-notes`, or `@own:release-notes` as `skills list` shows it. */
export const ownName = (text: string): string =>
  text.startsWith(`${OWN_SKILLS}:`) ? text.slice(OWN_SKILLS.length + 1) : text;

/** What stands in the STATE column: also why clients do not get one that is on. */
export const ownState = ({ state, hidden, newer }: OwnSkillInfo): string =>
  [
    SKILL_STATE_LABELS[state].toLowerCase(),
    ...(hidden ? [OWN_SKILL_HIDDEN_LABELS[hidden].toLowerCase()] : []),
    ...(newer ? ['newer version on GitHub'] : []),
  ].join('; ');

const LEFT_OUT = new Set(['.git', 'node_modules']);

/** A file, or a folder with everything in it. A link in it stops the adding: it may lead anywhere. */
function readSkill(path: string): SkillPreviewRequest {
  const at = resolve(path);
  let stats;
  try {
    stats = statSync(at);
  } catch {
    throw new CliError(`There is no file or folder at ${at}.`, {
      hint: 'Name a SKILL.md, a folder with one, or an address on GitHub.',
    });
  }
  const found: { path: string; file: string }[] = [];
  let bytes = 0;
  const take = (file: string, name: string) => {
    bytes += lstatSync(file).size;
    found.push({ path: name, file });
    if (found.length > OWN_SKILL_MAX_FILES || bytes > OWN_SKILL_MAX_BYTES)
      throw new CliError(
        `${at} is too large for a skill (at most ${OWN_SKILL_MAX_FILES} files and ${OWN_SKILL_MAX_BYTES / 1024 / 1024} MB).`,
        { hint: "Name the skill's own folder." },
      );
  };
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const name = `${prefix}${entry.name}`;
      if (LEFT_OUT.has(entry.name)) continue;
      if (entry.isDirectory()) walk(join(dir, entry.name), `${name}/`);
      else if (entry.isFile()) take(join(dir, entry.name), name);
      else
        throw new CliError(`${name} is a link, which a skill cannot have.`, {
          hint: 'Put the file itself there.',
        });
    }
  };
  if (stats.isDirectory()) walk(at, '');
  else take(at, basename(at));
  if (found.length === 0) throw new CliError(`${at} is empty.`);
  return {
    files: found.map(({ path: name, file }) => ({ path: name, data: readFileSync(file).toString('base64') })),
  };
}

const isAddress = (text: string) => /^(https?:\/\/|(www\.)?github\.com\/)/i.test(text);

function printPreview(shown: SkillPreview): void {
  const { replaces } = shown;
  console.log(`${revealName(shown.name)}: ${revealName(shown.description)}`);
  if (shown.source) console.log(`From: ${shown.source.url}`);
  console.log(
    `Files: ${shown.files.map(({ path, size }) => `${revealName(path)} (${size} bytes)`).join(', ')}`,
  );
  if (shown.ignored.length > 0)
    console.log(`Left out: ${shown.ignored.length} files that are no part of a skill`);
  if (replaces) {
    const parts = (['added', 'changed', 'removed'] as const)
      .filter((kind) => replaces[kind].length > 0)
      .map((kind) => `${kind} ${replaces[kind].map(revealName).join(', ')}`);
    console.log(`Replaces the one you have: ${parts.join('; ') || 'nothing in it differs'}`);
  }
  // Indented, so that no line of it can look like one of MCPier's.
  console.log(
    `\nSKILL.md:\n\n${revealHidden(shown.text)
      .trimEnd()
      .split('\n')
      .map((line) => `  ${line}`)
      .join('\n')}\n`,
  );
  for (const { file, warning } of shown.findings)
    console.log(
      `The firewall found in ${revealName(file)}: ${warning.rules.map((rule) => FIREWALL_RULE_LABELS[rule]).join('; ')}`,
    );
}

/** Shows what a request gives, asks, and saves it. */
async function addFrom(
  api: Api,
  request: SkillPreviewRequest,
  options: AddSkillOptions,
  prompter: Prompter | undefined,
): Promise<number> {
  const shown = await api.request<SkillPreviewResponse>('POST', OWN_SKILLS_API_PATHS.preview, request);
  if ('choices' in shown) {
    if (options.json) printJsonSafe(shown);
    else {
      console.log('There are several skills at this address. Name one of them:');
      for (const { url } of shown.choices) console.log(`  mcpier skills add ${revealName(url)}`);
    }
    return 1;
  }
  if (!options.json) printPreview(shown);
  if (options.dryRun) {
    if (options.json) printJsonSafe({ preview: shown, saved: false });
    else console.log('Dry run: nothing was saved.');
    return 0;
  }
  const risky = shown.findings.length > 0;
  let accepted = options.acceptFindings === true;
  if (!options.yes || (risky && !accepted)) {
    if (options.yes && !prompter)
      throw new CliError('Nothing was saved: the firewall found something in it.', {
        hint: 'Read it. If you want it all the same, add --accept-findings.',
      });
    if (!prompter && !isInteractive())
      throw new CliError('Nothing was saved: confirming needs a terminal.', {
        hint: 'Run it in a terminal, or add --yes to confirm without a question.',
      });
    const ask = prompter ?? terminalPrompter();
    if (!options.yes && !(await ask.confirm(`Save the skill ${revealName(shown.name)}?`, false))) {
      console.log('Nothing was saved.');
      return 1;
    }
    if (risky && !accepted) {
      accepted = await ask.confirm('Its text looks written to steer the model. Save it all the same?', false);
      if (!accepted) {
        console.log('Nothing was saved.');
        return 1;
      }
    }
  }
  const saved = await api.request<OwnSkillInfo>('POST', OWN_SKILLS_API_PATHS.list, {
    previewId: shown.previewId,
    ...(accepted ? { acceptFindings: true } : {}),
    ...(options.server !== undefined ? { server: options.server } : {}),
    ...(options.profile ? { profiles: options.profile } : {}),
  });
  if (options.json) printJsonSafe({ preview: shown, saved: true, skill: saved });
  else {
    console.log(`Saved ${saved.id} (${ownState(saved)}).`);
    console.log('Clients that are connected may need to reconnect to see it.');
  }
  return 0;
}

export async function skillsAdd(
  from: string,
  options: AddSkillOptions,
  prompter?: Prompter,
): Promise<number> {
  const request = isAddress(from) ? { url: from } : readSkill(from);
  return addFrom(await connectApi(), request, options, prompter);
}

export async function skillsUpdate(
  name: string,
  options: AddSkillOptions,
  prompter?: Prompter,
): Promise<number> {
  return addFrom(await connectApi(), { update: ownName(name) }, options, prompter);
}

export async function skillsCheck(options: { json?: boolean }): Promise<number> {
  const api = await connectApi();
  const { skills, problems } = await api.request<SkillCheckResponse>('POST', OWN_SKILLS_API_PATHS.check);
  if (options.json) printJsonSafe({ skills, problems });
  else {
    const newer = skills.filter((skill) => skill.newer);
    for (const { name } of newer)
      console.log(`${name} has a newer version. To see it: mcpier skills update ${name}`);
    for (const { name, reason } of problems) console.log(`${name}: ${reason}`);
    if (newer.length + problems.length === 0) console.log('Your skills from GitHub are up to date.');
  }
  return problems.length > 0 ? 1 : 0;
}

export interface SetSkillOptions {
  /** `false` from `--no-server`. */
  server?: string | false;
  profile?: string[];
  allProfiles?: boolean;
  json?: boolean;
}

export async function skillsSet(name: string, options: SetSkillOptions): Promise<number> {
  const request: SkillChangeRequest = {
    ...(options.server === false
      ? { server: null }
      : options.server !== undefined
        ? { server: options.server }
        : {}),
    ...(options.allProfiles ? { profiles: null } : options.profile ? { profiles: options.profile } : {}),
  };
  if (Object.keys(request).length === 0)
    throw new CliError('Say what to change.', {
      hint: 'Use --server <name>, --no-server, --profile <name> or --all-profiles.',
    });
  return change(name, request, options);
}

export async function change(
  name: string,
  request: SkillChangeRequest,
  options: { json?: boolean },
): Promise<number> {
  const api = await connectApi();
  const skill = await api.request<OwnSkillInfo>('PATCH', OWN_SKILLS_API_PATHS.one(ownName(name)), request);
  if (options.json) printJsonSafe(skill);
  else {
    const place = skill.server
      ? `with the server ${skill.server}`
      : skill.profiles
        ? `in the profiles ${skill.profiles.join(', ') || '(none)'}`
        : 'in every profile';
    console.log(`${skill.id} is ${ownState(skill)}, ${place}.`);
  }
  return 0;
}

export async function skillsRemove(
  name: string,
  options: { yes?: boolean; json?: boolean },
  prompter?: Prompter,
): Promise<number> {
  if (!options.yes) {
    if (!prompter && !isInteractive())
      throw new CliError('Nothing was removed: confirming needs a terminal.', {
        hint: 'Run it in a terminal, or add --yes to confirm without a question.',
      });
    if (
      !(await (prompter ?? terminalPrompter()).confirm(
        `Remove your skill ${ownName(name)} and its files?`,
        false,
      ))
    ) {
      console.log('Nothing was removed.');
      return 1;
    }
  }
  const api = await connectApi();
  const done = await api.request<{ removed: string }>('DELETE', OWN_SKILLS_API_PATHS.one(ownName(name)));
  if (options.json) printJsonSafe(done);
  else console.log(`Removed ${done.removed}.`);
  return 0;
}

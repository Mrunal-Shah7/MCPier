// `mcpier skills` (change 028): the skills servers publish, which of them clients get, and the switches.
// Everything a skill says was written by its server: it is printed with what is hidden written out.
import {
  API_PATHS,
  OWN_SKILLS,
  OWN_SKILLS_API_PATHS,
  skillSourceUrl,
  type OwnSkillInfo,
  type OwnSkillsResponse,
  FIREWALL_RULE_LABELS,
  revealHidden,
  revealName,
  SKILL_STATE_LABELS,
  SKILLS_API_PATHS,
  splitSkillId,
  type ServerListResponse,
  type ServerSkillsResponse,
  type SkillFileResponse,
  type SkillInfo,
} from '@mcpier/shared';
import { connectApi } from '../api.js';
import { CliError } from '../errors.js';
import { printJsonSafe, shorten, table } from '../format.js';
import { change, ownState } from './own-skills.js';

function idOf(text: string): { server: string; skill: string } {
  const id = splitSkillId(text);
  if (!id) {
    throw new CliError(`"${text}" is not a skill.`, {
      hint: 'Name it <server>:<skill>, as shown by: mcpier skills list',
    });
  }
  return id;
}

const stateOf = (list: ServerSkillsResponse, skill: SkillInfo): string =>
  list.offer ? SKILL_STATE_LABELS[skill.state].toLowerCase() : 'off: server';

const findingOf = ({ finding }: Pick<SkillInfo, 'finding'>): string | undefined =>
  finding &&
  `${revealName(finding.file)}: ${finding.warning.rules.map((rule) => FIREWALL_RULE_LABELS[rule]).join('; ')}`;

export async function skillsList(options: { server?: string; json?: boolean }): Promise<number> {
  const api = await connectApi();
  const names = options.server
    ? [options.server]
    : (await api.request<ServerListResponse>('GET', API_PATHS.servers)).servers.map(({ name }) => name);
  const servers = await Promise.all(
    names.map((name) => api.request<ServerSkillsResponse>('GET', SKILLS_API_PATHS.list(name))),
  );
  const own = (await api.request<OwnSkillsResponse>('GET', OWN_SKILLS_API_PATHS.list)).skills.filter(
    ({ server }) => !options.server || server === options.server,
  );
  if (options.json) {
    printJsonSafe({ servers, own });
    return 0;
  }
  const mine = own.map((skill) => [
    OWN_SKILLS,
    skill.name,
    ownState(skill),
    String(skill.files.length),
    `${skill.server && !options.server ? `(for ${skill.server}) ` : ''}${shorten(revealName(skill.description))}`,
  ]);
  const theirs = servers.flatMap((list) =>
    list.skills.map((skill) => [
      list.server,
      skill.name,
      stateOf(list, skill),
      String(skill.files.length),
      shorten(revealName(skill.description)),
    ]),
  );
  const rows = [...mine, ...theirs];
  console.log(
    rows.length > 0
      ? table(['SERVER', 'SKILL', 'STATE', 'FILES', 'DESCRIPTION'], rows)
      : `${options.server ? `${options.server} publishes` : 'You have none, and your servers publish'} no skills.`,
  );
  const found = [...own, ...servers.flatMap((list) => list.skills)].flatMap((skill) => {
    const finding = findingOf(skill);
    return finding ? [`  ${skill.id}  ${finding}`] : [];
  });
  if (found.length > 0) console.log(`\nThe firewall found:\n${found.join('\n')}`);
  const unsupported = servers.flatMap((list) =>
    list.unsupported.map(({ name, reason }) => `  ${list.server}:${revealName(name)}  ${revealName(reason)}`),
  );
  if (unsupported.length > 0) console.log(`\nNot supported:\n${unsupported.join('\n')}`);
  return 0;
}

export async function skillsShow(id: string, options: { file?: string; json?: boolean }): Promise<number> {
  const { server, skill } = idOf(id);
  if (server === OWN_SKILLS) return showOwn(skill, options);
  const api = await connectApi();
  const read = await api.request<SkillFileResponse>(
    'GET',
    SKILLS_API_PATHS.file(server, skill, options.file),
  );
  if (options.json) {
    printJsonSafe(read);
    return 0;
  }
  const list = await api.request<ServerSkillsResponse>('GET', SKILLS_API_PATHS.list(server));
  const info = list.skills.find(({ name }) => name === skill);
  if (info) {
    console.log(`${id} (${stateOf(list, info)})`);
    console.log(
      `Files: ${info.files.map(({ path, size }) => `${revealName(path)} (${size} bytes)`).join(', ')}`,
    );
    const finding = findingOf(info);
    if (finding) console.log(`The firewall found in ${finding}`);
  }
  console.log(`\n${revealName(read.file)}, written by the server "${server}":\n`);
  console.log(
    read.text === undefined ? `(a binary file of ${read.size} bytes)` : revealHidden(read.text).trimEnd(),
  );
  return 0;
}

async function showOwn(name: string, options: { file?: string; json?: boolean }): Promise<number> {
  const api = await connectApi();
  const read = await api.request<SkillFileResponse>('GET', OWN_SKILLS_API_PATHS.file(name, options.file));
  if (options.json) {
    printJsonSafe(read);
    return 0;
  }
  const { skills } = await api.request<OwnSkillsResponse>('GET', OWN_SKILLS_API_PATHS.list);
  const info = skills.find((skill) => skill.name === name) as OwnSkillInfo;
  console.log(`${info.id} (${ownState(info)})`);
  console.log(`Added by you${info.source ? `, from ${skillSourceUrl(info.source)}` : ''}.`);
  console.log(
    `Files: ${info.files.map(({ path, size }) => `${revealName(path)} (${size} bytes)`).join(', ')}`,
  );
  const finding = findingOf(info);
  if (finding) console.log(`The firewall found in ${finding}`);
  console.log(`\n${revealName(read.file)}:\n`);
  console.log(
    read.text === undefined ? `(a binary file of ${read.size} bytes)` : revealHidden(read.text).trimEnd(),
  );
  return 0;
}

export async function skillsSwitch(
  target: string,
  on: boolean,
  options: { json?: boolean },
): Promise<number> {
  const api = await connectApi();
  const id = target.includes(':') ? idOf(target) : undefined;
  if (id?.server === OWN_SKILLS) return change(id.skill, { on }, options);
  const list = await api.request<ServerSkillsResponse>(
    'PATCH',
    SKILLS_API_PATHS.list(id?.server ?? target),
    id ? { skill: id.skill, on } : { offer: on },
  );
  if (options.json) {
    printJsonSafe(list);
    return 0;
  }
  const state = on ? 'on' : 'off';
  console.log(id ? `${target} is ${state}.` : `Skills and instructions of ${target} are ${state}.`);
  if (id && on && !list.offer)
    console.log(
      `Clients still get none of ${id.server}'s skills. To offer them: mcpier skills enable ${id.server}`,
    );
  return 0;
}

// `mcpier changes` (change 029): what changed in the servers' tools since the owner last looked.
import {
  API_PATHS,
  CHANGE_KIND_LABELS,
  CHANGE_STATE_LABELS,
  CHANGES_API_PATHS,
  CHANGES_UNAVAILABLE,
  comparisonOf,
  DEFINITION_FIELD_LABELS,
  FIREWALL_RULE_LABELS,
  revealHidden,
  revealName,
  type ChangeWarning,
  type MarkSeenResponse,
  type ServerChangesResponse,
  type ServerListResponse,
  type StatusResponse,
} from '@mcpier/shared';
import type { ChangeEntry } from '@mcpier/shared';
import { connectApi, type Api } from '../api.js';
import { CliError } from '../errors.js';
import { printJsonSafe, table } from '../format.js';

const NOTHING = 'Nothing changed since you last looked.';

const when = (iso: string) => new Date(iso).toLocaleString();

/** A tool by its name, as before; anything else with what it is. */
const titleOf = ({ kind, name }: Pick<ChangeEntry, 'kind' | 'name'>): string =>
  kind === 'tool'
    ? revealName(name)
    : kind === 'instructions'
      ? CHANGE_KIND_LABELS.instructions
      : `${CHANGE_KIND_LABELS[kind]} ${revealName(name)}`;

export async function changesList(options: { json?: boolean }): Promise<number> {
  const api = await connectApi();
  const { callLog } = await api.request<StatusResponse>('GET', API_PATHS.status);
  if (callLog?.store === 'log') throw new CliError(CHANGES_UNAVAILABLE);
  const { servers } = await api.request<ServerListResponse>('GET', API_PATHS.servers);
  const changed = servers.flatMap(({ name, changes }) => (changes ? [{ name, changes }] : []));
  if (options.json) {
    printJsonSafe({ servers: changed });
    return 0;
  }
  if (changed.length === 0) {
    console.log(NOTHING);
    return 0;
  }
  console.log(
    table(
      ['SERVER', 'CHANGED', 'ADDED', 'REMOVED', 'SKILLS', 'INSTRUCTIONS', 'WARNINGS', 'NOTICES'],
      changed.map(({ name, changes }) => [
        name,
        String(changes.changed),
        String(changes.added),
        String(changes.removed),
        String(changes.skills ? changes.skills.changed + changes.skills.added + changes.skills.removed : 0),
        changes.instructions ? 'changed' : '',
        String(changes.warned),
        changes.silenced ? 'off' : 'on',
      ]),
    ),
  );
  console.log('');
  console.log('See them with: mcpier changes show <server>');
  return 0;
}

async function read(api: Api, server: string): Promise<ServerChangesResponse> {
  const list = await api.request<ServerChangesResponse>('GET', CHANGES_API_PATHS.list(server));
  if (!list.available) throw new CliError(CHANGES_UNAVAILABLE);
  return list;
}

function printWarning(title: string, warning: ChangeWarning): void {
  console.log(`  ${title}: ${warning.rules.map((rule) => FIREWALL_RULE_LABELS[rule]).join('; ')}`);
  for (const passage of warning.passages) console.log(`    "${revealName(passage)}"`);
}

function printValue(mark: '-' | '+', value: string | undefined): void {
  if (value === undefined) return;
  for (const line of revealHidden(value).split('\n')) console.log(`    ${mark} ${line}`);
}

export async function changesShow(server: string, options: { json?: boolean }): Promise<number> {
  const list = await read(await connectApi(), server);
  if (options.json) {
    printJsonSafe(list);
    return 0;
  }
  if (list.entries.length === 0) {
    console.log(NOTHING);
    return 0;
  }
  for (const entry of list.entries) {
    const often = entry.times > 1 ? `, changed ${entry.times} times` : '';
    console.log(
      `${titleOf(entry)} (${CHANGE_STATE_LABELS[entry.state].toLowerCase()}, found ${when(entry.foundAt)}${often})`,
    );
    if (entry.warning) printWarning('Warning', entry.warning);
    const { headings, sides, fields, note } = comparisonOf(entry);
    if (note) console.log(`  ${note}`);
    if (sides === 2 && fields.length > 0)
      console.log(`  - ${headings[0].toLowerCase()}, + ${headings[1].toLowerCase()}`);
    for (const { field, before, after } of fields) {
      console.log(`  ${DEFINITION_FIELD_LABELS[field]}`);
      printValue('-', before);
      printValue('+', after);
    }
    if (entry.earlierWarning) printWarning('An earlier version had a warning', entry.earlierWarning.warning);
    console.log('');
  }
  console.log(`Mark them as seen with: mcpier changes seen ${server}`);
  return 0;
}

export async function changesSeen(server: string, options: { json?: boolean }): Promise<number> {
  const api = await connectApi();
  // The newest versions: what was listed when this command ran.
  const { revision } = await read(api, server);
  const answer = await api.request<MarkSeenResponse>('POST', CHANGES_API_PATHS.seen(server), { revision });
  if (options.json) {
    printJsonSafe(answer);
    return 0;
  }
  if (answer.marked.length === 0) {
    console.log(`Nothing to mark for ${server}.`);
    return 0;
  }
  console.log(`Marked as seen for ${server}:`);
  for (const { state, ...entry } of answer.marked)
    console.log(`  ${titleOf(entry)} (${CHANGE_STATE_LABELS[state].toLowerCase()})`);
  return 0;
}

// Changes of a server's tools (change 029), skills and instructions (change 028). MCPier keeps, for each, the version the owner last
// marked as seen (or the first one it received) and the latest one, and lists where they differ.
// Nothing is held back: agents get the latest version at once and never hear of this list.
import { z } from 'zod';
import type { ToolUi } from './apps.js';
import type { FirewallRule } from './firewall.js';

/**
 * - `new`: listed since the server's starting point, and never marked as seen;
 * - `gone`: seen, and no longer listed;
 * - `changed`: the latest version differs from the seen one;
 * - `back`: it changed and is what it was again (also: new, then gone again).
 */
export const CHANGE_STATES = ['new', 'gone', 'changed', 'back'] as const;
export type ChangeState = (typeof CHANGE_STATES)[number];

/** What an entry is about. A server's instructions are one entry, named `instructions`. */
export const CHANGE_KINDS = ['tool', 'skill', 'instructions'] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

/** The parts of a tool, skill or instructions that are compared: text and rules a model or a client acts on. */
export interface SeenDefinition {
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  /** The tool's hints (`readOnlyHint` and the like). */
  annotations?: Record<string, unknown>;
  /** The tool's card: its link, and who may call the tool. */
  card?: ToolUi;
  /** Other tools the server listed under the same name: search shows them to the model as well. */
  alsoListed?: SeenDefinition[];
  /** A skill's frontmatter without its name and description. */
  frontmatter?: Record<string, unknown>;
  /** A skill's files, one line each: path, size and digest. */
  files?: string;
  /** The text of a server's instructions. */
  text?: string;
}

/** What the firewall's rules found in one version of a definition. */
export interface ChangeWarning {
  rules: FirewallRule[];
  /** Up to three short passages, with invisible characters written out. */
  passages: string[];
}

export interface ChangeEntry {
  kind: ChangeKind;
  /** The tool's or the skill's name on its server. */
  name: string;
  state: ChangeState;
  /** When the first of these changes was found (ISO 8601). */
  foundAt: string;
  /** When the latest one was. */
  changedAt: string;
  /** Listings in which it changed, its first appearance included. */
  times: number;
  /** The seen version; absent when there is none. */
  before?: SeenDefinition;
  /** The latest version; absent when the tool is not listed now. */
  after?: SeenDefinition;
  /** Only for `back`: the version in between; absent when the tool was gone in between. */
  between?: SeenDefinition;
  /** About `after`. */
  warning?: ChangeWarning;
  /** The last earlier version (since the seen one) that carried a warning. */
  earlierWarning?: { version: SeenDefinition; warning: ChangeWarning };
}

/** How much is listed for one server (`ServerSummary.changes`). */
export interface ChangeCounts {
  /** Tools that changed, or changed and are back again. */
  changed: number;
  /** Tools. */
  added: number;
  /** Tools. */
  removed: number;
  /** The same of its skills; absent when none of them changed. */
  skills?: { changed: number; added: number; removed: number };
  /** Its instructions changed, came or went. */
  instructions?: true;
  /** Entries whose latest or an earlier version carries a warning. */
  warned: number;
  /** The owner asked for no notice about this server (`notifyChanges: false`). */
  silenced?: true;
}

/** `GET /api/servers/:name/changes` */
export interface ServerChangesResponse {
  server: string;
  /** Goes up with every listing that changed something: marking as seen covers up to this one. */
  revision: number;
  /** False when the owner asked for no notice about this server. */
  notify: boolean;
  /** False when MCPier has no database to keep versions in. */
  available: boolean;
  /** Newest change first. */
  entries: ChangeEntry[];
}

/** `POST /api/servers/:name/changes/seen` */
export const MarkSeenRequestSchema = z.object({ revision: z.int().min(0) });
export type MarkSeenRequest = z.infer<typeof MarkSeenRequestSchema>;

export interface MarkSeenResponse {
  marked: { kind: ChangeKind; name: string; state: ChangeState }[];
  /** Entries still listed: they changed again after the revision that was marked. */
  left: number;
}

export const CHANGES_API_PATHS = {
  list: (server: string) => `/api/servers/${encodeURIComponent(server)}/changes`,
  seen: (server: string) => `/api/servers/${encodeURIComponent(server)}/changes/seen`,
} as const;

/** Said wherever changes would be shown, when there is no database to keep them in. */
export const CHANGES_UNAVAILABLE = 'Tool changes are not recorded: mcpier.db could not be used.';

const DEFINITION_FIELDS = [
  'title',
  'description',
  'inputSchema',
  'outputSchema',
  'annotations',
  'card',
  'alsoListed',
  'frontmatter',
  'files',
  'text',
] as const satisfies readonly (keyof SeenDefinition)[];

export interface ChangedField {
  field: keyof SeenDefinition;
  before?: string;
  after?: string;
}

/** The most text shown of one part of a definition. Longer ones are cut around the first difference. */
export const MAX_SHOWN_CHARS = 50_000;
/** Beyond this depth JSON is shown on one line: its indentation alone would fill the page. */
const MAX_INDENT_DEPTH = 100;

/** How deep a JSON text nests. */
function depthOf(json: string): number {
  let depth = 0;
  let deepest = 0;
  let quoted = false;
  for (let i = 0; i < json.length; i++) {
    const char = json[i];
    if (quoted) {
      if (char === '\\') i++;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '{' || char === '[') deepest = Math.max(deepest, ++depth);
    else if (char === '}' || char === ']') depth--;
  }
  return deepest;
}

function shownText(value: unknown): string {
  if (typeof value === 'string') return value;
  const line = JSON.stringify(value);
  return depthOf(line) > MAX_INDENT_DEPTH ? line : JSON.stringify(value, null, 2);
}

/** Both texts from a little before their first difference, no longer than `MAX_SHOWN_CHARS` each. */
function cut(before: string | undefined, after: string | undefined): [string?, string?] {
  const longest = Math.max(before?.length ?? 0, after?.length ?? 0);
  if (longest <= MAX_SHOWN_CHARS) return [before, after];
  let start = 0;
  if (before !== undefined && after !== undefined) {
    while (start < before.length && before[start] === after[start]) start++;
    start = Math.max(0, start - 1000);
  }
  const part = (text: string | undefined) => {
    if (text === undefined) return undefined;
    const rest = text.length - start - MAX_SHOWN_CHARS;
    return (
      (start > 0 ? `[${start} characters before this are the same and not shown]\n` : '') +
      text.slice(start, start + MAX_SHOWN_CHARS) +
      (rest > 0 ? `\n[${rest} more characters are not shown]` : '')
    );
  };
  return [part(before), part(after)];
}

/** The fields in which two versions differ, as text (schemas, hints and the card as indented JSON). */
export function changedFields(before?: SeenDefinition, after?: SeenDefinition): ChangedField[] {
  return DEFINITION_FIELDS.flatMap((field) => {
    const [old, now] = [before, after].map((version) =>
      version?.[field] === undefined ? undefined : shownText(version[field]),
    );
    if (old === now) return [];
    const [from, to] = cut(old, now);
    return [
      {
        field,
        ...(from !== undefined ? { before: from } : {}),
        ...(to !== undefined ? { after: to } : {}),
      },
    ];
  });
}

/** What to show of an entry, in the dashboard and the CLI alike. */
export interface ChangeComparison {
  /** What the two sides are; one of them is empty when `sides` is 1. */
  headings: readonly [string, string];
  /** 1 when there is only one version to show. */
  sides: 1 | 2;
  fields: ChangedField[];
  note?: string;
}

/**
 * The two versions an entry compares: seen and latest; or, for one that changed back, seen and the
 * version in between, because seen and latest are the same.
 */
export function comparisonOf(entry: ChangeEntry): ChangeComparison {
  const { before, after, between } = entry;
  if (entry.state !== 'back') {
    return {
      headings: ['Old', 'New'],
      sides: before && after ? 2 : 1,
      fields: changedFields(before, after),
    };
  }
  const headings = ['Seen', 'In between'] as const;
  const [it, was] =
    entry.kind === 'instructions' ? ['These instructions', 'were'] : [`This ${entry.kind}`, 'was'];
  const is = entry.kind === 'instructions' ? 'are' : 'is';
  if (before && between) return { headings, sides: 2, fields: changedFields(before, between) };
  if (before)
    return {
      headings,
      sides: 1,
      fields: [],
      note: `${it} ${was} gone for a while and ${is} back unchanged.`,
    };
  return {
    headings,
    sides: 1,
    fields: changedFields(undefined, between),
    note: `${it} ${was} added and removed again.`,
  };
}

/** A state in words. */
export const CHANGE_STATE_LABELS: Record<ChangeState, string> = {
  new: 'New',
  gone: 'Gone',
  changed: 'Changed',
  back: 'Changed back',
};

/** A field of a definition in words. */
export const DEFINITION_FIELD_LABELS: Record<keyof SeenDefinition, string> = {
  title: 'Title',
  description: 'Description',
  inputSchema: 'Input schema',
  outputSchema: 'Output schema',
  annotations: 'Hints',
  card: 'Card',
  alsoListed: 'Also listed under this name',
  frontmatter: 'Other fields',
  files: 'Files',
  text: 'Text',
};

/** A kind in words, for a list that mixes them. */
export const CHANGE_KIND_LABELS: Record<ChangeKind, string> = {
  tool: 'Tool',
  skill: 'Skill',
  instructions: 'Instructions',
};

/** How many entries are listed, of every kind. */
export const changeTotal = ({ changed, added, removed, skills, instructions }: ChangeCounts): number =>
  changed +
  added +
  removed +
  (skills ? skills.changed + skills.added + skills.removed : 0) +
  (instructions ? 1 : 0);

/** "changed 3 tools and added 1"; undefined when there is nothing to say. */
function noticePart(
  { changed, added, removed }: { changed: number; added: number; removed: number },
  noun: string,
): string | undefined {
  const parts = (
    [
      ['changed', changed],
      ['added', added],
      ['removed', removed],
    ] as const
  )
    .filter(([, count]) => count > 0)
    .map(([verb, count], index) =>
      index === 0 ? `${verb} ${count} ${noun}${count === 1 ? '' : 's'}` : `${verb} ${count}`,
    );
  if (parts.length < 2) return parts[0];
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/** "github changed 3 tools and added 1; changed 1 skill; changed its instructions, 1 with a warning". */
export function changesNotice(server: string, counts: ChangeCounts): string {
  const what = [
    noticePart(counts, 'tool'),
    counts.skills && noticePart(counts.skills, 'skill'),
    counts.instructions && 'changed its instructions',
  ].filter(Boolean);
  const warned = counts.warned > 0 ? `, ${counts.warned} with a warning` : '';
  return `${server} ${what.join('; ')}${warned}`;
}

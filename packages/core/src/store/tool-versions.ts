// What is kept of a tool, a skill or a server's instructions to tell one version from another (changes 029
// and 028), and how versions compare. All
// of it is text a server wrote, perhaps to do harm: nothing here recurses, takes more than linear time,
// or lets one tool that cannot be read hide a change of another.
import { createHash } from 'node:crypto';
import { toolUiOf, type SeenDefinition } from '@mcpier/shared';
import type { SkillList } from '../skills/entries.js';
import type { Tool } from '../upstream/types.js';

/** Parts nested deeper than this are kept as a fingerprint: writing them can end the process's stack. */
export const MAX_KEPT_DEPTH = 1000;

/** Whether a value nests deeper than what is kept. */
function tooDeep(root: unknown): boolean {
  const left: [unknown, number][] = [[root, 0]];
  while (left.length > 0) {
    const [value, depth] = left.pop()!;
    if (!value || typeof value !== 'object') continue;
    if (depth >= MAX_KEPT_DEPTH) return true;
    for (const item of Object.values(value)) left.push([item, depth + 1]);
  }
  return false;
}

/** The part itself, or what stands for one that is too deep: a change inside it is still a change. */
function kept(part: unknown): unknown {
  if (!tooDeep(part)) return part;
  const hash = createHash('sha256');
  const left: unknown[] = [part];
  while (left.length > 0) {
    const value = left.pop();
    if (value && typeof value === 'object') {
      const keys = Array.isArray(value) ? [...value.keys()] : Object.keys(value).sort();
      hash.update(JSON.stringify([Array.isArray(value), keys]));
      for (const key of keys) left.push((value as Record<string | number, unknown>)[key]);
    } else hash.update(JSON.stringify([value]));
  }
  return { '(not shown)': 'This part is nested too deeply.', fingerprint: hash.digest('hex') };
}

/** The parts of a listed tool that count as its definition. Parts the server left out stay out. */
function partsOf(tool: Tool): SeenDefinition {
  const card = toolUiOf(tool);
  const parts: Record<string, unknown> = {
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    outputSchema: tool.outputSchema,
    annotations: tool.annotations,
    card,
  };
  return Object.fromEntries(
    Object.entries(parts)
      .filter(([, value]) => value !== undefined && value !== null)
      .map(([field, value]) => [field, kept(value)]),
  ) as SeenDefinition;
}

/**
 * Each tool of a listing by name, as the JSON that is kept. A listing may name a tool twice: only the
 * first can be called, but the model finds both when it searches, so the others are part of the version.
 * Items without a name are left out.
 */
export function versionsOf(tools: readonly unknown[]): Map<string, string> {
  const found = new Map<string, SeenDefinition>();
  for (const item of tools) {
    const name = (item as { name?: unknown } | null)?.name;
    if (typeof name !== 'string' || name === '') continue;
    const parts = partsOf(item as Tool);
    const first = found.get(name);
    if (first) (first.alsoListed ??= []).push(parts);
    else found.set(name, parts);
  }
  return new Map([...found].map(([name, definition]) => [name, JSON.stringify(definition)]));
}

/** Each skill by name. Its files are text, so that the two versions show which of them differ. */
export function skillVersionsOf(list: SkillList): Map<string, string> {
  return new Map(
    list.skills.map(({ name, description, entry, files }) => {
      const { name: _name, description: _description, ...frontmatter } = entry.frontmatter;
      const definition: SeenDefinition = {
        description,
        ...(Object.keys(frontmatter).length > 0
          ? { frontmatter: kept(frontmatter) as Record<string, unknown> }
          : {}),
        files: files.map((file) => `${file.path}  ${file.size} bytes  ${file.digest}`).join('\n'),
      };
      return [name, JSON.stringify(definition)];
    }),
  );
}

/** A server's instructions, under the one name they have; nothing when it sends none. */
export const instructionVersionsOf = (text: string | undefined): Map<string, string> =>
  new Map(text === undefined ? [] : [['instructions', JSON.stringify({ text } satisfies SeenDefinition)]]);

/** The text without the blank space around it. Not `trim()`: that also removes U+FEFF, which can hide. */
function withoutOuterSpace(text: string): string {
  const blank = (index: number) => ' \t\r\n'.includes(text[index]!);
  let start = 0;
  let end = text.length;
  while (start < end && blank(start)) start++;
  while (end > start && blank(end - 1)) end--;
  return text.slice(start, end);
}

/**
 * A copy with every object's keys in order, and the titles and descriptions in it (at any depth)
 * without the blank space around them: what does not count as a change. The order of an array does.
 */
export function canonical<T>(root: T): T {
  const holder: { value?: unknown } = {};
  const left: { value: unknown; into: Record<string, unknown> | unknown[]; key: string | number }[] = [
    { value: root, into: holder as Record<string, unknown>, key: 'value' },
  ];
  while (left.length > 0) {
    const { value, into, key } = left.pop()!;
    let copy: unknown = value;
    if (Array.isArray(value)) {
      copy = new Array(value.length);
      for (let i = 0; i < value.length; i++)
        left.push({ value: value[i] as unknown, into: copy as unknown[], key: i });
    } else if (value && typeof value === 'object') {
      copy = {};
      const keys = Object.keys(value).sort();
      // The keys are placed now, in order; their values are filled in later.
      for (const name of keys) define(copy as Record<string, unknown>, name, null);
      for (const name of keys)
        left.push({
          value: (value as Record<string, unknown>)[name],
          into: copy as Record<string, unknown>,
          key: name,
        });
    } else if (typeof value === 'string' && (key === 'title' || key === 'description')) {
      copy = withoutOuterSpace(value);
    }
    define(into as Record<string, unknown>, key as string, copy);
  }
  return holder.value as T;
}

/** Sets an own property whatever its name (`__proto__` in a schema is only a name here). */
function define(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true });
}

/** A kept version, ready to compare or show. */
export const definitionFrom = (json: string): SeenDefinition => canonical(JSON.parse(json) as SeenDefinition);

/** Equal versions have the same key. Null (no version) is equal only to null. */
export const versionKey = (json: string | null): string | null =>
  json === null ? null : JSON.stringify(definitionFrom(json));

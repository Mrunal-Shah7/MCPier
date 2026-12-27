// Format-preserving edits of a client's JSON (or JSON with comments) file (decision record D-110).
// jsonc-parser gives every node's position; MCPier splices the text itself, so every byte outside
// the entry it adds, changes or removes stays as it was: comments, key order, indentation and
// line endings. (jsonc-parser's own `modify` re-indents neighbouring entries and can drop a
// comment beside them, so it is not used.) The byte-order mark is handled by the caller.
import jsonc from 'jsonc-parser';
import type { Node, ParseError } from 'jsonc-parser';

export interface JsonParseOk {
  ok: true;
  /** The root object, or undefined for an empty file. */
  root: Node | undefined;
}
export interface JsonParseFailed {
  ok: false;
  line: number;
  column: number;
}

/** 1-based line and column of an offset. */
export function position(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let start = 0;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === '\n') {
      line++;
      start = i + 1;
    }
  }
  return { line, column: offset - start + 1 };
}

/** Parses without ever producing a message that quotes the file (it may hold tokens). */
export function parseJsonDocument(text: string, comments: boolean): JsonParseOk | JsonParseFailed {
  if (text.trim() === '') return { ok: true, root: undefined };
  const errors: ParseError[] = [];
  const root = jsonc.parseTree(text, errors, {
    allowTrailingComma: comments,
    disallowComments: !comments,
    allowEmptyContent: false,
  });
  if (errors.length > 0) return { ok: false, ...position(text, errors[0]!.offset) };
  if (!root || root.type !== 'object') return { ok: false, line: 1, column: 1 };
  return { ok: true, root };
}

/** The value of a node, as plain JSON. */
export function nodeValue(node: Node): unknown {
  return jsonc.getNodeValue(node);
}

/** The property node `key` of an object node. */
export function member(object: Node | undefined, key: string): Node | undefined {
  if (!object || object.type !== 'object') return undefined;
  return object.children?.find((property) => property.children?.[0]?.value === key);
}

/** The entries of a container (`mcpServers`), by name, each with its value's source text. */
export function containerEntries(
  text: string,
  root: Node | undefined,
  container: string,
): Map<string, { value: unknown; raw: string }> {
  const out = new Map<string, { value: unknown; raw: string }>();
  const object = member(root, container)?.children?.[1];
  if (!object || object.type !== 'object') return out;
  for (const property of object.children ?? []) {
    const [key, value] = property.children ?? [];
    if (typeof key?.value !== 'string' || !value) continue;
    out.set(key.value, {
      value: nodeValue(value),
      raw: text.slice(value.offset, value.offset + value.length),
    });
  }
  return out;
}

/** Whether the container member exists but is not an object (MCPier will not edit it). */
export function containerIsNotObject(root: Node | undefined, container: string): boolean {
  const value = member(root, container)?.children?.[1];
  return value !== undefined && value.type !== 'object';
}

export type JsonEdit =
  { kind: 'set'; name: string; value: unknown; raw?: string } | { kind: 'remove'; name: string };

const lineStart = (text: string, offset: number) => text.lastIndexOf('\n', offset - 1) + 1;
const indentAt = (text: string, offset: number) => {
  const start = lineStart(text, offset);
  return /^[ \t]*/.exec(text.slice(start))![0];
};
/** Whether only whitespace (and block comments) sits before `offset` on its line. */
const startsLine = (text: string, offset: number) =>
  text
    .slice(lineStart(text, offset), offset)
    .replace(/\/\*.*?\*\//g, '')
    .trim() === '';

export function detectEol(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

/** The indentation step the file uses (from its first indented member), else two spaces. */
function indentUnit(text: string, root: Node | undefined): string {
  const first = root?.children?.[0];
  if (first && startsLine(text, first.offset)) {
    const indent = indentAt(text, first.offset);
    const base = indentAt(text, root!.offset);
    if (indent.length > base.length && indent.startsWith(base)) return indent.slice(base.length);
  }
  return '  ';
}

/** JSON text for a value at an indentation, in the file's style. */
function formatValue(value: unknown, base: string, unit: string, eol: string): string {
  return JSON.stringify(value, null, unit)
    .split('\n')
    .map((line, index) => (index === 0 ? line : base + line))
    .join(eol);
}

/** Re-indents a value's source text (copied from a backup) to a new indentation. */
function reindentRaw(raw: string, eol: string): string {
  return raw.replace(/\r?\n/g, eol);
}

/** Skips spaces and tabs (not line breaks). */
function skipBlanks(text: string, i: number): number {
  while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++;
  return i;
}

/** After a member: its comma (if any), then any comment that ends on the same line. */
function afterMember(text: string, end: number): { comma: number | undefined; lineEnd: number } {
  let i = skipBlanks(text, end);
  let comma: number | undefined;
  if (text[i] === ',') {
    comma = i;
    i = skipBlanks(text, i + 1);
  }
  if (text.startsWith('//', i)) {
    while (i < text.length && text[i] !== '\n' && text[i] !== '\r') i++;
  } else if (text.startsWith('/*', i)) {
    const close = text.indexOf('*/', i + 2);
    const newline = text.slice(i, close).search(/\r?\n/);
    if (close !== -1 && newline === -1) i = skipBlanks(text, close + 2);
  }
  return { comma, lineEnd: i };
}

/** Where a line break follows `i` (at the end of the text: the end). */
function nextLineStart(text: string, i: number): number | undefined {
  if (text.startsWith('\r\n', i)) return i + 2;
  if (text[i] === '\n') return i + 1;
  return i >= text.length ? i : undefined;
}

/** Applies one edit to one container member's object. Returns the new text. */
function applyOne(text: string, comments: boolean, container: string, edit: JsonEdit): string {
  const parsed = parseJsonDocument(text, comments);
  if (!parsed.ok) throw new Error('The file does not parse');
  const eol = detectEol(text);
  const root = parsed.root;
  const unit = indentUnit(text, root);
  const keyText = (key: string) => JSON.stringify(key);

  if (!root) {
    if (edit.kind === 'remove') return text;
    const doc = { [container]: { [edit.name]: edit.value } };
    return `${formatValue(doc, '', unit, eol)}${eol}`;
  }

  const holder = member(root, container);
  const object = holder?.children?.[1];
  if (!object || object.type !== 'object') {
    if (edit.kind === 'remove') return text;
    if (object) throw new Error(`"${container}" is not an object`);
    return addMember(text, root, container, { [edit.name]: edit.value }, unit, eol, keyText);
  }

  const property = member(object, edit.name);
  if (edit.kind === 'set') {
    if (property) {
      const value = property.children![1]!;
      const base = indentAt(text, property.offset);
      const replacement =
        edit.raw !== undefined ? reindentRaw(edit.raw, eol) : formatValue(edit.value, base, unit, eol);
      return text.slice(0, value.offset) + replacement + text.slice(value.offset + value.length);
    }
    return addMember(text, object, edit.name, edit.value, unit, eol, keyText, edit.raw);
  }
  if (!property) return text;
  return removeMember(text, object, property);
}

function addMember(
  text: string,
  object: Node,
  key: string,
  value: unknown,
  unit: string,
  eol: string,
  keyText: (key: string) => string,
  raw?: string,
): string {
  const children = object.children ?? [];
  const objectIndent = indentAt(text, object.offset);
  const last = children[children.length - 1];
  if (!last) {
    const open = object.offset;
    const close = object.offset + object.length - 1;
    const inner = text.slice(open + 1, close);
    const indent = objectIndent + unit;
    const entry = `${keyText(key)}: ${raw !== undefined ? reindentRaw(raw, eol) : formatValue(value, indent, unit, eol)}`;
    if (inner.trim() === '') {
      return `${text.slice(0, open + 1)}${eol}${indent}${entry}${eol}${objectIndent}${text.slice(close)}`;
    }
    return `${text.slice(0, open + 1)}${eol}${indent}${entry}${text.slice(open + 1)}`;
  }
  const end = last.offset + last.length;
  if (!startsLine(text, last.offset)) {
    const entry = `${keyText(key)}: ${raw !== undefined ? raw.replace(/\s*\r?\n\s*/g, ' ') : JSON.stringify(value)}`;
    const { comma } = afterMember(text, end);
    return comma !== undefined
      ? `${text.slice(0, comma + 1)} ${entry},${text.slice(comma + 1)}`
      : `${text.slice(0, end)}, ${entry}${text.slice(end)}`;
  }
  const indent = indentAt(text, last.offset);
  const entry = `${keyText(key)}: ${raw !== undefined ? reindentRaw(raw, eol) : formatValue(value, indent, unit, eol)}`;
  const { comma, lineEnd } = afterMember(text, end);
  if (comma !== undefined) {
    // The last member already has a comma (JSON with comments): the new one keeps the style.
    return `${text.slice(0, lineEnd)}${eol}${indent}${entry},${text.slice(lineEnd)}`;
  }
  return `${text.slice(0, end)},${text.slice(end, lineEnd)}${eol}${indent}${entry}${text.slice(lineEnd)}`;
}

function removeMember(text: string, object: Node, property: Node): string {
  const children = object.children!;
  const index = children.indexOf(property);
  const previous = children[index - 1];
  const next = children[index + 1];
  const end = property.offset + property.length;
  const { comma, lineEnd } = afterMember(text, end);
  const lineBreak = nextLineStart(text, lineEnd);
  const ownLine = startsLine(text, property.offset) && lineBreak !== undefined;

  // The only member: an object left holding only whitespace becomes `{}` again (what adding to
  // an empty object started from), so an Undo puts the usual empty container back exactly.
  if (!previous && !next) {
    const open = object.offset;
    const close = object.offset + object.length - 1;
    const rest =
      text.slice(open + 1, property.offset) + text.slice(comma !== undefined ? comma + 1 : end, close);
    if (rest.trim() === '') return `${text.slice(0, open + 1)}${text.slice(close)}`;
  }

  let out: string;
  if (ownLine) {
    out = text.slice(0, lineStart(text, property.offset)) + text.slice(lineBreak);
  } else if (next) {
    out = text.slice(0, property.offset) + text.slice(next.offset);
  } else if (previous) {
    out = text.slice(0, previous.offset + previous.length) + text.slice(comma !== undefined ? comma : end);
    return out;
  } else {
    out = text.slice(0, property.offset) + text.slice(comma !== undefined ? comma + 1 : end);
  }
  // The member was last and had no comma: the comma after the one before it would now trail.
  if (!next && comma === undefined && previous) {
    const after = afterMember(out, previous.offset + previous.length);
    if (after.comma !== undefined) out = out.slice(0, after.comma) + out.slice(after.comma + 1);
  }
  return out;
}

/** Takes an empty container (`"mcpServers": {}`) out again; one that holds anything stays. */
export function dropEmptyContainer(text: string, comments: boolean, container: string): string {
  const parsed = parseJsonDocument(text, comments);
  if (!parsed.ok || !parsed.root) return text;
  const property = member(parsed.root, container);
  const value = property?.children?.[1];
  if (!property || value?.type !== 'object' || (value.children?.length ?? 0) > 0) return text;
  // A comment inside it is the user's.
  if (text.slice(value.offset + 1, value.offset + value.length - 1).trim() !== '') return text;
  // So is one beside it, which would go with the line.
  const end = property.offset + property.length;
  const beside =
    text.slice(lineStart(text, property.offset), property.offset) +
    text.slice(end, afterMember(text, end).lineEnd);
  if (/\/[/*]/.test(beside)) return text;
  return removeMember(text, parsed.root, property);
}

/** Applies edits to a JSON document's container, in order. */
export function editJson(text: string, comments: boolean, container: string, edits: JsonEdit[]): string {
  let out = text;
  for (const edit of edits) out = applyOne(out, comments, container, edit);
  return out;
}

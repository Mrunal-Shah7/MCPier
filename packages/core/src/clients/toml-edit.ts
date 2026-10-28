// Codex's config.toml (decision record D-110). smol-toml parses it (reading, importing, the
// read-back and the error position); it is never used to write, because it regenerates the whole
// document. Writes are MCPier's own targeted edits of `[mcp_servers.<name>]` tables and their
// `[mcp_servers.<name>.*]` subtables: every other byte stays as it was. An entry written another
// way (an inline table, dotted keys) is read but not edited.
import { tomlString } from '@mcpier/shared';
import { parse, TomlError } from 'smol-toml';

export interface TomlParseOk {
  ok: true;
  data: Record<string, unknown>;
}
export interface TomlParseFailed {
  ok: false;
  line: number;
  column: number;
}

/** Parses without ever keeping smol-toml's message (it quotes the file's line). */
export function parseTomlDocument(text: string): TomlParseOk | TomlParseFailed {
  try {
    return { ok: true, data: parse(text) as Record<string, unknown> };
  } catch (error) {
    if (error instanceof TomlError) return { ok: false, line: error.line, column: error.column };
    return { ok: false, line: 1, column: 1 };
  }
}

interface Header {
  /** Offset of the header line. */
  start: number;
  path: string[];
}

/** Parses a dotted key (`mcp_servers."my server"`); undefined when it is not one. */
function dottedKey(text: string): string[] | undefined {
  const parts: string[] = [];
  let i = 0;
  const blanks = () => {
    while (text[i] === ' ' || text[i] === '\t') i++;
  };
  for (;;) {
    blanks();
    if (text[i] === '"') {
      let value = '';
      i++;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\') {
          const next = text[i + 1];
          value += next === 'n' ? '\n' : next === 't' ? '\t' : (next ?? '');
          i += 2;
        } else value += text[i++];
      }
      if (text[i] !== '"') return undefined;
      i++;
      parts.push(value);
    } else if (text[i] === "'") {
      const close = text.indexOf("'", i + 1);
      if (close === -1) return undefined;
      parts.push(text.slice(i + 1, close));
      i = close + 1;
    } else {
      const bare = /^[A-Za-z0-9_-]+/.exec(text.slice(i));
      if (!bare) return undefined;
      parts.push(bare[0]);
      i += bare[0].length;
    }
    blanks();
    if (i >= text.length) return parts;
    if (text[i] !== '.') return undefined;
    i++;
  }
}

/** Every table header, skipping lines inside multi-line strings. */
function headers(text: string): Header[] {
  const out: Header[] = [];
  let offset = 0;
  let inString: '"""' | "'''" | undefined;
  for (const line of text.split('\n')) {
    const start = offset;
    offset += line.length + 1;
    if (inString) {
      if (line.split(inString).length % 2 === 0) inString = undefined;
      continue;
    }
    const trimmed = line.replace(/\r$/, '').trim();
    const header = /^\[\[?([^\]]*)\]\]?\s*(#.*)?$/.exec(trimmed);
    if (header) {
      const path = dottedKey(header[1]!.trim());
      if (path) out.push({ start, path });
      continue;
    }
    for (const quote of ['"""', "'''"] as const) {
      if (line.split(quote).length % 2 === 0) {
        inString = quote;
        break;
      }
    }
  }
  return out;
}

/** The spans of one server's tables (`[mcp_servers.<name>]` and its subtables), in order. */
function spans(text: string, name: string): { start: number; end: number; main: boolean }[] {
  const list = headers(text);
  const out: { start: number; end: number; main: boolean }[] = [];
  list.forEach((header, index) => {
    if (header.path[0] !== 'mcp_servers' || header.path[1] !== name || header.path.length < 2) return;
    out.push({
      start: header.start,
      end: list[index + 1]?.start ?? text.length,
      main: header.path.length === 2,
    });
  });
  return out;
}

/** Whether MCPier can edit an entry in place: it is written as its own `[mcp_servers.<name>]` table. */
export function tomlEntryEditable(text: string, name: string): boolean {
  return spans(text, name).some((span) => span.main);
}

/** The source text of an entry's tables (for putting it back from a backup). */
export function tomlEntryRaw(text: string, name: string): string | undefined {
  const found = spans(text, name);
  if (!found.some((span) => span.main)) return undefined;
  return found.map((span) => text.slice(span.start, span.end)).join('');
}

const BARE_KEY = /^[A-Za-z0-9_-]+$/;

export function tomlKey(key: string): string {
  return BARE_KEY.test(key) ? key : JSON.stringify(key);
}

/** A TOML string, exactly as the snippet generator writes one. */
export const tomlStringValue = tomlString;

function isTable(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

function tomlValue(value: unknown): string {
  if (typeof value === 'string') return tomlStringValue(value);
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint')
    return String(value);
  if (Array.isArray(value)) return `[${value.map(tomlValue).join(', ')}]`;
  if (isTable(value)) {
    return `{ ${Object.entries(value)
      .map(([key, item]) => `${tomlKey(key)} = ${tomlValue(item)}`)
      .join(', ')} }`;
  }
  return tomlStringValue(String(value));
}

/** `[mcp_servers.<name>]` with its keys, and a subtable for each table value (env). */
export function tomlBlock(name: string, value: Record<string, unknown>, eol: string): string {
  const head = `mcp_servers.${tomlKey(name)}`;
  const lines = [`[${head}]`];
  const tables: [string, Record<string, unknown>][] = [];
  for (const [key, item] of Object.entries(value)) {
    if (isTable(item)) tables.push([key, item]);
    else lines.push(`${tomlKey(key)} = ${tomlValue(item)}`);
  }
  for (const [key, table] of tables) {
    lines.push('', `[${head}.${tomlKey(key)}]`);
    for (const [inner, item] of Object.entries(table)) lines.push(`${tomlKey(inner)} = ${tomlValue(item)}`);
  }
  return lines.join(eol) + eol;
}

export type TomlEdit =
  | { kind: 'set'; name: string; value: Record<string, unknown>; raw?: string }
  | { kind: 'remove'; name: string };

/** The blank lines at the end of a span (the separation before the next table). */
function trailingBlank(span: string): string {
  const tail = /(?:\r?\n[ \t]*)+$/.exec(span)?.[0] ?? '';
  // The first line break ends the table's last line (the block brings its own).
  return tail.replace(/^\r?\n/, '').replace(/[ \t]+$/, '');
}

function withEol(block: string, eol: string): string {
  const trimmed = block.replace(/(?:\r?\n[ \t]*)+$/, '');
  return trimmed + eol;
}

function applyOne(text: string, edit: TomlEdit, eol: string): string {
  const found = spans(text, edit.name);
  if (edit.kind === 'remove') {
    let out = text;
    for (const span of [...found].reverse()) out = out.slice(0, span.start) + out.slice(span.end);
    return out;
  }
  const block = edit.raw !== undefined ? withEol(edit.raw, eol) : tomlBlock(edit.name, edit.value, eol);
  if (found.length === 0) {
    let out = text;
    if (out.length > 0 && !out.endsWith('\n')) out += eol;
    if (out.trim().length > 0) out += eol;
    return out + block;
  }
  const first = found[0]!;
  const last = found[found.length - 1]!;
  const separation = trailingBlank(text.slice(last.start, last.end));
  let out = text;
  for (const span of [...found].reverse()) out = out.slice(0, span.start) + out.slice(span.end);
  return out.slice(0, first.start) + block + separation + out.slice(first.start);
}

/** Applies edits to a TOML document's `mcp_servers` tables, in order. */
export function editToml(text: string, edits: TomlEdit[], eol: string): string {
  let out = text;
  for (const edit of edits) out = applyOne(out, edit, eol);
  return out;
}

/** The `mcp_servers` entries of a parsed document. */
export function tomlEntries(data: Record<string, unknown>): Map<string, unknown> {
  const servers = data.mcp_servers;
  const out = new Map<string, unknown>();
  if (!isTable(servers)) return out;
  for (const [name, value] of Object.entries(servers)) out.set(name, value);
  return out;
}

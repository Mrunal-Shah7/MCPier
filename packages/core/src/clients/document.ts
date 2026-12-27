// One client config file, read whole: its bytes and hash (the changed-since-preview check), its
// byte-order mark and line endings (kept on write), and its server entries. Nothing read here is
// ever logged or returned except entry names and, for MCPier's own entries, their values.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import {
  containerEntries,
  containerIsNotObject,
  detectEol,
  dropEmptyContainer,
  editJson,
  member,
  parseJsonDocument,
  position,
} from './json-edit.js';
import { assertClientPathAllowed, type ClientTarget } from './targets.js';
import { editToml, parseTomlDocument, tomlEntries, tomlEntryEditable, tomlEntryRaw } from './toml-edit.js';
import { getPlatform } from '../platform/index.js';

export interface DocumentEntry {
  value: unknown;
  /** The value's source text (JSON) or the entry's tables (TOML), for putting it back from a backup. */
  raw?: string;
  /** MCPier can edit it in place (always for JSON; TOML entries written as their own table). */
  editable: boolean;
}

export type ParsedEntries =
  | {
      ok: true;
      entries: Map<string, DocumentEntry>;
      /** The file parses, but keeps its servers in a way MCPier does not know (why); it is never written. */
      unsupported?: string;
    }
  | { ok: false; line: number; column: number };

export const OPENCODE_2 = "OpenCode 2's layout is not supported yet.";

/** OpenCode 2 keeps its servers under `mcp.servers`; in version 1 that would be a server named "servers". */
function isOpenCode2(entries: Map<string, DocumentEntry>): boolean {
  const servers = entries.get('servers')?.value;
  if (typeof servers !== 'object' || servers === null || Array.isArray(servers)) return false;
  const type = (servers as Record<string, unknown>).type;
  return type !== 'local' && type !== 'remote';
}

export interface ClientDocument {
  target: ClientTarget;
  exists: boolean;
  /** The folder exists (Apply may then create the file). */
  folderExists: boolean;
  bytes: Buffer | undefined;
  /** SHA-256 of the bytes, or `absent`. */
  hash: string;
  bom: boolean;
  /** The text without its byte-order mark. */
  text: string;
  eol: string;
  parsed: ParsedEntries;
}

export type EntryEdit =
  | { kind: 'set'; name: string; value: Record<string, unknown>; raw?: string }
  | { kind: 'remove'; name: string };

export function hashBytes(bytes: Buffer | undefined): string {
  return bytes ? createHash('sha256').update(bytes).digest('hex') : 'absent';
}

const BOM = '﻿';

/** The server entries of a client file's text (without its byte-order mark). */
export function parseEntries(target: ClientTarget, text: string): ParsedEntries {
  if (target.format === 'toml') {
    const parsed = parseTomlDocument(text);
    if (!parsed.ok) return parsed;
    const entries = new Map<string, DocumentEntry>();
    for (const [name, value] of tomlEntries(parsed.data)) {
      const raw = tomlEntryRaw(text, name);
      entries.set(name, {
        value,
        ...(raw !== undefined ? { raw } : {}),
        editable: tomlEntryEditable(text, name),
      });
    }
    return { ok: true, entries };
  }
  const parsed = parseJsonDocument(text, target.format === 'jsonc');
  if (!parsed.ok) return parsed;
  if (containerIsNotObject(parsed.root, target.container)) {
    const node = member(parsed.root, target.container)!;
    return { ok: false, ...position(text, node.offset) };
  }
  const entries = new Map<string, DocumentEntry>();
  for (const [name, entry] of containerEntries(text, parsed.root, target.container)) {
    entries.set(name, { value: entry.value, raw: entry.raw, editable: true });
  }
  if (target.client === 'opencode' && isOpenCode2(entries))
    return { ok: true, entries: new Map(), unsupported: OPENCODE_2 };
  return { ok: true, entries };
}

export function documentFromBytes(
  target: ClientTarget,
  bytes: Buffer | undefined,
  folderExists: boolean,
): ClientDocument {
  const decoded = bytes ? bytes.toString('utf8') : '';
  const bom = decoded.startsWith(BOM);
  const text = bom ? decoded.slice(1) : decoded;
  return {
    target,
    exists: bytes !== undefined,
    folderExists,
    bytes,
    hash: hashBytes(bytes),
    bom,
    text,
    eol: bytes ? detectEol(text) : getPlatform().system === 'windows' ? '\r\n' : '\n',
    parsed: parseEntries(target, text),
  };
}

/** Reads a client's file (refused for a real location under the test guard). */
export function readClientDocument(
  target: ClientTarget,
  env: NodeJS.ProcessEnv = process.env,
): ClientDocument {
  assertClientPathAllowed(target.file, env);
  const exists = existsSync(target.file);
  const bytes = exists ? readFileSync(target.file) : undefined;
  return documentFromBytes(target, bytes, exists || existsSync(target.folder));
}

/** Whether a JSON file has the member that holds servers (always true for TOML, which has only tables). */
export function hasContainer(document: ClientDocument): boolean {
  if (document.target.format === 'toml') return true;
  const parsed = parseJsonDocument(document.text, document.target.format === 'jsonc');
  return parsed.ok && member(parsed.root, document.target.container) !== undefined;
}

/**
 * The file's new text after the edits, with its byte-order mark and line endings kept.
 * `dropContainer`: the member that holds servers goes too when the edits leave it empty.
 */
export function renderEdits(document: ClientDocument, edits: EntryEdit[], dropContainer = false): string {
  const { format, container } = document.target;
  let text: string;
  if (format === 'toml') text = editToml(document.text, edits, document.eol);
  else {
    text = editJson(document.text, format === 'jsonc', container, edits);
    if (dropContainer) text = dropEmptyContainer(text, format === 'jsonc', container);
  }
  return (document.bom ? BOM : '') + text;
}

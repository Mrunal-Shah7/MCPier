// TypeScript signatures for search results (Sprint 9, decision record D-102): the call expression a
// script would write, with the input and output types as TypeScript and doc comments from the
// tool's and its parameters' descriptions. MCPier's own small converter from JSON Schema: objects,
// required and optional properties, arrays and tuples, enums, constants, unions, nullable and the
// primitive types; anything else, and anything deeper than 4 levels, is `unknown`. Remote `$ref`s
// are never followed (local ones are not either: `unknown`).
import { SCHEMA_OUTLINE_THRESHOLD_BYTES } from './schema.js';

/** How deep the converter goes before writing `unknown`. */
export const SIGNATURE_MAX_DEPTH = 4;

type Schema = Record<string, unknown>;

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** `tools.github__create_issue` or `tools["my-server__list"]`. */
export function toolAccessor(fullName: string): string {
  return IDENTIFIER.test(fullName) ? `tools.${fullName}` : `tools[${JSON.stringify(fullName)}]`;
}

const propertyKey = (name: string) => (IDENTIFIER.test(name) ? name : JSON.stringify(name));

/** A one-line doc comment, with anything that would end it early made harmless. */
function doc(text: unknown, indent: string): string | undefined {
  if (typeof text !== 'string' || !text.trim()) return undefined;
  const line = text.replace(/\s+/g, ' ').trim().replaceAll('*/', '*\\/');
  return `${indent}/** ${line.length > 300 ? `${line.slice(0, 299)}…` : line} */`;
}

const literal = (value: unknown): string =>
  value === null || ['string', 'number', 'boolean'].includes(typeof value)
    ? JSON.stringify(value)
    : 'unknown';

const union = (parts: string[]): string => {
  const unique = [...new Set(parts)];
  if (unique.includes('unknown')) return 'unknown';
  return unique.length === 0 ? 'never' : unique.join(' | ');
};

/** Array element types that are unions need parentheses: `(string | number)[]`. */
const element = (type: string) => (/[|&]/.test(type) && !/^\{/.test(type) ? `(${type})[]` : `${type}[]`);

function convert(schema: unknown, depth: number, indent: string): string {
  if (schema === true || schema === undefined) return 'unknown';
  if (schema === false) return 'never';
  if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) return 'unknown';
  if (depth > SIGNATURE_MAX_DEPTH) return 'unknown';
  const s = schema as Schema;
  if ('$ref' in s) return 'unknown';

  let type: string;
  if ('const' in s) type = literal(s.const);
  else if (Array.isArray(s.enum)) type = union(s.enum.map(literal));
  else if (Array.isArray(s.anyOf) || Array.isArray(s.oneOf)) {
    type = union(((s.anyOf ?? s.oneOf) as unknown[]).map((part) => convert(part, depth + 1, indent)));
  } else if (Array.isArray(s.type)) {
    type = union(s.type.map((name) => convert({ ...s, type: name }, depth, indent)));
  } else {
    switch (s.type) {
      case 'string':
        type = 'string';
        break;
      case 'number':
      case 'integer':
        type = 'number';
        break;
      case 'boolean':
        type = 'boolean';
        break;
      case 'null':
        type = 'null';
        break;
      case 'array':
        type = Array.isArray(s.prefixItems)
          ? `[${(s.prefixItems as unknown[]).map((item) => convert(item, depth + 1, indent)).join(', ')}]`
          : element(s.items === undefined ? 'unknown' : convert(s.items, depth + 1, indent));
        break;
      case 'object':
        type = object(s, depth, indent);
        break;
      default:
        type = s.properties && typeof s.properties === 'object' ? object(s, depth, indent) : 'unknown';
    }
  }
  if (s.nullable === true && type !== 'unknown' && !type.split(' | ').includes('null'))
    type = `${type} | null`;
  return type;
}

function object(s: Schema, depth: number, indent: string): string {
  const properties =
    s.properties && typeof s.properties === 'object' && !Array.isArray(s.properties)
      ? Object.entries(s.properties as Record<string, unknown>)
      : [];
  const required = new Set(
    Array.isArray(s.required) ? s.required.filter((key) => typeof key === 'string') : [],
  );
  const extra = s.additionalProperties;
  const index =
    extra && typeof extra === 'object'
      ? convert(extra, depth + 1, `${indent}  `)
      : extra === true
        ? 'unknown'
        : undefined;
  if (properties.length === 0)
    return index ? `Record<string, ${index}>` : extra === false ? '{}' : 'Record<string, unknown>';
  const inner = `${indent}  `;
  const described = properties.some(([, value]) => typeof (value as Schema)?.description === 'string');
  const members = properties.map(([name, value]) => {
    const member = `${propertyKey(name)}${required.has(name) ? '' : '?'}: ${convert(value, depth + 1, inner)}`;
    return { member, comment: doc((value as Schema)?.description, inner) };
  });
  if (index) members.push({ member: `[key: string]: ${index}`, comment: undefined });
  if (!described) return `{ ${members.map(({ member }) => member).join('; ')} }`;
  const lines = members.flatMap(({ member, comment }) => [
    ...(comment ? [comment] : []),
    `${inner}${member};`,
  ]);
  return `{\n${lines.join('\n')}\n${indent}}`;
}

/** The TypeScript type of a JSON Schema (`unknown` for anything the converter does not cover). */
export function schemaToTypeScript(schema: unknown): string {
  return convert(schema, 1, '');
}

/** A short outline type: top-level property names and their types, nested objects as `object`. */
function outline(schema: unknown): string {
  const s = (schema ?? {}) as Schema;
  const required = new Set(Array.isArray(s.required) ? s.required : []);
  const properties =
    s.properties && typeof s.properties === 'object'
      ? Object.entries(s.properties as Record<string, Schema>)
      : [];
  const simple = (value: Schema) => {
    const type = Array.isArray(value?.type) ? value.type.join(' | ') : value?.type;
    return type === 'integer'
      ? 'number'
      : typeof type === 'string' && type !== 'array'
        ? type
        : type === 'array'
          ? 'unknown[]'
          : 'unknown';
  };
  return `{ ${properties.map(([name, value]) => `${propertyKey(name)}${required.has(name) ? '' : '?'}: ${simple(value)}`).join('; ')} }`;
}

export interface SignatureTool {
  fullName: string;
  description?: string;
  inputSchema?: unknown;
  outputSchema?: unknown;
}

/**
 * The signature a script would call: a doc comment from the tool's description, then
 * `tools.<name>(input: <type>): Promise<<output type>>`. The output type comes from the tool's
 * `outputSchema` when it has one, else `unknown`. Over 16 KB it becomes an outline, as schemas do.
 */
export function toolSignature(tool: SignatureTool): string {
  const comment = doc(tool.description, '');
  const output = tool.outputSchema ? schemaToTypeScript(tool.outputSchema) : 'unknown';
  const head = `${toolAccessor(tool.fullName)}(input: `;
  const full = `${comment ? `${comment}\n` : ''}${head}${schemaToTypeScript(tool.inputSchema)}): Promise<${output}>`;
  if (Buffer.byteLength(full, 'utf8') <= SCHEMA_OUTLINE_THRESHOLD_BYTES) return full;
  return (
    `${comment ? `${comment}\n` : ''}/** Outline: the full input schema is in call_tool's validation error. */\n` +
    `${head}${outline(tool.inputSchema)}): Promise<${tool.outputSchema ? 'unknown' : output}>`
  );
}

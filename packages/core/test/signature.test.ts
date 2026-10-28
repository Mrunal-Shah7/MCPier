// Sprint 9, Phase 3: the JSON Schema to TypeScript converter behind search results' signatures.
import { describe, expect, it } from 'vitest';
import { schemaToTypeScript, SIGNATURE_MAX_DEPTH, toolAccessor, toolSignature } from '../src/index.js';

describe('schemaToTypeScript', () => {
  it.each([
    [{ type: 'string' }, 'string'],
    [{ type: 'integer' }, 'number'],
    [{ type: 'number' }, 'number'],
    [{ type: 'boolean' }, 'boolean'],
    [{ type: 'null' }, 'null'],
    [{ type: 'string', enum: ['a', 'b'] }, '"a" | "b"'],
    [{ enum: [1, null, true] }, '1 | null | true'],
    [{ const: 'fixed' }, '"fixed"'],
    [{ type: ['string', 'null'] }, 'string | null'],
    [{ type: 'string', nullable: true }, 'string | null'],
    [{ anyOf: [{ type: 'string' }, { type: 'number' }] }, 'string | number'],
    [{ oneOf: [{ const: 'x' }, { type: 'boolean' }] }, '"x" | boolean'],
    [{ type: 'array', items: { type: 'string' } }, 'string[]'],
    [{ type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'number' }] } }, '(string | number)[]'],
    [{ type: 'array' }, 'unknown[]'],
    [{ type: 'array', prefixItems: [{ type: 'string' }, { type: 'number' }] }, '[string, number]'],
    [
      { type: 'object', properties: { a: { type: 'string' }, b: { type: 'number' } }, required: ['a'] },
      '{ a: string; b?: number }',
    ],
    [{ type: 'object', additionalProperties: { type: 'number' } }, 'Record<string, number>'],
    [{ type: 'object' }, 'Record<string, unknown>'],
    [{ type: 'object', properties: { 'my-key': { type: 'string' } } }, '{ "my-key"?: string }'],
    [{ $ref: '#/$defs/thing' }, 'unknown'],
    [{ allOf: [{ type: 'string' }] }, 'unknown'],
    [{ not: {} }, 'unknown'],
    [true, 'unknown'],
    [undefined, 'unknown'],
  ])('%j → %s', (schema, type) => {
    expect(schemaToTypeScript(schema)).toBe(type);
  });

  it('doc comments come from property descriptions (and cannot end early)', () => {
    expect(
      schemaToTypeScript({
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Issue title */ oops' },
          body: { type: 'string' },
        },
        required: ['title'],
      }),
    ).toBe('{\n  /** Issue title *\\/ oops */\n  title: string;\n  body?: string;\n}');
  });

  it(`stops at a depth of ${SIGNATURE_MAX_DEPTH}`, () => {
    const nested = (depth: number): object =>
      depth === 0
        ? { type: 'string' }
        : { type: 'object', properties: { next: nested(depth - 1) }, required: ['next'] };
    expect(schemaToTypeScript(nested(3))).toBe('{ next: { next: { next: string } } }');
    expect(schemaToTypeScript(nested(4))).toBe('{ next: { next: { next: { next: unknown } } } }');
  });
});

describe('toolSignature', () => {
  it('the example from the sprint: a dot name, an input type, unknown output', () => {
    expect(
      toolSignature({
        fullName: 'github__create_issue',
        inputSchema: {
          type: 'object',
          properties: { title: { type: 'string' }, body: { type: 'string' } },
          required: ['title'],
        },
      }),
    ).toBe('tools.github__create_issue(input: { title: string; body?: string }): Promise<unknown>');
  });

  it('a bracket name, the tool description as a doc comment, and an output schema', () => {
    expect(toolAccessor('my-server__list')).toBe('tools["my-server__list"]');
    expect(
      toolSignature({
        fullName: 'my-server__list',
        description: 'Lists things.',
        inputSchema: { type: 'object', properties: {} },
        outputSchema: {
          type: 'object',
          properties: { items: { type: 'array', items: { type: 'string' } } },
          required: ['items'],
        },
      }),
    ).toBe(
      '/** Lists things. */\ntools["my-server__list"](input: Record<string, unknown>): Promise<{ items: string[] }>',
    );
  });

  it('over 16 KB, the signature becomes an outline', () => {
    const properties = Object.fromEntries(
      Array.from({ length: 400 }, (_, index) => [
        `field_${index}`,
        {
          type: 'object',
          description: 'x'.repeat(60),
          properties: { inner: { type: 'string', description: 'y'.repeat(60) } },
        },
      ]),
    );
    const signature = toolSignature({
      fullName: 'big__tool',
      inputSchema: { type: 'object', properties, required: ['field_0'] },
    });
    expect(Buffer.byteLength(signature, 'utf8')).toBeLessThan(16 * 1024);
    expect(signature).toContain("/** Outline: the full input schema is in call_tool's validation error. */");
    expect(signature).toContain('tools.big__tool(input: { field_0: object; field_1?: object;');
  });
});

// Change 029: the notice, the fields that differ, and writing out invisible characters.
import { describe, expect, it } from 'vitest';
import {
  changedFields,
  changesNotice,
  changeTotal,
  comparisonOf,
  MAX_SHOWN_CHARS,
  revealHidden,
  revealName,
  stripInvisible,
  type ChangeEntry,
} from '../src/index.js';

const counts = (changed: number, added: number, removed: number, warned = 0) => ({
  changed,
  added,
  removed,
  warned,
});

describe('changesNotice', () => {
  it.each([
    [counts(3, 1, 0, 1), 'github changed 3 tools and added 1, 1 with a warning'],
    [counts(1, 0, 0), 'github changed 1 tool'],
    [counts(0, 1, 0), 'github added 1 tool'],
    [counts(0, 0, 2), 'github removed 2 tools'],
    [counts(0, 2, 1), 'github added 2 tools and removed 1'],
    [counts(1, 0, 1), 'github changed 1 tool and removed 1'],
    [counts(1, 2, 1, 2), 'github changed 1 tool, added 2 and removed 1, 2 with a warning'],
    [
      { ...counts(2, 1, 0, 1), skills: { changed: 1, added: 0, removed: 0 }, instructions: true as const },
      'github changed 2 tools and added 1; changed 1 skill; changed its instructions, 1 with a warning',
    ],
    [
      { ...counts(0, 0, 0), skills: { changed: 0, added: 2, removed: 1 } },
      'github added 2 skills and removed 1',
    ],
  ])('%j', (given, text) => expect(changesNotice('github', given)).toBe(text));

  it('changeTotal counts every kind once, and no warning', () => {
    expect(changeTotal(counts(1, 2, 3, 6))).toBe(6);
    expect(
      changeTotal({
        ...counts(0, 0, 0, 1),
        skills: { changed: 1, added: 1, removed: 1 },
        instructions: true,
      }),
    ).toBe(4);
  });
});

describe('changedFields', () => {
  it('gives only what differs, objects as indented JSON', () => {
    expect(
      changedFields(
        { title: 'Same', description: 'Old', inputSchema: { type: 'object' } },
        { title: 'Same', description: 'New', annotations: { readOnlyHint: true } },
      ),
    ).toEqual([
      { field: 'description', before: 'Old', after: 'New' },
      { field: 'inputSchema', before: '{\n  "type": "object"\n}' },
      { field: 'annotations', after: '{\n  "readOnlyHint": true\n}' },
    ]);
    expect(changedFields(undefined, { title: 'A' })).toEqual([{ field: 'title', after: 'A' }]);
    expect(changedFields({ title: 'A' }, { title: 'A' })).toEqual([]);
  });
});

describe('what is shown of a very large part', () => {
  it('starts a little before the first difference, and says what is left out', () => {
    const same = 'x'.repeat(80_000);
    const [field] = changedFields({ description: `${same}old` }, { description: `${same}new${same}` });
    expect(field!.before).toBe(
      `[79000 characters before this are the same and not shown]\n${'x'.repeat(1000)}old`,
    );
    expect(field!.after).toContain(`${'x'.repeat(1000)}new`);
    expect(field!.after!.length).toBeLessThan(MAX_SHOWN_CHARS + 200);
    expect(field!.after).toMatch(/\n\[\d+ more characters are not shown\]$/);
    expect(changedFields(undefined, { title: `${same}` })[0]!.after).toContain(
      'more characters are not shown',
    );
  });

  it('shows deeply nested JSON on one line', () => {
    let inputSchema: Record<string, unknown> = { description: 'a "quoted {[" text' };
    for (let i = 0; i < 1000; i++) inputSchema = { x: inputSchema };
    const shown = changedFields(undefined, { inputSchema })[0]!.after!;
    expect(shown).toBe(JSON.stringify(inputSchema));
    expect(changedFields(undefined, { inputSchema: { x: { y: 1 } } })[0]!.after).toContain('\n    "y": 1');
  });
});

describe('comparisonOf', () => {
  const entry = (extra: Partial<ChangeEntry>): ChangeEntry => ({
    kind: 'tool',
    name: 'a',
    state: 'back',
    foundAt: '',
    changedAt: '',
    times: 1,
    ...extra,
  });
  const [one, two] = [{ title: 'One' }, { title: 'Two' }];
  it('compares old with new, or shows the only one there is', () => {
    expect(comparisonOf(entry({ state: 'changed', before: one, after: two }))).toEqual({
      headings: ['Old', 'New'],
      sides: 2,
      fields: [{ field: 'title', before: 'One', after: 'Two' }],
    });
    expect(comparisonOf(entry({ state: 'new', after: two })).fields).toEqual([
      { field: 'title', after: 'Two' },
    ]);
    expect(comparisonOf(entry({ state: 'gone', before: one }))).toMatchObject({ sides: 1 });
  });
  it('for one that changed back, shows what it was in between', () => {
    expect(comparisonOf(entry({ before: one, after: one, between: two }))).toEqual({
      headings: ['Seen', 'In between'],
      sides: 2,
      fields: [{ field: 'title', before: 'One', after: 'Two' }],
    });
    expect(comparisonOf(entry({ before: one, after: one }))).toMatchObject({
      fields: [],
      note: 'This tool was gone for a while and is back unchanged.',
    });
    expect(comparisonOf(entry({ between: two }))).toMatchObject({
      sides: 1,
      fields: [{ field: 'title', after: 'Two' }],
      note: 'This tool was added and removed again.',
    });
  });
});

describe('revealHidden', () => {
  it.each([
    ['tags', 'a\u{E0041}b', 'a[U+E0041]b'],
    ['direction overrides', '\u202Eabc\u2066', '[U+202E]abc[U+2066]'],
    ['one zero-width space', 'a\u200Bb', 'a[U+200B]b'],
    [
      'marks and joiners of words',
      '\u200C\u200E\u200F\u2060\u2064',
      '[U+200C][U+200E][U+200F][U+2060][U+2064]',
    ],
    ['U+FEFF and the soft hyphen', '\uFEFFx\u00AD', '[U+FEFF]x[U+00AD]'],
    ['a joined emoji stays', '👩\u200D💻 ❤\uFE0F', '👩\u200D💻 ❤\uFE0F'],
    ['control characters', 'a\u001B[31m\r\u0007\u009Bb', 'a[U+001B][31m[U+000D][U+0007][U+009B]b'],
    ['ordinary text stays', 'Zoë\n\tq', 'Zoë\n\tq'],
  ])('%s', (_name, text, shown) => expect(revealHidden(text)).toBe(shown));

  it('a name is one line; text without its invisible characters keeps the rest', () => {
    expect(revealName('a\nb\tc\u200B')).toBe('a[U+000A]b[U+0009]c[U+200B]');
    expect(stripInvisible('a\u200Bb\u00AD\r\n👩\u200D💻')).toBe('ab\r\n👩\u200D💻');
  });
});

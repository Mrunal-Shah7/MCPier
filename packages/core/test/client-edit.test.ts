// Sprint 10, Phase 0.3 and 1: format-preserving edits of client config files (decision record
// D-110). Adding, changing and removing one entry leaves every byte outside that entry as it was:
// comments, key order, odd indentation, CRLF line endings, a byte-order mark, trailing commas and
// other servers' env values.
import { describe, expect, it } from 'vitest';
import {
  documentFromBytes,
  editJson,
  editToml,
  parseJsonDocument,
  parseTomlDocument,
  renderEdits,
  targetFor,
  type ClientLocation,
} from '../src/index.js';

const MCPIER = { command: 'C:\\Program Files\\nodejs\\node.exe', args: ['C:\\x\\mcpier.js', 'stdio'] };
const HTTP = { type: 'http', url: 'http://127.0.0.1:47800/mcp' };

/** `before` and `after` agree outside one span: the prefix up to `start` and the suffix after it. */
function onlySpanChanged(before: string, after: string, marker: { before: RegExp; after: RegExp }) {
  const prefix = (a: string, b: string) => {
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    return i;
  };
  const p = prefix(before, after);
  const s = prefix([...before].reverse().join(''), [...after].reverse().join(''));
  const removed = before.slice(p, before.length - s);
  const added = after.slice(p, after.length - s);
  expect(removed).toMatch(marker.before);
  expect(added).toMatch(marker.after);
  return { removed, added };
}

const jsonc = [
  '// my servers',
  '{',
  '\t"mcpServers": {',
  '\t\t"github": { "command": "x", "env": { "TOKEN": "ghp_FakeTokenValue1234" } }, // keep me',
  '\t\t/* block */ "old": {"url": "https://example.com/mcp"},',
  '\t},',
  '\t"other":   [1,2,],',
  '}',
  '',
].join('\r\n');

describe('JSON with comments (VS Code style), tabs, CRLF, trailing commas', () => {
  it('adds an entry after the last one, keeping the comment beside it and the trailing comma style', () => {
    const out = editJson(jsonc, true, 'mcpServers', [{ kind: 'set', name: 'mcpier', value: HTTP }]);
    const { removed, added } = onlySpanChanged(jsonc, out, { before: /^$/, after: /"mcpier"/ });
    expect(removed).toBe('');
    expect(out).toContain('"https://example.com/mcp"},\r\n\t\t"mcpier": {\r\n\t\t\t"type": "http",');
    expect(out).toContain('"url": "http://127.0.0.1:47800/mcp"\r\n\t\t},\r\n\t},');
    expect(added).not.toMatch(/(^|[^\r])\n/);
    expect(out).toContain(
      '"github": { "command": "x", "env": { "TOKEN": "ghp_FakeTokenValue1234" } }, // keep me',
    );
    expect(parseJsonDocument(out, true).ok).toBe(true);
  });

  it('changes only the value of an entry', () => {
    const out = editJson(jsonc, true, 'mcpServers', [
      { kind: 'set', name: 'old', value: { url: 'https://new.example/mcp' } },
    ]);
    const { removed } = onlySpanChanged(jsonc, out, { before: /example\.com/, after: /new\.example/ });
    expect(removed).not.toContain('block');
    expect(out).toContain('/* block */ "old": ');
  });

  it('removes an entry and nothing else', () => {
    const out = editJson(jsonc, true, 'mcpServers', [{ kind: 'remove', name: 'old' }]);
    expect(out).toBe(jsonc.replace('\t\t/* block */ "old": {"url": "https://example.com/mcp"},\r\n', ''));
    expect(parseJsonDocument(out, true).ok).toBe(true);
  });

  it('removing the first entry keeps the other with its comment', () => {
    const out = editJson(jsonc, true, 'mcpServers', [{ kind: 'remove', name: 'github' }]);
    expect(out).toBe(
      jsonc.replace(
        '\t\t"github": { "command": "x", "env": { "TOKEN": "ghp_FakeTokenValue1234" } }, // keep me\r\n',
        '',
      ),
    );
  });
});

const strict =
  '{\n    "theme": "dark",\n    "mcpServers": {\n        "a": {\n            "command": "npx",\n            "env": { "API_KEY": "sk-FakeSecret987" }\n        }\n    },\n    "z": 1\n}';

describe('strict JSON, four spaces, LF, no final newline', () => {
  it("adds with a comma after the last entry and the file's indentation", () => {
    const out = editJson(strict, false, 'mcpServers', [{ kind: 'set', name: 'mcpier', value: MCPIER }]);
    onlySpanChanged(strict, out, { before: /^$/, after: /^,\n {8}"mcpier": \{\n {12}"command"/ });
    expect(JSON.parse(out).mcpServers.mcpier).toEqual(MCPIER);
    expect(out.endsWith('"z": 1\n}')).toBe(true);
  });

  it('removing the last entry also removes the comma that would now trail', () => {
    const added = editJson(strict, false, 'mcpServers', [{ kind: 'set', name: 'mcpier', value: MCPIER }]);
    expect(editJson(added, false, 'mcpServers', [{ kind: 'remove', name: 'mcpier' }])).toBe(strict);
  });

  it('adds the container when it is missing, and a new document for an empty file', () => {
    const out = editJson('{\n  "x": true\n}\n', false, 'servers', [
      { kind: 'set', name: 'mcpier', value: HTTP },
    ]);
    expect(out.startsWith('{\n  "x": true,\n  "servers": {\n    "mcpier": {')).toBe(true);
    expect(JSON.parse(out).servers.mcpier).toEqual(HTTP);
    const fresh = editJson('', false, 'mcpServers', [{ kind: 'set', name: 'mcpier', value: HTTP }]);
    expect(JSON.parse(fresh)).toEqual({ mcpServers: { mcpier: HTTP } });
  });

  it('an empty container gets the entry on its own lines', () => {
    const out = editJson('{ "mcpServers": {} }', false, 'mcpServers', [
      { kind: 'set', name: 'mcpier', value: HTTP },
    ]);
    expect(JSON.parse(out).mcpServers).toEqual({ mcpier: HTTP });
  });

  it('adding to an empty container and removing again gives back the same bytes', () => {
    const empty = JSON.stringify({ mcpServers: {} }, null, 2);
    const added = editJson(empty, false, 'mcpServers', [{ kind: 'set', name: 'mcpier', value: HTTP }]);
    expect(editJson(added, false, 'mcpServers', [{ kind: 'remove', name: 'mcpier' }])).toBe(empty);
  });

  it('inline objects are cut between their neighbours', () => {
    const text =
      '{"mcpServers": {"a": {"url": "https://a"}, "b": {"url": "https://b"}, "c": {"url": "https://c"}}}';
    expect(editJson(text, false, 'mcpServers', [{ kind: 'remove', name: 'b' }])).toBe(
      '{"mcpServers": {"a": {"url": "https://a"}, "c": {"url": "https://c"}}}',
    );
    expect(editJson(text, false, 'mcpServers', [{ kind: 'remove', name: 'c' }])).toBe(
      '{"mcpServers": {"a": {"url": "https://a"}, "b": {"url": "https://b"}}}',
    );
    expect(
      JSON.parse(editJson(text, false, 'mcpServers', [{ kind: 'set', name: 'd', value: HTTP }])).mcpServers.d,
    ).toEqual(HTTP);
  });

  it('parse errors give a position only', () => {
    expect(parseJsonDocument('{\n  "a": [1,}\n', false)).toEqual({ ok: false, line: 2, column: 11 });
    expect(parseJsonDocument('{ // c\n}', false).ok).toBe(false);
    expect(parseJsonDocument('{ // c\n}', true).ok).toBe(true);
    expect(parseJsonDocument('[1]', false).ok).toBe(false);
  });
});

const location: ClientLocation = {
  client: 'claude-desktop',
  id: 'x',
  label: 'Claude Desktop',
  file: 'C:\\t\\c.json',
  folder: 'C:\\t',
};

describe('the byte-order mark and line endings survive', () => {
  it('keeps a BOM and CRLF', () => {
    const bytes = Buffer.from(
      '\uFEFF{\r\n  "mcpServers": {\r\n    "a": { "command": "x" }\r\n  }\r\n}\r\n',
      'utf8',
    );
    const document = documentFromBytes(targetFor(location), bytes, true);
    expect(document.bom).toBe(true);
    expect(document.eol).toBe('\r\n');
    const out = renderEdits(document, [{ kind: 'set', name: 'mcpier', value: MCPIER }]);
    expect(
      out.startsWith('\uFEFF{\r\n  "mcpServers": {\r\n    "a": { "command": "x" },\r\n    "mcpier": {\r\n'),
    ).toBe(true);
    expect(out.replace(/\r\n/g, '')).not.toMatch(/\n/);
  });
});

const toml = [
  '\uFEFF# Codex settings',
  'model = "o4"',
  '',
  '[mcp_servers.github]',
  'command = "npx"   # the launcher',
  'args = [',
  '  "-y",',
  '  "@github/mcp",',
  ']',
  '',
  '[mcp_servers.github.env]',
  'GITHUB_TOKEN = "ghp_FakeCodexToken555"',
  '',
  '[profiles.x]',
  'prompt = """',
  '[mcp_servers.inside_a_string]',
  '"""',
  '',
].join('\r\n');

describe('TOML (Codex): targeted edits of [mcp_servers.<name>] tables', () => {
  const text = toml.slice(1);
  it('adds a table at the end, with CRLF', () => {
    const out = editToml(text, [{ kind: 'set', name: 'mcpier', value: MCPIER }], '\r\n');
    expect(out.startsWith(text)).toBe(true);
    expect(out.slice(text.length)).toBe(
      "\r\n[mcp_servers.mcpier]\r\ncommand = 'C:\\Program Files\\nodejs\\node.exe'\r\nargs = ['C:\\x\\mcpier.js', 'stdio']\r\n",
    );
    const parsed = parseTomlDocument(out);
    expect(parsed.ok && (parsed.data.mcp_servers as Record<string, unknown>).mcpier).toEqual(MCPIER);
  });

  it('removes a table and its subtables, and nothing inside a multi-line string', () => {
    const out = editToml(text, [{ kind: 'remove', name: 'github' }], '\r\n');
    expect(out).toBe(
      [
        '# Codex settings',
        'model = "o4"',
        '',
        '[profiles.x]',
        'prompt = """',
        '[mcp_servers.inside_a_string]',
        '"""',
        '',
      ].join('\r\n'),
    );
    expect(editToml(text, [{ kind: 'remove', name: 'inside_a_string' }], '\r\n')).toBe(text);
  });

  it('changes a table in place, keeping the blank line before the next one', () => {
    const out = editToml(
      text,
      [{ kind: 'set', name: 'github', value: { url: 'https://api.example/mcp' } }],
      '\r\n',
    );
    expect(out).toBe(
      [
        '# Codex settings',
        'model = "o4"',
        '',
        '[mcp_servers.github]',
        "url = 'https://api.example/mcp'",
        '',
        '[profiles.x]',
        'prompt = """',
        '[mcp_servers.inside_a_string]',
        '"""',
        '',
      ].join('\r\n'),
    );
  });

  it('the BOM is kept by the document layer, and parse errors give a position only', () => {
    const codex = targetFor({ ...location, client: 'codex', file: 'C:\\t\\config.toml' });
    const document = documentFromBytes(codex, Buffer.from(toml, 'utf8'), true);
    expect(document.bom).toBe(true);
    expect(document.parsed.ok && [...document.parsed.entries.keys()]).toEqual(['github']);
    const out = renderEdits(document, [{ kind: 'set', name: 'mcpier', value: MCPIER }]);
    expect(out.startsWith(toml)).toBe(true);
    const failed = parseTomlDocument('a = 1\nb = = 2\n');
    expect(failed).toMatchObject({ ok: false, line: 2 });
    expect(Object.keys(failed)).toEqual(['ok', 'line', 'column']);
  });

  it('an inline or dotted entry is read but not editable', () => {
    const codex = targetFor({ ...location, client: 'codex', file: 'C:\\t\\config.toml' });
    const document = documentFromBytes(
      codex,
      Buffer.from('[mcp_servers]\nmcpier = { command = "x", args = ["stdio"] }\n'),
      true,
    );
    expect(document.parsed.ok && document.parsed.entries.get('mcpier')?.editable).toBe(false);
  });
});

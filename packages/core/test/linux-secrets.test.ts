// The secret store of Linux. It uses plain files, so everything but the modes is checked on Windows too.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FORBIDDEN_HOME_ENV, OAUTH_KEY_ACCOUNT, SecretStoreError } from '../src/index.js';
import { FileSecretStore, keyFileFor, linuxSecretsFor } from '../src/platform/linux/secret-store.js';

const onLinux = process.platform === 'linux';
let root: string;
let dir: string;
let keyFile: string;
let file: string;
let store: FileSecretStore;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'mcpier-secrets-')));
  dir = join(root, 'data');
  mkdirSync(dir);
  keyFile = join(root, 'keys', 'secret-key');
  file = join(dir, 'secrets.json');
  store = new FileSecretStore(dir, keyFile);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const VALUE = 'correct horse battery staple';
const contents = () => JSON.parse(readFileSync(file, 'utf8'));
/** What cannot be opened changes nothing on the disk, whatever is asked. */
async function refusesEverything(message: RegExp | string) {
  const before = [readFileSync(file, 'utf8'), existsSync(keyFile) && readFileSync(keyFile, 'utf8')];
  const calls = [
    store.get('token'),
    store.set('token', 'x'),
    store.delete('token'),
    store.listNames(),
    store.internal().get(OAUTH_KEY_ACCOUNT),
    store.internal().set(OAUTH_KEY_ACCOUNT, 'x'),
  ];
  for (const call of calls) {
    await expect(call).rejects.toThrow(SecretStoreError);
    await expect(call).rejects.toThrow(message);
  }
  expect([readFileSync(file, 'utf8'), existsSync(keyFile) && readFileSync(keyFile, 'utf8')]).toEqual(before);
}

describe('the encrypted secret file', () => {
  it('keeps, lists, replaces and deletes secrets, and no file holds a value', async () => {
    expect(await store.listNames()).toEqual([]);
    expect(await store.get('token')).toBeUndefined();
    expect(await store.delete('token')).toBe(false);
    // Reading makes nothing.
    expect([existsSync(file), existsSync(keyFile)]).toEqual([false, false]);

    await Promise.all([store.set('token', VALUE), store.set('other', 'ünïcode ✓'), store.set('a', '1')]);
    await store.internal().set(OAUTH_KEY_ACCOUNT, VALUE);
    const again = new FileSecretStore(dir, keyFile);
    expect(await again.listNames()).toEqual(['a', 'other', 'token']);
    expect(await again.get('token')).toBe(VALUE);
    expect(await again.get('other')).toBe('ünïcode ✓');
    expect(await again.internal().get(OAUTH_KEY_ACCOUNT)).toBe(VALUE);

    const all = readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
    expect(all.map((entry) => entry.name).sort()).toEqual(['secret-key', 'secrets.json']);
    for (const entry of all) {
      const text = readFileSync(join(entry.parentPath, entry.name), 'utf8');
      expect(text).not.toContain(VALUE);
      expect(text).not.toContain(Buffer.from(VALUE).toString('base64url'));
    }

    await again.set('token', 'second');
    expect(await store.get('token')).toBe('second');
    expect(await store.delete('token')).toBe(true);
    expect(await store.listNames()).toEqual(['a', 'other']);
  });

  it.runIf(onLinux)('only the user can read the key, its folder and the secrets', async () => {
    await store.set('token', VALUE);
    const mode = (path: string) => (statSync(path).mode & 0o777).toString(8);
    expect([mode(join(root, 'keys')), mode(keyFile), mode(file)]).toEqual(['700', '600', '600']);
  });

  it('checks names and values as every store does', async () => {
    await expect(store.set('Not A Slug', 'x')).rejects.toThrow('Secret name');
    await expect(store.set('token', '')).rejects.toThrow('must not be empty');
    await expect(store.set('token', 'x'.repeat(1281))).rejects.toThrow('1281 characters');
    await expect(store.internal().get('a-slug')).rejects.toThrow('internal account');
  });
});

describe('when the key and the secrets do not fit', () => {
  const lost = (reason: string) =>
    `The secrets cannot be opened: ${reason}. Put the key file ${keyFile} back and restart MCPier, or delete ${file} and set your ` +
    'secrets again (servers with OAuth then need signing in again).';

  it('key missing: nothing is read or written, until it is put back', async () => {
    await store.set('token', VALUE);
    const key = readFileSync(keyFile);
    rmSync(keyFile);
    await refusesEverything(lost('the key file is missing'));
    writeFileSync(keyFile, key);
    // The same store: no restart is needed.
    expect(await store.get('token')).toBe(VALUE);
  });

  it('key damaged, or of other secrets', async () => {
    await store.set('token', VALUE);
    writeFileSync(keyFile, 'short');
    await refusesEverything(lost('the key file is damaged'));
    writeFileSync(keyFile, Buffer.alloc(32, 7).toString('base64url'));
    await refusesEverything(lost('the key file belongs to other secrets'));
  });

  it('secrets.json damaged', async () => {
    await store.set('token', VALUE);
    for (const text of ['', '{}', '[]', 'null', '{"format":"mcpier-secrets","version":2}']) {
      writeFileSync(file, text);
      await refusesEverything(`${file} is damaged. Put a copy of it back and restart MCPier, or delete it`);
    }
  });

  it('a valid key without secrets is used again: what a crash between the two writes leaves', async () => {
    await store.set('token', VALUE);
    const key = readFileSync(keyFile, 'utf8');
    rmSync(file);
    expect(await store.listNames()).toEqual([]);
    await store.set('token', 'new');
    expect(await store.get('token')).toBe('new');
    expect(readFileSync(keyFile, 'utf8')).toBe(key);
  });

  it('a damaged key without secrets: empty, and saving says to delete it', async () => {
    mkdirSync(join(root, 'keys'));
    writeFileSync(keyFile, 'short');
    const damaged = `The key file ${keyFile} is damaged. Delete it: no secrets are stored.`;
    expect(await store.listNames()).toEqual([]);
    expect(await store.keyProblem()).toBe(damaged);
    await expect(store.set('token', 'x')).rejects.toThrow(damaged);
    rmSync(keyFile);
    expect(await store.keyProblem()).toBeUndefined();
    await store.set('token', 'x');
    expect(await store.get('token')).toBe('x');
  });

  it('a value that was changed, or swapped with another, is refused; the others still work', async () => {
    await store.set('one', 'first');
    await store.set('two', 'second');
    await store.set('three', 'third');
    const { secrets, ...rest } = contents();
    writeFileSync(
      file,
      JSON.stringify({ ...rest, secrets: { one: secrets.two, two: secrets.one, three: secrets.three } }),
    );
    await expect(store.get('one')).rejects.toThrow(`The secret "one" in ${file} is damaged. Set it again.`);
    expect(await store.get('three')).toBe('third');
    await store.set('one', 'first again');
    expect(await store.get('one')).toBe('first again');
  });
});

describe('where the key is', () => {
  it('beside the secrets, but elsewhere for the usual data directory', () => {
    const env = { HOME: '/home/ann' };
    const usual = '/home/ann/.local/share/mcpier';
    expect(keyFileFor('/srv/mcpier', env)).toBe('/srv/mcpier/secret-key');
    expect(keyFileFor(usual, env)).toBe('/home/ann/.config/mcpier/secret-key');
    // Named by MCPIER_HOME, it is still the usual one.
    expect(keyFileFor(usual, { ...env, MCPIER_HOME: usual })).toBe('/home/ann/.config/mcpier/secret-key');
  });

  it.runIf(onLinux)('elsewhere also when the usual directory is reached through a link', () => {
    const usual = join(root, '.local', 'share', 'mcpier');
    mkdirSync(usual, { recursive: true });
    symlinkSync(usual, join(root, 'link'));
    expect(keyFileFor(join(root, 'link'), { HOME: root })).toBe(join(root, '.config/mcpier/secret-key'));
  });

  it.runIf(onLinux)('the test guard refuses the real directory and the real key', () => {
    const real = join(root, '.local', 'share', 'mcpier');
    mkdirSync(real, { recursive: true });
    symlinkSync(real, join(root, 'link'));
    const env = { HOME: root, [FORBIDDEN_HOME_ENV]: real };
    for (const target of [real, join(real, 'sub'), join(root, 'link')]) {
      expect(() => linuxSecretsFor(target, env)).toThrow('Refusing to open the real secrets');
    }
    expect(() => linuxSecretsFor(join(root, '.config', 'mcpier'), env)).toThrow('Refusing');
    expect(linuxSecretsFor(dir, env).keyFile).toBe(join(dir, 'secret-key'));
    expect(linuxSecretsFor(dir, env)).toBe(linuxSecretsFor(dir, env));
  });
});

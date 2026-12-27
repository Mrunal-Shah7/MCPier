// Secrets on Linux: one encrypted file for each data directory, and its key in a file of its own.
// A program that runs as the same user can read both; what the key protects is a copy of the data
// directory alone. Both files are read at every call, so a key that is put back works at once; the
// restart in the messages is for the servers that failed meanwhile.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { promises as fs, realpathSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { isSlug } from '@mcpier/shared';
import { SecretStoreError } from '../errors.js';
import { checkInternalAccount, checkSecretName, checkSecretValue } from '../secret-checks.js';
import { FORBIDDEN_HOME_ENV } from '../test-guard.js';
import type { InternalSecretStore, SecretStore } from '../types.js';
import { homeFolder, usualDataDir } from './folders.js';
import { isInside } from './paths.js';

const FORMAT = 'mcpier-secrets';
const FORMAT_VERSION = 1;
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** What `check` holds: it tells a wrong key from a damaged value. */
const CHECK_TEXT = 'mcpier';

interface Sealed {
  iv: string;
  tag: string;
  data: string;
}

type Section = 'secrets' | 'internal';

interface Contents {
  check: Sealed;
  secrets: Map<string, Sealed>;
  internal: Map<string, Sealed>;
}

/** A value is bound to where it belongs, so two values cannot be swapped in the file. */
const boundTo = (place: string) => Buffer.from(`${FORMAT}:${FORMAT_VERSION}:${place}`, 'utf8');

function seal(key: Buffer, place: string, value: string): Sealed {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(boundTo(place));
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return {
    iv: iv.toString('base64url'),
    tag: cipher.getAuthTag().toString('base64url'),
    data: data.toString('base64url'),
  };
}

/** Undefined when the key does not fit or the value was changed. */
function unseal(key: Buffer, place: string, sealed: Sealed): string | undefined {
  try {
    const iv = Buffer.from(sealed.iv, 'base64url');
    const tag = Buffer.from(sealed.tag, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(boundTo(place));
    decipher.setAuthTag(tag);
    const data = Buffer.from(sealed.data, 'base64url');
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return undefined;
  }
}

function isSealed(value: unknown): value is Sealed {
  const sealed = value as Partial<Sealed> | null;
  return [sealed?.iv, sealed?.tag, sealed?.data].every((part) => typeof part === 'string');
}

function parseContents(text: string): Contents | undefined {
  try {
    const file = JSON.parse(text) as Record<string, unknown>;
    if (file.format !== FORMAT || file.version !== FORMAT_VERSION || !isSealed(file.check)) return undefined;
    const section = (name: Section) => {
      const entries = Object.entries(file[name] as Record<string, unknown>);
      if (!entries.every((entry): entry is [string, Sealed] => isSealed(entry[1]))) throw new Error(name);
      return new Map(entries);
    };
    return { check: file.check, secrets: section('secrets'), internal: section('internal') };
  } catch {
    return undefined;
  }
}

async function readIfThere(file: string): Promise<string | undefined> {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new SecretStoreError(`The secrets cannot be opened: ${(error as Error).message}.`);
  }
}

/** Writes a file whole, readable by this user only, and makes sure it is on the disk. */
async function writePrivate(file: string, text: string): Promise<void> {
  const temp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    const handle = await fs.open(temp, 'wx', 0o600);
    try {
      await handle.writeFile(text, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(temp, file);
  } catch (error) {
    await fs.rm(temp, { force: true });
    throw error;
  }
  // The new name too. Not every file system can; the file itself is safe either way.
  const folder = await fs.open(dirname(file), 'r').catch(() => undefined);
  await folder?.sync().catch(() => {});
  await folder?.close();
}

export class FileSecretStore implements SecretStore {
  readonly file: string;
  readonly files: { secrets: string; key: string };
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    dataDir: string,
    readonly keyFile: string,
  ) {
    this.file = join(dataDir, 'secrets.json');
    this.files = { secrets: this.file, key: keyFile };
  }

  /** One operation at a time: a write replaces the whole file. */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const result = this.last.then(work, work);
    this.last = result.catch(() => {});
    return result;
  }

  private lost(reason: string): SecretStoreError {
    return new SecretStoreError(
      `The secrets cannot be opened: ${reason}. Put the key file ${this.keyFile} back and restart MCPier, or delete ${this.file} ` +
        'and set your secrets again (servers with OAuth then need signing in again).',
    );
  }

  /** The key and the contents; no contents when nothing is stored yet. Throws when they do not fit. */
  private async open(): Promise<{ key?: Buffer | 'damaged'; contents?: Contents }> {
    const [keyText, text] = await Promise.all([readIfThere(this.keyFile), readIfThere(this.file)]);
    const bytes = keyText === undefined ? undefined : Buffer.from(keyText.trim(), 'base64url');
    const key = bytes && bytes.length !== KEY_BYTES ? 'damaged' : bytes;
    if (text === undefined) return { ...(key ? { key } : {}) };
    if (!key) throw this.lost('the key file is missing');
    if (key === 'damaged') throw this.lost('the key file is damaged');
    const contents = parseContents(text);
    if (!contents) {
      throw new SecretStoreError(
        `The secrets cannot be opened: ${this.file} is damaged. Put a copy of it back and restart MCPier, or delete it and set your ` +
          'secrets again (servers with OAuth then need signing in again).',
      );
    }
    if (unseal(key, 'check', contents.check) !== CHECK_TEXT) {
      throw this.lost('the key file belongs to other secrets');
    }
    return { key, contents };
  }

  private damagedKey(): string {
    return `The key file ${this.keyFile} is damaged. Delete it: no secrets are stored.`;
  }

  keyProblem(): Promise<string | undefined> {
    return this.inTurn(async () => ((await this.open()).key === 'damaged' ? this.damagedKey() : undefined));
  }

  private async makeKey(): Promise<Buffer> {
    const key = randomBytes(KEY_BYTES);
    await fs.mkdir(dirname(this.keyFile), { recursive: true, mode: 0o700 });
    await writePrivate(this.keyFile, `${key.toString('base64url')}\n`);
    return key;
  }

  private async save(contents: Contents): Promise<void> {
    const file = {
      format: FORMAT,
      version: FORMAT_VERSION,
      check: contents.check,
      secrets: Object.fromEntries(contents.secrets),
      internal: Object.fromEntries(contents.internal),
    };
    await writePrivate(this.file, `${JSON.stringify(file, null, 2)}\n`);
  }

  read(section: Section, name: string): Promise<string | undefined> {
    return this.inTurn(async () => {
      const { key, contents } = await this.open();
      const sealed = contents?.[section].get(name);
      if (!sealed) return undefined;
      const value = unseal(key as Buffer, `${section}:${name}`, sealed);
      if (value !== undefined) return value;
      const what = section === 'secrets' ? `The secret "${name}"` : 'A key of MCPier';
      throw new SecretStoreError(`${what} in ${this.file} is damaged. Set it again.`);
    });
  }

  write(section: Section, name: string, value: string): Promise<void> {
    return this.inTurn(async () => {
      const found = await this.open();
      if (found.key === 'damaged') throw new SecretStoreError(this.damagedKey());
      // The key first: secrets without a key could never be read.
      const key = found.key ?? (await this.makeKey());
      const contents = found.contents ?? {
        check: seal(key, 'check', CHECK_TEXT),
        secrets: new Map(),
        internal: new Map(),
      };
      contents[section].set(name, seal(key, `${section}:${name}`, value));
      await this.save(contents);
    });
  }

  remove(section: Section, name: string): Promise<boolean> {
    return this.inTurn(async () => {
      const { contents } = await this.open();
      if (!contents?.[section].delete(name)) return false;
      await this.save(contents);
      return true;
    });
  }

  async get(name: string): Promise<string | undefined> {
    checkSecretName(name);
    return this.read('secrets', name);
  }

  async set(name: string, value: string): Promise<void> {
    checkSecretName(name);
    checkSecretValue(value);
    await this.write('secrets', name, value);
  }

  async delete(name: string): Promise<boolean> {
    checkSecretName(name);
    return this.remove('secrets', name);
  }

  listNames(): Promise<string[]> {
    return this.inTurn(async () => {
      const { contents } = await this.open();
      return [...(contents?.secrets.keys() ?? [])].filter(isSlug).sort();
    });
  }

  internal(): InternalSecretStore {
    return {
      get: async (account) => {
        checkInternalAccount(account);
        return this.read('internal', account);
      },
      set: async (account, value) => {
        checkInternalAccount(account);
        checkSecretValue(value);
        await this.write('internal', account, value);
      },
      delete: async (account) => {
        checkInternalAccount(account);
        return this.remove('internal', account);
      },
    };
  }
}

const realPath = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return posix.resolve(path);
  }
};

/** The usual data directory keeps its key elsewhere, so a copy of the directory alone tells nothing. */
export function keyFileFor(dataDir: string, env: NodeJS.ProcessEnv = process.env): string {
  return realPath(dataDir) === realPath(usualDataDir(env))
    ? posix.join(homeFolder(env), '.config', 'mcpier', 'secret-key')
    : posix.join(dataDir, 'secret-key');
}

/** Under the test guard neither the real data directory nor its key is opened. */
function checkAllowed(dataDir: string, keyFile: string, env: NodeJS.ProcessEnv): void {
  const forbidden = env[FORBIDDEN_HOME_ENV]?.trim();
  if (!forbidden) return;
  const home = posix.dirname(posix.dirname(posix.dirname(forbidden)));
  const refused =
    isInside(realPath(dataDir), realPath(forbidden)) ||
    isInside(realPath(keyFile), realPath(posix.join(home, '.config', 'mcpier')));
  if (refused) throw new Error(`Refusing to open the real secrets of MCPier (${dataDir}) under tests.`);
}

const stores = new Map<string, FileSecretStore>();

/** One store for each data directory in this process, so its writes take turns. */
export function linuxSecretsFor(dataDir: string, env: NodeJS.ProcessEnv = process.env): FileSecretStore {
  const keyFile = keyFileFor(dataDir, env);
  checkAllowed(dataDir, keyFile, env);
  const id = `${dataDir}\n${keyFile}`;
  const store = stores.get(id) ?? new FileSecretStore(dataDir, keyFile);
  stores.set(id, store);
  return store;
}

// The secret values inside a backup: a JSON object `{ name: value }`, encrypted with a key that
// scrypt derives from the user's passphrase and a random salt, using AES-256-GCM (the tag also
// covers the format name, so the data cannot be moved into another kind of file). Nothing here
// logs or returns a value in an error.
import { createCipheriv, createDecipheriv, randomBytes, scrypt as scryptCallback } from 'node:crypto';
import { BACKUP_FORMAT, type BackupSecrets } from '@mcpier/shared';

const KEY_BYTES = 32;
const SALT_BYTES = 16;
const IV_BYTES = 12;
/** scrypt N=2^15, r=8, p=1: about 32 MiB and a fraction of a second per try. */
export const BACKUP_SCRYPT = { N: 2 ** 15, r: 8, p: 1 } as const;
/**
 * Most memory scrypt may use for a backup (128 * N * r bytes): a crafted file cannot make the
 * gateway allocate more, or work for minutes.
 */
const MAX_SCRYPT_BYTES = 128 * 1024 * 1024;

/** The passphrase does not open this backup's secrets. */
export class BackupPassphraseError extends Error {
  constructor(message = 'The passphrase is not right for this backup.') {
    super(message);
    this.name = 'BackupPassphraseError';
  }
}

function deriveKey(
  passphrase: string,
  salt: Buffer,
  cost: { N: number; r: number; p: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCallback(
      passphrase.normalize('NFC'),
      salt,
      KEY_BYTES,
      { ...cost, maxmem: 256 * cost.N * cost.r + 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  );
}

const aad = Buffer.from(`${BACKUP_FORMAT}:secrets`, 'utf8');

export async function encryptSecrets(
  values: Record<string, string>,
  passphrase: string,
): Promise<BackupSecrets> {
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const key = await deriveKey(passphrase, salt, BACKUP_SCRYPT);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  const data = Buffer.concat([cipher.update(JSON.stringify(values), 'utf8'), cipher.final()]);
  return {
    cipher: 'aes-256-gcm',
    kdf: 'scrypt',
    ...BACKUP_SCRYPT,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
    names: Object.keys(values).sort(),
  };
}

export async function decryptSecrets(
  secrets: BackupSecrets,
  passphrase: string,
): Promise<Record<string, string>> {
  const { N, r, p } = secrets;
  const valid =
    secrets.cipher === 'aes-256-gcm' &&
    secrets.kdf === 'scrypt' &&
    Number.isInteger(N) &&
    N > 1 &&
    (N & (N - 1)) === 0 &&
    Number.isInteger(r) &&
    r >= 1 &&
    128 * N * r <= MAX_SCRYPT_BYTES &&
    Number.isInteger(p) &&
    p >= 1 &&
    p <= 4;
  if (!valid) throw new BackupPassphraseError('The backup is damaged: its secrets cannot be read.');
  const key = await deriveKey(passphrase, Buffer.from(secrets.salt, 'base64'), { N, r, p });
  let text: string;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(secrets.iv, 'base64'));
    decipher.setAAD(aad);
    // The full 16-byte tag only: a shorter one would weaken the check (TR-015).
    const tag = Buffer.from(secrets.tag, 'base64');
    if (tag.length !== 16) throw new Error('short tag');
    decipher.setAuthTag(tag);
    text = Buffer.concat([decipher.update(Buffer.from(secrets.data, 'base64')), decipher.final()]).toString(
      'utf8',
    );
  } catch {
    throw new BackupPassphraseError();
  }
  const parsed = JSON.parse(text) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new BackupPassphraseError('The backup is damaged: its secrets cannot be read.');
  }
  return Object.fromEntries(
    Object.entries(parsed as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

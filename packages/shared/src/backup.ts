// Backup and restore: moving servers (and profiles, and optionally settings) from one computer to
// another. A backup is one JSON file. Secret values the servers use travel with it, encrypted with
// a passphrase the user chooses (scrypt, then AES-256-GCM); their names stay readable, as they are
// in config.json. OAuth sign-ins never travel: they are tied to the computer, so each OAuth server
// signs in again after a restore.

import { looksSensitive } from './import.js';
import { isSecretRef } from './secrets.js';
import type { MetaTextChange } from './meta-texts.js';
import type { ProfileAccountRule } from './accounts.js';
import type { SkillFinding } from './skills.js';

export const BACKUP_FORMAT = 'mcpier-backup';
export const BACKUP_VERSION = 1;
/** Shortest passphrase accepted for a backup that holds secret values. */
export const BACKUP_PASSPHRASE_MIN_LENGTH = 8;
/** The file name the dashboard and CLI suggest (the date is added). */
export const BACKUP_FILE_PREFIX = 'mcpier-backup';

/** Secret values, encrypted with the backup's passphrase. */
export interface BackupSecrets {
  cipher: 'aes-256-gcm';
  kdf: 'scrypt';
  /** scrypt cost parameters. */
  N: number;
  r: number;
  p: number;
  /** base64 */
  salt: string;
  iv: string;
  tag: string;
  /** base64 of the encrypted JSON object `{ "<name>": "<value>" }`. */
  data: string;
  /** The names inside, readable without the passphrase. */
  names: string[];
}

export interface BackupProfile {
  name: string;
  description?: string;
  servers: string[];
  /** By server name: its default account in this profile, and the only ones it may use. */
  accounts?: Record<string, ProfileAccountRule>;
}

/** The backup file. */
export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  createdAt: string;
  /** The MCPier version that made it. */
  mcpierVersion: string;
  /** The user folder of the computer that made it, so paths under it can move to this one's. */
  home?: string;
  /** Server entries as config.json holds them. */
  servers: Record<string, unknown>[];
  profiles: BackupProfile[];
  /** Present only when settings were included. */
  settings?: Record<string, unknown>;
  /** Present when the servers use secrets that were stored. */
  secrets?: BackupSecrets;
  /** Secrets the servers use that were not stored on the computer that made the backup. */
  missingSecrets?: string[];
  /** The owner's own skills (change 034) with their files. An MCPier before them leaves them out. */
  skills?: BackupSkill[];
}

export interface BackupSkill {
  /** The entry as config.json holds it. */
  entry: Record<string, unknown>;
  /** By path; base64. */
  files: Record<string, string>;
}

/** What to do with a skill that is already here. */
export type RestoreSkillChoice = 'keep' | 'replace';

export interface BackupPreviewSkill {
  name: string;
  description: string;
  /** One of this name is here. */
  exists: boolean;
  /** And it has the same files. */
  same: boolean;
  /** The firewall finds something in it: it is off here until it is switched on. */
  finding?: SkillFinding;
  /** Why it cannot be restored. */
  problem?: string;
}

export interface BackupExportRequest {
  /** The servers to include (default: all). */
  servers?: string[];
  /** Include settings (the port is never restored). */
  settings?: boolean;
  /** Include the owner's skills of no server (default: only when every server goes). A server's go with it. */
  skills?: boolean;
  /** Include the values of the secrets the servers use (default). Without them no passphrase is needed. */
  secrets?: boolean;
  /** Needed when the servers use stored secrets, and those are included. */
  passphrase?: string;
}

/** What to do with a server from the backup. `add` is for a name not used here yet. */
export type RestoreServerChoice = 'add' | 'skip' | 'replace' | 'rename';
/** What to do with a secret that already exists here. */
export type RestoreSecretChoice = 'keep' | 'overwrite';

export interface BackupPathChange {
  /** Where in the entry: `command`, `args[1]`, `cwd`, `env.ROOT`, `icon` or `settings.extraPath[0]`. */
  field: string;
  from: string;
  to: string;
}

/** A path of another system that could not be moved to this computer. */
export interface BackupForeignPath {
  field: string;
  value: string;
}

export interface BackupPreviewServer {
  name: string;
  transport: 'stdio' | 'http';
  /** The command line or URL, paths already moved to this computer. */
  summary: string;
  /** A server with this name is already here. */
  exists: boolean;
  /** The name "Keep both" gives it. */
  renameTo: string;
  /** Paths under the old user folder, moved to this computer's. */
  paths: BackupPathChange[];
  /** The command is not found on this computer (as it would be run). */
  commandMissing?: string;
  /** On Linux: what is still a Windows path, so the server cannot use it here. */
  foreignPaths?: BackupForeignPath[];
  secrets: string[];
  /** It signs in with OAuth: it needs signing in again. */
  oauth: boolean;
  /** Why this entry cannot be restored (it is not a valid server entry). */
  problem?: string;
}

export interface BackupPreviewSecret {
  name: string;
  /** A secret with this name is already stored here. */
  exists: boolean;
  /** The backup holds its value (false: it was not stored where the backup was made). */
  included: boolean;
  usedBy: string[];
}

export interface BackupPreview {
  createdAt: string;
  mcpierVersion: string;
  servers: BackupPreviewServer[];
  secrets: BackupPreviewSecret[];
  profiles: { name: string; exists: boolean; servers: string[] }[];
  /** The owner's skills in it; absent when there are none. */
  skills?: BackupPreviewSkill[];
  /** The backup holds settings that can be restored. */
  settings: boolean;
  /** The old and new user folders, when they differ. */
  home?: { from: string; to: string };
  settingsPaths: BackupPathChange[];
  /** On Linux: settings that are still Windows paths. */
  foreignSettingsPaths?: BackupForeignPath[];
  /**
   * The texts for the model that restoring the settings would change. Absent when the backup holds none,
   * or some that are not valid (the restore then refuses the settings).
   */
  metaTexts?: MetaTextChange[];
}

export interface BackupPreviewRequest {
  backup: BackupFile;
  /** Needed when the backup holds secret values. */
  passphrase?: string;
}

export interface BackupRestoreRequest extends BackupPreviewRequest {
  /** By server name in the backup (default: `add` for a new name, `skip` for one already here). */
  servers?: Record<string, RestoreServerChoice>;
  /** By secret name, for secrets already stored here (default: `keep`). */
  secrets?: Record<string, RestoreSecretChoice>;
  /** By skill name, for skills already here (default: `keep`). */
  skills?: Record<string, RestoreSkillChoice>;
  /** Restore the backup's settings (all but the port). */
  settings?: boolean;
}

export interface BackupRestoreResponse {
  added: string[];
  replaced: string[];
  /** Restored under another name ("Keep both"). */
  renamed: { from: string; to: string }[];
  skipped: string[];
  secretsStored: string[];
  secretsKept: string[];
  /** Secrets the restored servers use that are still not stored here. */
  secretsMissing: string[];
  profilesCreated: string[];
  profilesUpdated: string[];
  /** The owner's skills that were added or replaced, and the ones that stayed; absent when it holds none. */
  skillsRestored?: string[];
  skillsKept?: string[];
  settings: boolean;
  /** Restored servers that sign in with OAuth: sign in again. */
  signIn: string[];
  /** Servers restarted because a secret they use was overwritten. */
  restarted: string[];
}

export const BACKUP_API_PATHS = {
  export: '/api/backup/export',
  preview: '/api/backup/preview',
  restore: '/api/backup/restore',
} as const;

/** `mcpier-backup-2026-12-10.json` */
export function backupFileName(date = new Date()): string {
  return `${BACKUP_FILE_PREFIX}-${date.toISOString().slice(0, 10)}.json`;
}

/** Broader than Import's rule: this only names places, it moves nothing. */
const credentialName = (location: 'env' | 'header', name: string) =>
  looksSensitive(location, name) || /PASS|PWD|COOKIE|CREDENTIAL/i.test(name);

/** What an address holds that looks like a credential: a password before the host, or a named parameter. */
function credentialsInUrl(text: string): string[] {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return [];
  }
  return [
    ...(url.password || (url.username && /^https?:$/.test(url.protocol)) ? ['sign-in'] : []),
    ...[...url.searchParams]
      .filter(([name, value]) => value && credentialName('env', name))
      .map(([name]) => `parameter ${name}`),
  ];
}

/** `--api-key x`, `--api-key=x`, `TOKEN=x` (after `-e`) and `Authorization: Bearer x` (after `--header`). */
function credentialsInArgs(args: string[]): string[] {
  return args.flatMap((arg, index) => {
    const header = /^([A-Za-z][\w-]*):\s*\S/.exec(arg);
    if (header && !/^[a-z][\w+.-]*:\/\//i.test(arg) && credentialName('header', header[1]!))
      return [`argument ${header[1]!}`];
    const pair = /^(-{0,2}[A-Za-z_][\w-]*)=(.+)$/s.exec(arg);
    if (pair) {
      if (credentialName('env', pair[1]!)) return [`argument ${pair[1]!}`];
      return credentialsInUrl(pair[2]!).map((what) => `argument ${pair[1]!}, ${what}`);
    }
    const next = args[index + 1];
    if (/^--?[A-Za-z][\w-]*$/.test(arg))
      return credentialName('env', arg) && next && !next.startsWith('-') ? [`argument ${arg}`] : [];
    return credentialsInUrl(arg).map((what) => `an argument, ${what} in its address`);
  });
}

/**
 * Where a backup's servers hold what looks like a credential typed into the entry itself, not kept as a
 * secret: `github: header Authorization`. These stay in a backup without secrets. Never a value. It goes by
 * names and by the form of addresses, so it can miss some.
 */
export function typedInCredentials(backup: Pick<BackupFile, 'servers'>): string[] {
  const isMap = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
  const of = (holder: Record<string, unknown>, name: string): string[] => {
    const found = (field: 'env' | 'headers', location: 'env' | 'header', word: string) =>
      Object.entries(isMap(holder[field]) ? holder[field] : {}).flatMap(([key, value]) => {
        if (typeof value !== 'string' || !value || isSecretRef(value, location)) return [];
        return credentialName(location, key) || credentialsInUrl(value).length > 0 ? [`${word} ${key}`] : [];
      });
    const clientSecret = isMap(holder.oauth) ? holder.oauth.clientSecret : undefined;
    const args = Array.isArray(holder.args) ? holder.args.filter((arg) => typeof arg === 'string') : [];
    return [
      ...(typeof holder.url === 'string'
        ? credentialsInUrl(holder.url).map((what) => `address, ${what}`)
        : []),
      ...credentialsInArgs(args),
      ...found('env', 'env', 'variable'),
      ...found('headers', 'header', 'header'),
      ...(typeof clientSecret === 'string' && clientSecret && !isSecretRef(clientSecret, 'env')
        ? ['OAuth client secret']
        : []),
    ].map((place) => `${name}: ${place}`);
  };
  return backup.servers.flatMap((server) => {
    const name = String(server.name);
    const accounts = Array.isArray(server.accounts) ? server.accounts.filter(isMap) : [];
    return [
      ...of(server, name),
      ...accounts.flatMap((one) => of(one, `${name}, account ${String(one.name)}`)),
    ];
  });
}

/** Why a value is not a backup file this MCPier reads, or undefined. */
export function backupFileProblem(value: unknown): string | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'It is not an MCPier backup.';
  const file = value as Partial<BackupFile>;
  if (file.format !== BACKUP_FORMAT) return 'It is not an MCPier backup.';
  if (typeof file.version !== 'number' || file.version > BACKUP_VERSION) {
    return 'It was made by a newer MCPier. Update MCPier to restore it.';
  }
  if (!Array.isArray(file.servers) || !Array.isArray(file.profiles ?? [])) {
    return 'The backup is damaged: it has no list of servers.';
  }
  // A file edited by hand may leave the profiles out.
  file.profiles ??= [];
  return undefined;
}

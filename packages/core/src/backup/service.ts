// Backup and restore (see `@mcpier/shared` backup.ts for the file). Export writes the chosen
// servers, the profiles that list them, optionally the settings, and the values of the secrets
// those servers use (encrypted with the passphrase). Restore first previews: which servers are
// new and which clash with one here, which secrets exist already, what moves from the old user
// folder to this one, and which commands are not found here. Then it applies the user's choice
// for each server (add, skip, replace, or keep both under a new name) and each existing secret
// (keep or overwrite), stores the secrets first, and saves the config once.
import { homedir } from 'node:os';
import {
  accountAuth,
  accountNames,
  BACKUP_FORMAT,
  BACKUP_PASSPHRASE_MIN_LENGTH,
  BACKUP_VERSION,
  backupFileProblem,
  referencedSecretNames,
  resolveProfiles,
  ServerEntrySchema,
  slugProblem,
  formatConfigPath,
  isSecretRef,
  META_TEXT_NAMES,
  MetaDescriptionsSchema,
  type BackupExportRequest,
  type BackupFile,
  type BackupForeignPath,
  type System,
  type BackupPathChange,
  type BackupPreview,
  type BackupPreviewRequest,
  type BackupPreviewServer,
  type BackupProfile,
  type BackupRestoreRequest,
  type BackupRestoreResponse,
  type BackupPreviewSkill,
  type BackupSkill,
  OwnSkillSchema,
  type OwnSkillEntry,
  type McpierConfig,
  type ProfileAccountRule,
  type RestoreServerChoice,
  type ServerEntry,
  approvalSettings,
  APPROVAL_MODES,
  firewallSettings,
  FIREWALL_MODES,
  profileNameProblem,
} from '@mcpier/shared';
import type { ConfigService } from '../config-service.js';
import type { Logger } from '../logger.js';
import { InvalidRequestError } from '../manager/errors.js';
import { getPlatform, type SecretStore } from '../platform/index.js';
import { withSuffix } from '../clients/import.js';
import type { OwnSkills } from '../skills/own.js';
import { checkSkill, type CheckedSkill, type SkillFiles } from '../skills/own-files.js';
import { BackupPassphraseError, decryptSecrets, encryptSecrets } from './crypto.js';

export interface BackupServiceOptions {
  config: ConfigService;
  /** The owner's own skills (change 034). */
  ownSkills?: OwnSkills;
  secrets: SecretStore;
  logger: Logger;
  version: string;
  /** Restarts the servers that use a secret (after it is overwritten); answers their names. */
  restartReferencing: (secret: string) => Promise<string[]>;
  /** Where a command would run from here, with the given extra PATH folders and env (or undefined). */
  findCommand: (
    command: string,
    extraPath: readonly string[],
    env: Record<string, string>,
  ) => string | undefined;
  /** The system this runs on (tests pass one). */
  system?: System;
  /** This computer's user folder (tests pass one). */
  home?: () => string;
  now?: () => Date;
}

/** How a path of Windows begins: a drive, a network share, a relative path or a variable. */
const WINDOWS_PATH = /^(?:[A-Za-z]:[\\/]|\\\\|\.\.?\\|%[^%\\/]+%[\\/])/;

/** The fields that still hold a Windows path (also after `--flag=`). */
export function windowsPaths(fields: [field: string, value: unknown][]): BackupForeignPath[] {
  return fields.flatMap(([field, value]) => {
    if (typeof value !== 'string') return [];
    const path = WINDOWS_PATH.test(value) || WINDOWS_PATH.test(value.slice(value.indexOf('=') + 1));
    return path ? [{ field, value }] : [];
  });
}

const trimSlashes = (path: string) => path.replace(/[\\/]+$/, '');

/**
 * A path under the old user folder, moved under the new one (undefined: not under it). Windows
 * paths compare without case and with either slash; the rest of the path keeps its own form,
 * unless it moves to Linux. A
 * `--flag=<path>` argument moves its path part.
 */
export function movePath(value: string, from: string, to: string): string | undefined {
  const old = trimSlashes(from);
  if (!old || !to) return undefined;
  const windows = /^[A-Za-z]:[\\/]|^\\\\/.test(old);
  const same = (a: string, b: string) =>
    windows ? a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase() : a === b;
  const moveWhole = (text: string): string | undefined => {
    if (text.length < old.length || !same(text.slice(0, old.length), old)) return undefined;
    const rest = text.slice(old.length);
    if (rest !== '' && !/^[\\/]/.test(rest)) return undefined;
    // From Windows to Linux, where a backslash is part of a name.
    return trimSlashes(to) + (windows && to.startsWith('/') ? rest.replaceAll('\\', '/') : rest);
  };
  const whole = moveWhole(value);
  if (whole !== undefined) return whole;
  const equals = value.indexOf('=');
  if (equals > 0) {
    const moved = moveWhole(value.slice(equals + 1));
    if (moved !== undefined) return value.slice(0, equals + 1) + moved;
  }
  return undefined;
}

const quote = (part: string) => (/[\s"]/.test(part) ? `"${part}"` : part);

function summary(entry: Record<string, unknown>): string {
  if (entry.transport === 'http') return String(entry.url ?? '');
  const args = Array.isArray(entry.args) ? (entry.args as unknown[]).map(String) : [];
  return [String(entry.command ?? ''), ...args].map(quote).join(' ');
}

/** The paths of one entry that move from the old user folder to the new one, and the moved entry. */
function moveEntryPaths(
  entry: Record<string, unknown>,
  from: string | undefined,
  to: string,
): { entry: Record<string, unknown>; paths: BackupPathChange[] } {
  const paths: BackupPathChange[] = [];
  if (!from || same(from, to)) return { entry, paths };
  const moved = structuredClone(entry);
  const move = (field: string, value: unknown, set: (next: string) => void) => {
    if (typeof value !== 'string') return;
    const next = movePath(value, from, to);
    if (next !== undefined && next !== value) {
      paths.push({ field, from: value, to: next });
      set(next);
    }
  };
  if (moved.transport === 'stdio') {
    move('command', moved.command, (next) => (moved.command = next));
    if (Array.isArray(moved.args)) {
      const args = moved.args as unknown[];
      args.forEach((arg, index) => move(`args[${index}]`, arg, (next) => (args[index] = next)));
    }
    move('cwd', moved.cwd, (next) => (moved.cwd = next));
    const env = moved.env as Record<string, unknown> | undefined;
    for (const [key, value] of Object.entries(env ?? {})) {
      if (typeof value === 'string' && isSecretRef(value, 'env')) continue;
      move(formatConfigPath(['env', key]), value, (next) => (env![key] = next));
    }
    // Each account's own env values too.
    const accounts = Array.isArray(moved.accounts) ? (moved.accounts as Record<string, unknown>[]) : [];
    accounts.forEach((account, index) => {
      const own = account.env as Record<string, unknown> | undefined;
      for (const [key, value] of Object.entries(own ?? {})) {
        if (typeof value === 'string' && isSecretRef(value, 'env')) continue;
        move(formatConfigPath(['accounts', index, 'env', key]), value, (next) => (own![key] = next));
      }
    });
  }
  move('icon', moved.icon, (next) => (moved.icon = next));
  return { entry: moved, paths };
}

function same(a: string, b: string): boolean {
  return getPlatform().samePath(trimSlashes(a), trimSlashes(b));
}

/** A profile's account rules for the servers `to` names (renamed ones under their new name). */
function accountRules(
  rules: Record<string, ProfileAccountRule> | undefined,
  to: (server: string) => string | undefined,
): { accounts?: Record<string, ProfileAccountRule> } {
  const kept = Object.entries(rules ?? {}).flatMap(([server, rule]) => {
    const name = to(server);
    return name ? [[name, structuredClone(rule)] as const] : [];
  });
  return kept.length > 0 ? { accounts: Object.fromEntries(kept) } : {};
}

interface PlannedSkill {
  entry?: OwnSkillEntry;
  checked?: CheckedSkill;
  preview: BackupPreviewSkill;
}

interface Planned {
  /** The entry as it will be saved (paths moved); `preview.problem` says when it is not valid. */
  entry: Record<string, unknown>;
  preview: BackupPreviewServer;
}

/**
 * The approvals and firewall a restore leaves in place: this computer's, when the backup's mode is
 * weaker (`off` < `destructive` < `writes` < `all`; `off` < `warn` < `block`). A backup made with
 * approvals off must not switch them off here without anyone seeing it.
 */
export function keepStricter(
  current: McpierConfig['settings'],
  restored: Partial<McpierConfig['settings']>,
): Partial<McpierConfig['settings']> {
  const kept: Partial<McpierConfig['settings']> = {};
  const approvalRank = (settings: Partial<McpierConfig['settings']>) =>
    APPROVAL_MODES.indexOf(approvalSettings(settings).mode);
  const firewallRank = (settings: Partial<McpierConfig['settings']>) =>
    FIREWALL_MODES.indexOf(firewallSettings(settings).mode);
  if (approvalRank(restored) < approvalRank(current)) {
    kept.approvals = current.approvals ?? { mode: approvalSettings(current).mode };
  }
  if (firewallRank(restored) < firewallRank(current)) {
    kept.firewall = current.firewall ?? { mode: firewallSettings(current).mode };
  }
  return kept;
}
export class BackupService {
  private readonly home: () => string;
  private readonly now: () => Date;

  constructor(private readonly options: BackupServiceOptions) {
    this.home = options.home ?? homedir;
    this.now = options.now ?? (() => new Date());
  }

  // ---- Export

  async export(request: BackupExportRequest = {}): Promise<BackupFile> {
    const config = this.options.config.config;
    const known = new Set(config.servers.map((server) => server.name));
    for (const name of request.servers ?? []) {
      if (!known.has(name)) throw new InvalidRequestError(`No server named "${name}".`);
    }
    const chosen = request.servers ? new Set(request.servers) : undefined;
    const servers = config.servers.filter((server) => !chosen || chosen.has(server.name));
    const names = new Set(servers.map((server) => server.name));
    const profiles: BackupProfile[] = this.options.config.profiles
      .map((profile) => ({
        name: profile.name,
        ...(profile.description ? { description: profile.description } : {}),
        servers: profile.servers.filter((server) => names.has(server)),
        ...accountRules(profile.accounts, (server) => (names.has(server) ? server : undefined)),
      }))
      // A profile goes along when it lists a chosen server (or when every server goes).
      .filter((profile) => !chosen || profile.servers.length > 0);

    // Left out on request: not even read. The entries name them, so a restore says which are missing.
    const used =
      request.secrets === false
        ? []
        : [...new Set(servers.flatMap((server) => referencedSecretNames(server)))].sort();
    const values: Record<string, string> = {};
    const missing: string[] = [];
    for (const name of used) {
      const value = await this.options.secrets.get(name);
      if (value === undefined) missing.push(name);
      else values[name] = value;
    }
    const passphrase = request.passphrase ?? '';
    if (Object.keys(values).length > 0) {
      if (!passphrase) {
        throw new InvalidRequestError(
          `These servers use secrets (${Object.keys(values).join(', ')}). Choose a passphrase to encrypt them in the backup.`,
        );
      }
      if (passphrase.length < BACKUP_PASSPHRASE_MIN_LENGTH) {
        throw new InvalidRequestError(
          `The passphrase must be at least ${BACKUP_PASSPHRASE_MIN_LENGTH} characters long.`,
        );
      }
    }
    const skills = this.skillsFor(chosen ? names : undefined, request.skills ?? !chosen);
    const file: BackupFile = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      createdAt: this.now().toISOString(),
      mcpierVersion: this.options.version,
      home: this.home(),
      servers: servers.map((server) => structuredClone(server) as unknown as Record<string, unknown>),
      profiles,
      ...(request.settings ? { settings: structuredClone(config.settings) as Record<string, unknown> } : {}),
      ...(Object.keys(values).length > 0 ? { secrets: await encryptSecrets(values, passphrase) } : {}),
      ...(missing.length > 0 ? { missingSecrets: missing } : {}),
      ...(skills.length > 0 ? { skills } : {}),
    };
    this.options.logger.info(
      {
        servers: servers.length,
        profiles: profiles.length,
        secrets: Object.keys(values).length,
        settings: Boolean(request.settings),
      },
      'Backup made',
    );
    return file;
  }

  /** The owner's skills with their files: those of the chosen servers, and with `others` those of none. */
  private skillsFor(servers: ReadonlySet<string> | undefined, others: boolean): BackupSkill[] {
    return (this.options.config.config.skills ?? []).flatMap((entry) => {
      if (entry.server === undefined ? !others : servers && !servers.has(entry.server)) return [];
      const files = this.options.ownSkills?.filesOf(entry.name);
      if (!files) return [];
      return [
        {
          entry: structuredClone(entry) as Record<string, unknown>,
          files: Object.fromEntries([...files].map(([path, data]) => [path, data.toString('base64')])),
        },
      ];
    });
  }

  /** Reads the skills of a backup and checks them like ones that are added. */
  private async planSkills(backup: BackupFile): Promise<PlannedSkill[]> {
    const given = Array.isArray(backup.skills) ? backup.skills : [];
    const here = new Set((this.options.config.config.skills ?? []).map(({ name }) => name));
    const planned: PlannedSkill[] = [];
    for (const [index, skill] of given.entries()) {
      const parsed = OwnSkillSchema.safeParse(skill?.entry);
      const name = parsed.success ? parsed.data.name : `skills[${index}]`;
      const exists = here.has(name);
      const refuse = (problem: string) =>
        planned.push({ preview: { name, description: '', exists, same: false, problem } });
      if (!parsed.success || !skill.files || typeof skill.files !== 'object') {
        refuse('it is damaged');
        continue;
      }
      try {
        const files: SkillFiles = new Map(
          Object.entries(skill.files).map(([path, data]) => [path, Buffer.from(String(data), 'base64')]),
        );
        const checked = await checkSkill(files);
        if (checked.skill.name !== name) throw new Error(`its SKILL.md names it "${checked.skill.name}"`);
        const [finding] = checked.findings;
        planned.push({
          entry: parsed.data,
          checked,
          preview: {
            name,
            description: checked.skill.description,
            exists,
            same: exists && this.options.ownSkills?.digestOf(name) === checked.digest,
            ...(finding ? { finding } : {}),
          },
        });
      } catch (error) {
        refuse((error as Error).message);
      }
    }
    return planned;
  }

  // ---- Preview and restore

  private check(backup: unknown): BackupFile {
    const problem = backupFileProblem(backup);
    if (problem) throw new InvalidRequestError(problem);
    return backup as BackupFile;
  }

  private async open(
    request: BackupPreviewRequest,
  ): Promise<{ backup: BackupFile; values: Record<string, string> }> {
    const backup = this.check(request.backup);
    if (!backup.secrets) return { backup, values: {} };
    if (!request.passphrase) {
      throw new InvalidRequestError('This backup holds secret values: give its passphrase to open it.');
    }
    try {
      return { backup, values: await decryptSecrets(backup.secrets, request.passphrase) };
    } catch (error) {
      if (error instanceof BackupPassphraseError) throw new InvalidRequestError(error.message);
      throw error;
    }
  }

  private get onLinux(): boolean {
    return (this.options.system ?? getPlatform().system) === 'linux';
  }

  private foreignPaths(entry: Record<string, unknown>): Pick<BackupPreviewServer, 'foreignPaths'> {
    if (!this.onLinux || entry.transport !== 'stdio') return {};
    const args = Array.isArray(entry.args) ? (entry.args as unknown[]) : [];
    const foreignPaths = windowsPaths([
      ['command', entry.command],
      ...args.map((arg, index): [string, unknown] => [`args[${index}]`, arg]),
      ['cwd', entry.cwd],
    ]);
    return foreignPaths.length > 0 ? { foreignPaths } : {};
  }

  private plan(backup: BackupFile, config: McpierConfig): Planned[] {
    const here = new Set(config.servers.map((server) => server.name));
    const taken = new Set([...here, ...backup.servers.map((server) => String(server.name ?? ''))]);
    const home = this.home();
    const extraPath = config.settings.extraPath;
    return backup.servers.map((raw, index) => {
      const name = typeof raw.name === 'string' ? raw.name : `servers[${index}]`;
      const { entry, paths } = moveEntryPaths(raw, backup.home, home);
      const parsed = ServerEntrySchema.safeParse(entry);
      const problem = parsed.success
        ? undefined
        : parsed.error.issues
            .map((issue) => `${formatConfigPath(issue.path) || 'entry'}: ${issue.message}`)
            .join('; ');
      const renameTo = withSuffix(name, taken);
      taken.add(renameTo);
      const valid = parsed.success ? parsed.data : undefined;
      let commandMissing: string | undefined;
      if (valid?.transport === 'stdio') {
        const env = Object.fromEntries(
          Object.entries(valid.env).filter(([, value]) => !isSecretRef(value, 'env')),
        );
        if (!this.options.findCommand(valid.command, extraPath, env)) commandMissing = valid.command;
      }
      return {
        entry,
        preview: {
          name,
          transport: entry.transport === 'http' ? 'http' : 'stdio',
          summary: summary(entry),
          exists: here.has(name),
          renameTo,
          paths,
          ...(commandMissing ? { commandMissing } : {}),
          ...this.foreignPaths(entry),
          secrets: valid ? referencedSecretNames(valid) : [],
          // Any connection that signs in with OAuth (change 022: an account may, on a header server).
          oauth: valid
            ? accountNames(valid).some((account) => accountAuth(valid, account) === 'oauth')
            : false,
          ...(problem ? { problem } : {}),
        },
      };
    });
  }

  async preview(request: BackupPreviewRequest): Promise<BackupPreview> {
    const { backup, values } = await this.open(request);
    const config = this.options.config.config;
    const stored = new Set(await this.options.secrets.listNames());
    const planned = this.plan(backup, config);
    const usedBy = new Map<string, string[]>();
    for (const { preview } of planned) {
      for (const secret of preview.secrets) usedBy.set(secret, [...(usedBy.get(secret) ?? []), preview.name]);
    }
    const existingProfiles = new Set(this.options.config.profiles.map((profile) => profile.name));
    const home = this.home();
    const { settings, paths: settingsPaths } = this.settingsPaths(backup, home);
    const extraPath = Array.isArray(settings?.extraPath) ? (settings.extraPath as unknown[]) : [];
    const skills = (await this.planSkills(backup)).map(({ preview }) => preview);
    const foreignSettingsPaths = this.onLinux
      ? windowsPaths(extraPath.map((path, index) => [`settings.extraPath[${index}]`, path]))
      : [];
    return {
      createdAt: backup.createdAt,
      mcpierVersion: backup.mcpierVersion,
      servers: planned.map((item) => item.preview),
      secrets: [...usedBy.entries()]
        .map(([name, servers]) => ({
          name,
          exists: stored.has(name),
          included: name in values,
          usedBy: servers,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      profiles: (backup.profiles ?? []).map((profile) => ({
        name: profile.name,
        exists: existingProfiles.has(profile.name),
        servers: profile.servers,
      })),
      ...(skills.length > 0 ? { skills } : {}),
      settings: backup.settings !== undefined,
      ...(backup.home && !same(backup.home, home) ? { home: { from: backup.home, to: home } } : {}),
      settingsPaths,
      ...(foreignSettingsPaths.length > 0 ? { foreignSettingsPaths } : {}),
      ...this.metaTexts(backup, config.settings),
    };
  }

  /** The texts for the model that differ here from the backup's, which replace the whole set. */
  private metaTexts(backup: BackupFile, here: McpierConfig['settings']): Pick<BackupPreview, 'metaTexts'> {
    if (backup.settings?.metaDescriptions === undefined) return {};
    // Nothing has checked the settings of a backup yet; the restore refuses a value like this one.
    const parsed = MetaDescriptionsSchema.safeParse(backup.settings.metaDescriptions);
    if (!parsed.success) return {};
    return {
      metaTexts: META_TEXT_NAMES.flatMap((name) => {
        const text = parsed.data[name];
        if (text === here.metaDescriptions?.[name]) return [];
        return [{ name, ...(text !== undefined ? { text } : {}) }];
      }),
    };
  }

  private settingsPaths(
    backup: BackupFile,
    home: string,
  ): { settings?: Record<string, unknown>; paths: BackupPathChange[] } {
    if (!backup.settings) return { paths: [] };
    const settings = structuredClone(backup.settings);
    const paths: BackupPathChange[] = [];
    if (backup.home && !same(backup.home, home) && Array.isArray(settings.extraPath)) {
      const list = settings.extraPath as unknown[];
      list.forEach((value, index) => {
        if (typeof value !== 'string') return;
        const next = movePath(value, backup.home!, home);
        if (next !== undefined && next !== value) {
          paths.push({ field: `settings.extraPath[${index}]`, from: value, to: next });
          list[index] = next;
        }
      });
    }
    return { settings, paths };
  }

  async restore(request: BackupRestoreRequest): Promise<BackupRestoreResponse> {
    const { backup, values } = await this.open(request);
    const config = this.options.config.config;
    const stored = new Set(await this.options.secrets.listNames());
    const planned = this.plan(backup, config);
    const choices = request.servers ?? {};
    for (const name of Object.keys(choices)) {
      if (!planned.some((item) => item.preview.name === name)) {
        throw new InvalidRequestError(`The backup has no server named "${name}".`);
      }
    }

    // Decide every server first, so nothing is written when one choice cannot be done.
    const decided: { item: Planned; choice: RestoreServerChoice; to: string }[] = [];
    for (const item of planned) {
      const { name, exists, renameTo, problem } = item.preview;
      const choice = choices[name] ?? (exists ? 'skip' : 'add');
      if (!['add', 'skip', 'replace', 'rename'].includes(choice)) {
        throw new InvalidRequestError(
          `"${choice}" is not a choice for "${name}": add, skip, replace or rename.`,
        );
      }
      if (choice === 'skip') {
        decided.push({ item, choice, to: name });
        continue;
      }
      if (problem) throw new InvalidRequestError(`"${name}" cannot be restored: ${problem}`);
      const nameProblem = slugProblem(name);
      if (nameProblem) throw new InvalidRequestError(`"${name}" cannot be a server name: it ${nameProblem}.`);
      if (choice === 'add' && exists) {
        throw new InvalidRequestError(
          `A server named "${name}" is already here: skip it, replace it or keep both.`,
        );
      }
      if (choice === 'replace' && !exists) {
        decided.push({ item, choice: 'add', to: name });
        continue;
      }
      decided.push({ item, choice, to: choice === 'rename' ? renameTo : name });
    }
    const restoring = decided.filter((entry) => entry.choice !== 'skip');
    const skillChoices = request.skills ?? {};
    const plannedSkills = await this.planSkills(backup);
    for (const [name, choice] of Object.entries(skillChoices)) {
      if (!plannedSkills.some(({ preview }) => preview.name === name))
        throw new InvalidRequestError(`The backup has no skill named "${name}".`);
      if (choice !== 'keep' && choice !== 'replace')
        throw new InvalidRequestError(
          `"${String(choice)}" is not a choice for the skill "${name}": keep or replace.`,
        );
    }
    // One that is damaged is left out, as its preview said; the rest goes on.
    const skillsKept = plannedSkills
      .filter(({ preview }) => preview.exists && skillChoices[preview.name] !== 'replace')
      .map(({ preview }) => preview.name);
    const skills = plannedSkills.flatMap(({ entry, checked, preview }) =>
      entry && checked && !skillsKept.includes(preview.name) ? [{ entry, checked }] : [],
    );

    // Secrets the restored servers use: stored first, so the servers find them when they start.
    const secretChoices = request.secrets ?? {};
    const needed = [...new Set(restoring.flatMap((entry) => entry.item.preview.secrets))].sort();
    const secretsStored: string[] = [];
    const secretsKept: string[] = [];
    const secretsMissing: string[] = [];
    const overwritten: string[] = [];
    /** What each stored secret held before (undefined: it did not exist), to put back on failure. */
    const before = new Map<string, string | undefined>();
    for (const name of needed) {
      const value = values[name];
      if (value === undefined) {
        if (!stored.has(name)) secretsMissing.push(name);
        continue;
      }
      if (stored.has(name) && (secretChoices[name] ?? 'keep') === 'keep') {
        secretsKept.push(name);
        continue;
      }
      before.set(name, stored.has(name) ? await this.options.secrets.get(name) : undefined);
      await this.options.secrets.set(name, value);
      secretsStored.push(name);
      if (stored.has(name)) overwritten.push(name);
    }

    // One config save: the servers, the profiles that list them, and the settings if asked.
    const renamed = new Map(
      restoring
        .filter((entry) => entry.choice === 'rename')
        .map((entry) => [entry.item.preview.name, entry.to]),
    );
    const finalName = (name: string) => renamed.get(name) ?? name;
    const restoredNames = new Set(restoring.map((entry) => entry.to));
    const profilesCreated: string[] = [];
    const profilesUpdated: string[] = [];
    const { settings } = this.settingsPaths(backup, this.home());
    const saveAll = async () => {
      const undoSkills = this.options.ownSkills?.putAll(skills.map(({ checked }) => checked));
      try {
        await this.options.config.update((draft) => {
          for (const { item, choice, to } of restoring) {
            const entry = { ...item.entry, name: to } as unknown as ServerEntry;
            const index = draft.servers.findIndex((server) => server.name === to);
            if (choice === 'replace' && index !== -1) draft.servers[index] = entry;
            else draft.servers.push(entry);
          }
          const serverNames = draft.servers.map((server) => server.name);
          const raw = Array.isArray(draft.profiles) ? [...(draft.profiles as unknown[])] : [];
          const existing = resolveProfiles(raw, serverNames).profiles;
          for (const profile of backup.profiles ?? []) {
            // A name the config would refuse is left out, not stored as a broken profile (TR-015).
            if (profileNameProblem(profile.name)) {
              this.options.logger.warn(
                { profile: profile.name },
                'Backup profile with an unusable name left out',
              );
              continue;
            }
            // A profile lists the servers it had that are restored here (or kept under their name).
            const servers = profile.servers
              .map((server) => finalName(server))
              .filter((server) => restoredNames.has(server) || serverNames.includes(server));
            const known = existing.find((entry) => entry.name === profile.name);
            if (known) {
              const added = servers.filter((server) => !known.servers.includes(server));
              if (added.length === 0) continue;
              const index = raw.findIndex(
                (entry) =>
                  typeof entry === 'object' &&
                  entry !== null &&
                  (entry as { name?: unknown }).name === profile.name,
              );
              // The servers it gains bring their account limits; the rules it has stay.
              const gained = accountRules(profile.accounts, (server) =>
                added.includes(finalName(server)) ? finalName(server) : undefined,
              );
              raw[index] = {
                ...(raw[index] as object),
                servers: [...known.servers, ...added],
                ...(gained.accounts ? { accounts: { ...gained.accounts, ...known.accounts } } : {}),
              };
              profilesUpdated.push(profile.name);
            } else {
              raw.push({
                name: profile.name,
                ...(profile.description ? { description: profile.description } : {}),
                servers,
                ...accountRules(profile.accounts, (server) =>
                  servers.includes(finalName(server)) ? finalName(server) : undefined,
                ),
              });
              profilesCreated.push(profile.name);
            }
          }
          if (raw.length > 0 || draft.profiles !== undefined) draft.profiles = raw;
          for (const { entry } of skills) {
            // What the owner accepted elsewhere counts there: here they see a finding again.
            const { accepted: _accepted, ...kept } = entry;
            const restored: OwnSkillEntry = {
              ...kept,
              ...(kept.server !== undefined ? { server: finalName(kept.server) } : {}),
            };
            const list = (draft.skills ??= []);
            const index = list.findIndex(({ name }) => name === entry.name);
            if (index === -1) list.push(restored);
            else list[index] = restored;
          }
          if (request.settings && settings) {
            // The port stays this computer's: changing it here would cut the dashboard off.
            draft.settings = {
              ...draft.settings,
              ...settings,
              port: draft.settings.port,
              // A restore never weakens this computer's approvals or firewall unseen (TR-015).
              ...keepStricter(draft.settings, settings as Partial<McpierConfig['settings']>),
            } as McpierConfig['settings'];
          }
        });
      } catch (error) {
        undoSkills?.();
        throw error;
      }
    };
    try {
      await (this.options.ownSkills ? this.options.ownSkills.exclusive(saveAll) : saveAll());
    } catch (error) {
      // The config was not saved: the secrets go back to what they were, so a failed restore
      // changes nothing.
      for (const [name, value] of before) {
        if (value === undefined) await this.options.secrets.delete(name).catch(() => false);
        else await this.options.secrets.set(name, value).catch(() => {});
      }
      throw error;
    }

    const restarted: string[] = [];
    for (const name of overwritten) {
      for (const server of await this.options.restartReferencing(name)) {
        if (!restoredNames.has(server) && !restarted.includes(server)) restarted.push(server);
      }
    }
    if (skills.length > 0) this.options.ownSkills?.changed();
    const result: BackupRestoreResponse = {
      added: restoring.filter((entry) => entry.choice === 'add').map((entry) => entry.to),
      replaced: restoring.filter((entry) => entry.choice === 'replace').map((entry) => entry.to),
      renamed: restoring
        .filter((entry) => entry.choice === 'rename')
        .map((entry) => ({ from: entry.item.preview.name, to: entry.to })),
      skipped: decided.filter((entry) => entry.choice === 'skip').map((entry) => entry.to),
      secretsStored,
      secretsKept,
      secretsMissing,
      profilesCreated,
      profilesUpdated,
      ...(plannedSkills.length > 0
        ? { skillsRestored: skills.map(({ entry }) => entry.name), skillsKept }
        : {}),
      settings: Boolean(request.settings && settings),
      signIn: restoring.filter((entry) => entry.item.preview.oauth).map((entry) => entry.to),
      restarted,
    };
    this.options.logger.info(
      {
        added: result.added.length,
        replaced: result.replaced.length,
        renamed: result.renamed.length,
        skipped: result.skipped.length,
        secrets: secretsStored.length,
        settings: result.settings,
      },
      'Backup restored',
    );
    return result;
  }
}

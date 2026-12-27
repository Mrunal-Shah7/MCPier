// The owner's own skills (change 034): added after a look, kept with their files in the data directory, and
// offered beside the servers' under `@own`. What stands in config.json is where a skill belongs and
// whether it is on; everything it says was written by whoever wrote it, so it is checked like a server's.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_PROFILE,
  firewallSettings,
  OWN_SKILLS,
  skillId,
  skillSourceUrl,
  type ChangeWarning,
  type McpierConfig,
  type OwnSkillEntry,
  type OwnSkillHidden,
  type OwnSkillInfo,
  type OwnSkillSource,
  type OwnSkillsResponse,
  type SkillChangeRequest,
  type SkillCheckResponse,
  type SkillFinding,
  type SkillPreview,
  type SkillPreviewRequest,
  type SkillPreviewResponse,
  type SkillSaveRequest,
  type SkillState,
} from '@mcpier/shared';
import type { ConfigService } from '../config-service.js';
import type { Logger } from '../logger.js';
import { ConflictError, InvalidRequestError, NotFoundError } from '../manager/errors.js';
import { textOf, type SkillFileContent } from '../manager/runtime.js';
import type { FileSecurity } from '../platform/index.js';
import { SKILL_MANIFEST, skillFile, type ListedSkill, type SkillListFile } from './entries.js';
import type { GitHubSkills } from './github.js';
import { asSkillFolder, checkSkill, type CheckedSkill, type SkillFiles } from './own-files.js';
import { OwnSkillStore } from './own-store.js';

export const SKILL_PREVIEW_TTL_MS = 10 * 60_000;
const MAX_PREVIEWS = 10;
export const SKILL_CHECK_INTERVAL_MS = 24 * 60 * 60_000;

/** What is known of a skill whose files are here. */
interface Known {
  skill: ListedSkill;
  digest: string;
  findings: SkillFinding[];
}

/** One of the owner's skills that a client may have. */
export interface OwnOffered {
  skill: ListedSkill;
  server?: string;
  source?: OwnSkillSource;
}

interface Pending {
  checked: CheckedSkill;
  source?: OwnSkillSource;
  expires: number;
}

const digestOfBytes = (data: Buffer | string): string =>
  `sha256:${createHash('sha256').update(data).digest('hex')}`;

interface CheckState {
  checkedAt?: string;
  /** By skill: the newer commit that was found. */
  newer: Record<string, string>;
}

/** What the owner accepts: these findings in these files. Another text or another rule needs a new yes. */
const acceptance = ({ digest, findings }: Pick<Known, 'digest' | 'findings'>): string =>
  digestOfBytes(
    JSON.stringify([digest, findings.map(({ file, warning }) => [file, [...warning.rules].sort()])]),
  );

export interface OwnSkillsOptions {
  config: ConfigService;
  /** Where the files are. */
  dir: string;
  /** Where the last look for newer versions is kept. */
  stateFile: string;
  security: Pick<FileSecurity, 'replaceFile'>;
  github: GitHubSkills;
  logger: Logger;
  now?: () => number;
}

export class OwnSkills {
  private readonly store: OwnSkillStore;
  private readonly known = new Map<string, Known>();
  private readonly previews = new Map<string, Pending>();
  private readonly now: () => number;
  private state: CheckState;
  private timer: NodeJS.Timeout | undefined;
  /** Changes one after the other: a skill's files and its entry are two writes that belong together. */
  private turn: Promise<unknown> = Promise.resolve();
  /** Something the dashboard shows changed. */
  onChange: () => void = () => {};

  private constructor(private readonly options: OwnSkillsOptions) {
    this.store = new OwnSkillStore(options.dir, options.security);
    this.now = options.now ?? Date.now;
    this.state = { newer: {} };
    try {
      const read = JSON.parse(readFileSync(options.stateFile, 'utf8')) as CheckState;
      if (read && typeof read.newer === 'object' && read.newer !== null) this.state = read;
    } catch {
      /* The first look makes it. */
    }
  }

  static async load(options: OwnSkillsOptions): Promise<OwnSkills> {
    const own = new OwnSkills(options);
    for (const { name } of own.entries()) await own.readIn(name);
    return own;
  }

  /** Runs `change` when every one before it is through. */
  exclusive<T>(change: () => Promise<T>): Promise<T> {
    const mine = this.turn.then(change);
    this.turn = mine.catch(() => {});
    return mine;
  }

  private entries(): readonly OwnSkillEntry[] {
    return this.options.config.config.skills ?? [];
  }

  private entry(name: string): OwnSkillEntry {
    const found = this.entries().find((entry) => entry.name === name);
    if (!found) throw new NotFoundError(`You have no skill named "${name}".`);
    return found;
  }

  /** Reads a skill's files and checks them again: the rules may be newer than the skill. */
  private async readIn(name: string): Promise<void> {
    this.known.delete(name);
    const files = this.store.load(name);
    if (!files)
      return void this.options.logger.warn({ skill: name }, 'The files of an own skill are missing');
    try {
      const { skill, digest, findings } = await checkSkill(files);
      if (skill.name === name) this.known.set(name, { skill, digest, findings });
    } catch (error) {
      this.options.logger.warn(
        { skill: name, reason: (error as Error).message },
        'An own skill cannot be used',
      );
    }
  }

  // ---- what is on offer

  private reads(): boolean {
    return firewallSettings(this.options.config.config.settings).mode !== 'off';
  }

  private stateOf(entry: OwnSkillEntry, known: Known | undefined): SkillState {
    if (entry.on === false) return 'off_by_owner';
    return known && known.findings.length > 0 && entry.accepted !== acceptance(known) && this.reads()
      ? 'off_by_firewall'
      : 'on';
  }

  private hidden(entry: OwnSkillEntry, known: Known | undefined): OwnSkillHidden | undefined {
    if (!known) return 'files_missing';
    if (entry.server !== undefined) {
      const server = this.options.config.config.servers.find(({ name }) => name === entry.server);
      return !server ? 'server_missing' : server.enabled ? undefined : 'server_disabled';
    }
    if (!entry.profiles) return undefined;
    const names = new Set([DEFAULT_PROFILE, ...this.options.config.profiles.map(({ name }) => name)]);
    return entry.profiles.some((name) => names.has(name)) ? undefined : 'no_profile';
  }

  /** The skills for a client on this profile, by name. `servers`: the enabled ones the profile has. */
  offered(profile: string = DEFAULT_PROFILE, servers: ReadonlySet<string>): OwnOffered[] {
    return this.entries()
      .flatMap((entry): OwnOffered[] => {
        const known = this.known.get(entry.name);
        if (!known || this.stateOf(entry, known) !== 'on') return [];
        if (!this.reaches(entry.name, profile, servers)) return [];
        return [
          {
            skill: known.skill,
            ...(entry.server !== undefined ? { server: entry.server } : {}),
            ...(entry.source ? { source: entry.source } : {}),
          },
        ];
      })
      .sort((a, b) => a.skill.name.localeCompare(b.skill.name));
  }

  /** Whether a skill belongs to what this profile has, on or not. */
  reaches(name: string, profile: string = DEFAULT_PROFILE, servers: ReadonlySet<string>): boolean {
    const entry = this.entries().find((each) => each.name === name);
    if (!entry) return false;
    return entry.server !== undefined
      ? servers.has(entry.server)
      : (entry.profiles?.includes(profile) ?? true);
  }

  get any(): boolean {
    return this.known.size > 0;
  }

  /** Why the owner's switch or the firewall keeps a skill back, whatever the profile. */
  refusal(
    name: string,
  ): { why: 'off' } | { why: 'firewall'; warning: ChangeWarning; file: string } | undefined {
    const entry = this.entries().find((each) => each.name === name);
    const known = this.known.get(name);
    if (!entry || !known) return undefined;
    const state = this.stateOf(entry, known);
    if (state === 'off_by_owner') return { why: 'off' };
    const [first] = known.findings;
    return state === 'off_by_firewall' && first ? { why: 'firewall', ...first } : undefined;
  }

  /** One file; undefined when the skill or the file is not there. */
  file(
    name: string,
    path: string = SKILL_MANIFEST,
  ): { skill: ListedSkill; file: SkillListFile; content: SkillFileContent } | undefined {
    const skill = this.known.get(name)?.skill;
    const file = skill && skillFile(skill, path);
    const bytes = file && this.store.load(name)?.get(file.path);
    if (!skill || !file || !bytes) return undefined;
    if (digestOfBytes(bytes) !== file.digest) {
      this.options.logger.warn({ skill: name, file: path }, 'A file of an own skill is not the one checked');
      return undefined;
    }
    const text = textOf(bytes);
    return {
      skill,
      file,
      content: { bytes, asText: text !== undefined, ...(text !== undefined ? { text } : {}) },
    };
  }

  listedSkill(name: string): ListedSkill | undefined {
    return this.known.get(name)?.skill;
  }

  findingIn(name: string, path: string): ChangeWarning | undefined {
    return this.reads()
      ? this.known.get(name)?.findings.find(({ file }) => file === path)?.warning
      : undefined;
  }

  // ---- what the owner sees

  info(): OwnSkillsResponse {
    return {
      skills: this.entries()
        .map((entry): OwnSkillInfo => {
          const known = this.known.get(entry.name);
          const hidden = this.hidden(entry, known);
          const [finding] = this.reads() ? (known?.findings ?? []) : [];
          return {
            id: skillId(OWN_SKILLS, entry.name),
            name: entry.name,
            description: known?.skill.description ?? '',
            state: this.stateOf(entry, known),
            ...(hidden ? { hidden } : {}),
            ...(finding ? { finding } : {}),
            files: (known?.skill.files ?? []).map(({ path, size, digest }) => ({ path, size, digest })),
            ...(entry.server !== undefined ? { server: entry.server } : {}),
            ...(entry.profiles ? { profiles: [...entry.profiles] } : {}),
            ...(entry.source ? { source: { ...entry.source, url: skillSourceUrl(entry.source) } } : {}),
            ...(entry.addedAt ? { addedAt: entry.addedAt } : {}),
            ...(this.isNewer(entry) ? { newer: true } : {}),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
      ...(this.state.checkedAt ? { checkedAt: this.state.checkedAt } : {}),
    };
  }

  one(name: string): OwnSkillInfo {
    this.entry(name);
    return this.info().skills.find((skill) => skill.name === name)!;
  }

  // ---- adding

  async preview(request: SkillPreviewRequest): Promise<SkillPreviewResponse> {
    let files: SkillFiles;
    let source: OwnSkillSource | undefined;
    let ignored: string[] = [];
    let update: string | undefined;
    if ('files' in request) {
      const given: SkillFiles = new Map(
        request.files.map(({ path, data }) => [path, Buffer.from(data, 'base64')]),
      );
      ({ files, ignored } = asSkillFolder(given));
    } else {
      if ('update' in request) {
        const from = this.entry(request.update).source;
        if (!from)
          throw new InvalidRequestError(
            `"${request.update}" did not come from GitHub. Add it again to change it.`,
          );
        update = request.update;
        ({ files, source } = await this.options.github.fetchNewest(from));
      } else {
        const found = await this.options.github.fetch(request.url);
        if ('choices' in found) return found;
        ({ files, source } = found);
      }
    }
    const checked = await checkSkill(files);
    const { skill, findings } = checked;
    if (update !== undefined && skill.name !== update)
      throw new InvalidRequestError(
        `The skill is called "${skill.name}" there now, not "${update}". Add it as a new one, and remove the old one if you no longer want it.`,
      );
    this.sweep();
    while (this.previews.size >= MAX_PREVIEWS) this.previews.delete(this.previews.keys().next().value!);
    const previewId = randomBytes(12).toString('base64url');
    const expires = this.now() + SKILL_PREVIEW_TTL_MS;
    this.previews.set(previewId, { checked, expires, ...(source ? { source } : {}) });
    const replaces = this.difference(skill);
    return {
      previewId,
      expiresAt: new Date(expires).toISOString(),
      name: skill.name,
      description: skill.description,
      files: skill.files.map(({ path, size }) => ({ path, size })),
      text: textOf(files.get(SKILL_MANIFEST)!) ?? '',
      findings,
      ...(source ? { source: { ...source, url: skillSourceUrl(source) } } : {}),
      ...(replaces ? { replaces } : {}),
      ignored,
    } satisfies SkillPreview;
  }

  private sweep(): void {
    for (const [id, { expires }] of this.previews) if (expires <= this.now()) this.previews.delete(id);
  }

  /** How the files differ from the ones of this name that are here. */
  private difference(skill: ListedSkill): SkillPreview['replaces'] {
    if (!this.entries().some(({ name }) => name === skill.name)) return undefined;
    const before = new Map(
      (this.known.get(skill.name)?.skill.files ?? []).map((file) => [file.path, file.digest]),
    );
    const after = new Map(skill.files.map((file) => [file.path, file.digest]));
    return {
      added: [...after.keys()].filter((path) => !before.has(path)),
      changed: [...after]
        .filter(([path, digest]) => before.has(path) && before.get(path) !== digest)
        .map(([path]) => path),
      removed: [...before.keys()].filter((path) => !after.has(path)),
    };
  }

  /** Puts `server` and `profiles` of a request into an entry, checked. */
  private place(
    entry: OwnSkillEntry,
    request: SkillSaveRequest | SkillChangeRequest,
    config: McpierConfig,
  ): void {
    const { server, profiles } = request;
    if (server) {
      if (!config.servers.some(({ name }) => name === server))
        throw new InvalidRequestError(`There is no server named "${server}".`);
      if (profiles?.length)
        throw new InvalidRequestError(
          'A skill of a server is in the profiles that have the server: name no profiles.',
        );
      entry.server = server;
      delete entry.profiles;
    } else if (server === null) delete entry.server;
    if (profiles === null) delete entry.profiles;
    else if (profiles && !server) {
      if (entry.server !== undefined)
        throw new InvalidRequestError(
          'A skill of a server is in the profiles that have the server. Take the server away first.',
        );
      const names = new Set([DEFAULT_PROFILE, ...this.options.config.profiles.map(({ name }) => name)]);
      const unknown = profiles.find((name) => !names.has(name));
      if (unknown !== undefined) throw new InvalidRequestError(`There is no profile named "${unknown}".`);
      entry.profiles = [...new Set(profiles)];
    }
  }

  save(request: SkillSaveRequest): Promise<OwnSkillInfo> {
    return this.exclusive(() => this.saveNow(request));
  }

  private async saveNow(request: SkillSaveRequest): Promise<OwnSkillInfo> {
    this.sweep();
    const pending = this.previews.get(request.previewId);
    if (!pending)
      throw new ConflictError(
        'This preview has expired (previews last 10 minutes). Look at the skill again.',
        'preview_expired',
      );
    const { checked, source } = pending;
    const { name } = checked.skill;
    if (checked.findings.length > 0 && request.acceptFindings !== true)
      throw new ConflictError(
        `The firewall found something in "${name}". Read it, and confirm that you want it all the same.`,
        'findings',
      );
    const before = this.store.load(name);
    this.store.save(name, checked.files);
    try {
      await this.options.config.update((draft) => {
        const skills = (draft.skills ??= []);
        const old = skills.find((entry) => entry.name === name);
        const entry: OwnSkillEntry = old ?? { name };
        this.place(entry, request, draft);
        if (source) entry.source = source;
        else delete entry.source;
        if (checked.findings.length > 0) entry.accepted = acceptance(checked);
        else delete entry.accepted;
        entry.addedAt = new Date(this.now()).toISOString();
        if (!old) skills.push(entry);
      });
    } catch (error) {
      if (before) this.store.save(name, before);
      else this.store.remove(name);
      throw error;
    }
    this.previews.delete(request.previewId);
    this.known.set(name, { skill: checked.skill, digest: checked.digest, findings: checked.findings });
    this.forgetNewer(name);
    this.options.logger.info(
      { skill: name, files: checked.files.size, from: source ? 'github' : 'files' },
      'Own skill saved',
    );
    this.onChange();
    return this.one(name);
  }

  change(name: string, request: SkillChangeRequest): Promise<OwnSkillInfo> {
    return this.exclusive(() => this.changeNow(name, request));
  }

  private async changeNow(name: string, request: SkillChangeRequest): Promise<OwnSkillInfo> {
    this.entry(name);
    const known = this.known.get(name);
    await this.options.config.update((draft) => {
      const entry = draft.skills?.find((each) => each.name === name);
      if (!entry) throw new NotFoundError(`You have no skill named "${name}".`);
      this.place(entry, request, draft);
      if (request.on === false) entry.on = false;
      else if (request.on) {
        delete entry.on;
        // The owner has seen what was found in it.
        if (known && known.findings.length > 0) entry.accepted = acceptance(known);
      }
    });
    this.onChange();
    return this.one(name);
  }

  remove(name: string): Promise<void> {
    return this.exclusive(() => this.removeNow(name));
  }

  private async removeNow(name: string): Promise<void> {
    this.entry(name);
    await this.options.config.update((draft) => {
      draft.skills = (draft.skills ?? []).filter((entry) => entry.name !== name);
      if (draft.skills.length === 0) delete draft.skills;
    });
    this.known.delete(name);
    this.store.remove(name);
    this.forgetNewer(name);
    this.options.logger.info({ skill: name }, 'Own skill removed');
    this.onChange();
  }

  /** A profile was deleted: it leaves the lists. One left empty means no profile, not every one. */
  static withoutProfile(draft: McpierConfig, profile: string): void {
    for (const entry of draft.skills ?? [])
      if (entry.profiles) entry.profiles = entry.profiles.filter((name) => name !== profile);
  }

  /** config.json changed, perhaps by hand: skills that are new there are read, gone ones forgotten. */
  async settingsApplied(): Promise<void> {
    const names = new Set(this.entries().map(({ name }) => name));
    let changed = false;
    for (const name of [...this.known.keys()])
      if (!names.has(name)) changed = this.known.delete(name) || changed;
    for (const name of names) {
      if (this.known.has(name)) continue;
      await this.readIn(name);
      changed ||= this.known.has(name);
    }
    if (changed) this.onChange();
  }

  // ---- backup

  /** The files of a skill for a backup. */
  filesOf(name: string): SkillFiles | undefined {
    return this.known.has(name) ? this.store.load(name) : undefined;
  }

  digestOf(name: string): string | undefined {
    return this.known.get(name)?.digest;
  }

  /**
   * Writes the files of a restore, before its entries are in the config; the answer puts back what was. When
   * a write fails, the ones before it are put back at once. Call it, and save the entries, in `exclusive`.
   */
  putAll(all: readonly CheckedSkill[]): () => void {
    const before = all.map(
      ({ skill: { name } }) => [name, this.store.load(name), this.known.get(name)] as const,
    );
    const written: typeof before = [];
    const undo = () => {
      for (const [name, files, known] of written) {
        if (known) this.known.set(name, known);
        else this.known.delete(name);
        try {
          if (files) this.store.save(name, files);
          else this.store.remove(name);
        } catch (error) {
          this.options.logger.error(
            { skill: name, reason: (error as Error).message },
            'The files of an own skill could not be put back',
          );
        }
      }
    };
    try {
      for (const [index, { skill, files, digest, findings }] of all.entries()) {
        this.store.save(skill.name, files);
        written.push(before[index]!);
        this.known.set(skill.name, { skill, digest, findings });
      }
    } catch (error) {
      undo();
      throw error;
    }
    return undo;
  }

  changed(): void {
    this.onChange();
  }

  // ---- newer versions

  private isNewer({ name, source }: OwnSkillEntry): boolean {
    const newer = this.state.newer[name];
    return source !== undefined && newer !== undefined && newer !== source.commit;
  }

  private forgetNewer(name: string): void {
    if (this.state.newer[name] === undefined) return;
    delete this.state.newer[name];
    this.saveState();
  }

  private saveState(): void {
    try {
      this.options.security.replaceFile(
        this.options.stateFile,
        Buffer.from(JSON.stringify(this.state), 'utf8'),
      );
    } catch (error) {
      this.options.logger.warn(
        { reason: (error as Error).message },
        'Could not store when skills were looked for',
      );
    }
  }

  /** Looks on GitHub whether the folder of any skill has a newer commit. A skill of a fixed commit has none. */
  async check(): Promise<SkillCheckResponse> {
    const problems: SkillCheckResponse['problems'] = [];
    let asked = 0;
    let answered = 0;
    for (const { name, source } of this.entries()) {
      if (!source || /^[0-9a-f]{40}$/.test(source.ref ?? '')) continue;
      asked++;
      try {
        const newest = await this.options.github.newest(source);
        answered++;
        if (newest === undefined)
          problems.push({ name, reason: 'It is no longer at the address it came from.' });
        else if (newest === source.commit) delete this.state.newer[name];
        else this.state.newer[name] = newest;
      } catch (error) {
        problems.push({ name, reason: (error as Error).message });
      }
    }
    const names = new Set(this.entries().map(({ name }) => name));
    for (const name of Object.keys(this.state.newer)) if (!names.has(name)) delete this.state.newer[name];
    // Nothing answered (offline): that was no look, and the next one comes within the hour.
    if (answered > 0 || asked === 0) this.state.checkedAt = new Date(this.now()).toISOString();
    this.saveState();
    this.onChange();
    return { ...this.info(), problems };
  }

  /** Once a day, while the update check is on. */
  start(enabled = true): void {
    if (!enabled) return;
    const look = () => {
      const due = Date.parse(this.state.checkedAt ?? '') + SKILL_CHECK_INTERVAL_MS;
      const wanted =
        this.options.config.config.settings.updateCheck !== false &&
        this.entries().some(({ source }) => source);
      if (wanted && !(due > this.now()))
        void this.check().catch((error: unknown) =>
          this.options.logger.warn({ reason: (error as Error).message }, 'Looking for newer skills failed'),
        );
    };
    look();
    this.timer = setInterval(look, 60 * 60_000);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
  }
}

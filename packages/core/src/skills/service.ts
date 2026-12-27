// What of the servers' skills and instructions is on offer, to whom, and why not (change 028). The owner's
// switches are in config.json and read there each time; what the firewall found is kept here. Clients are
// answered only from what this service keeps, and it keeps nothing it has not scanned.
import {
  DEFAULT_ACCOUNT,
  firewallSettings,
  OWN_SKILLS,
  SERVER_INSTRUCTIONS_LIMIT,
  skillId,
  type ChangeWarning,
  type McpierConfig,
  type OwnSkillSource,
  type ServerEntry,
  type ServerSkillsResponse,
  type ServerStatus,
  type SkillFinding,
  type SkillInfo,
  type SkillState,
} from '@mcpier/shared';
import type { Skill } from '../upstream/types.js';
import { CallTimeoutError } from '../upstream/types.js';
import { ConflictError } from '../manager/errors.js';
import type { ServerManager, SkillKeeper } from '../manager/manager.js';
import type { SkillFileContent } from '../manager/runtime.js';
import { scanDefinition } from '../meta/firewall.js';
import { profileView, type ProfileLookup } from '../meta/profiles.js';
import type { SkillStore } from '../store/skill-store.js';
import {
  EMPTY_SKILL_LIST,
  nativeEntry,
  SKILL_MANIFEST,
  skillFile,
  type ListedSkill,
  type SkillList,
  type SkillListFile,
} from './entries.js';
import { SkillFileError, type SkillFileProblem } from './errors.js';
import type { OwnSkills } from './own.js';

/** What Claude Code takes from one server; MCPier is one server to it. */
export const NATIVE_SKILLS_MAX = 100;
export const NATIVE_LIST_MAX_BYTES = 512 * 1024;
/** Findings of skills a server no longer lists that are kept for it, the newest. */
export const MAX_PASSING_FINDINGS = 100;

/** What one connection of a server said last. */
interface Kept {
  list: SkillList;
  instructions?: string;
  instructionsWarning?: ChangeWarning;
}

/** What is said of a skill that the owner added: the server it is for, and where it was taken from. */
export interface OwnSkillOrigin {
  server?: string;
  source?: OwnSkillSource;
}

/** A skill a client may have. */
export interface OfferedSkill {
  /** The server that publishes it, or `@own`. */
  server: string;
  own?: OwnSkillOrigin;
  serverDescription?: string;
  serverStatus: ServerStatus;
  skill: ListedSkill;
}

/** Why a read was not answered with the file. */
export type SkillRefusal = { server?: string; skill?: string; file?: string } & (
  | { why: 'unknown' | 'server_disabled' | 'off' | 'not_ready' | 'timeout' | 'cancelled' }
  /** `now`: this read found it. */
  | { why: 'firewall'; warning: ChangeWarning; now: boolean }
  | { why: 'no_file'; files: string[] }
  | { why: SkillFileProblem }
  | { why: 'failed'; message: string }
);

export interface SkillRead {
  /** The server that publishes it, or `@own`. */
  server: string;
  own?: OwnSkillOrigin;
  skill: ListedSkill;
  file: SkillListFile;
  content: SkillFileContent;
  /** The account that stood in for the server's own, when one did. */
  account?: string;
  /** What the firewall finds in this file. */
  warning?: ChangeWarning;
}

export interface SkillServiceOptions {
  manager: ServerManager;
  config: () => McpierConfig;
  profiles?: ProfileLookup;
  /** The skills the owner added (change 034). */
  own?: OwnSkills;
  /** Without it (no database) everything is kept in memory only. */
  store?: SkillStore;
}

export class SkillService implements SkillKeeper {
  /** By server, then account. */
  private readonly kept = new Map<string, Map<string, Kept>>();
  /** By server, then skill; the oldest first. */
  private readonly findings = new Map<string, Map<string, SkillFinding>>();
  /** The servers whose text the firewall read when the settings were last applied. */
  private scanned = new Set<string>();

  constructor(private readonly options: SkillServiceOptions) {
    const names = options.config().servers.map((entry) => entry.name);
    const stored = options.store?.loadAll(names);
    for (const [server, { list, ...rest }] of stored?.skills ?? [])
      this.kept.set(server, new Map([[DEFAULT_ACCOUNT, { list: list ?? EMPTY_SKILL_LIST, ...rest }]]));
    for (const [server, found] of stored?.findings ?? []) this.findings.set(server, found);
    // Read again at every start: the settings may have changed while MCPier was off.
    this.settingsApplied();
  }

  // ---- settings

  private entry(server: string): ServerEntry | undefined {
    return this.options.config().servers.find((entry) => entry.name === server);
  }

  /** Whether the firewall reads this server's text. */
  private reads(server: string): boolean {
    const { mode, trustedServers } = firewallSettings(this.options.config().settings);
    return mode !== 'off' && !trustedServers.includes(server);
  }

  private offers(server: string): boolean {
    return this.entry(server)?.offerSkills !== false;
  }

  private state(server: string, skill: string): SkillState {
    const switches = this.entry(server)?.skillSwitches;
    // Own keys only: `constructor` is a skill's name like any other.
    const own = switches && Object.hasOwn(switches, skill) ? switches[skill] : undefined;
    if (own) return own === 'on' ? 'on' : 'off_by_owner';
    return this.findings.get(server)?.has(skill) && this.reads(server) ? 'off_by_firewall' : 'on';
  }

  /**
   * The settings changed: what is kept of a server the firewall reads from now on is scanned at once. The
   * config calls this before anything else runs, so no client gets it unscanned.
   */
  settingsApplied(): void {
    const names = this.options.config().servers.map((entry) => entry.name);
    const now = new Set(names.filter((name) => this.reads(name)));
    for (const server of now) {
      if (this.scanned.has(server)) continue;
      for (const [account, kept] of this.kept.get(server) ?? []) {
        this.scanList(server, kept.list);
        this.scanInstructions(server, account, kept);
      }
    }
    this.scanned = now;
  }

  // ---- what the servers say

  private keptOf(server: string, account: string): Kept {
    let accounts = this.kept.get(server);
    if (!accounts) this.kept.set(server, (accounts = new Map()));
    let kept = accounts.get(account);
    if (!kept) accounts.set(account, (kept = { list: EMPTY_SKILL_LIST }));
    return kept;
  }

  listed(server: string, account: string, list: SkillList): void {
    if (this.reads(server)) this.scanList(server, list);
    this.keptOf(server, account).list = list;
    this.trimFindings(server);
    // As for tools: only the server's own account is stored, another may be shown other skills.
    if (account === DEFAULT_ACCOUNT) this.options.store?.saveList(server, list);
  }

  instructed(server: string, account: string, text: string | undefined): void {
    const kept = this.keptOf(server, account);
    delete kept.instructionsWarning;
    if (text === undefined) delete kept.instructions;
    else kept.instructions = text;
    this.scanInstructions(server, account, kept);
  }

  /** Native clients get the whole frontmatter and every file name, so all of it is read. */
  private scanList(server: string, list: SkillList): void {
    for (const { name, entry, files } of list.skills) {
      const warning = scanDefinition([entry.frontmatter, files.map((file) => file.path)]);
      // One found inside a file stays: it says more than another look at the list.
      const known = this.findings.get(server)?.get(name);
      if (warning && (!known || known.file === SKILL_MANIFEST))
        this.setFinding(server, name, { file: SKILL_MANIFEST, warning });
    }
  }

  private scanInstructions(server: string, account: string, kept: Kept): void {
    const { instructions } = kept;
    const warning =
      instructions !== undefined && this.reads(server) ? scanDefinition([instructions]) : undefined;
    if (warning) kept.instructionsWarning = warning;
    else delete kept.instructionsWarning;
    if (account === DEFAULT_ACCOUNT) this.options.store?.saveInstructions(server, instructions, warning);
  }

  /** True when it says something new. */
  private setFinding(server: string, skill: string, finding: SkillFinding): boolean {
    let own = this.findings.get(server);
    if (!own) this.findings.set(server, (own = new Map()));
    const same = JSON.stringify(own.get(skill)) === JSON.stringify(finding);
    own.delete(skill);
    own.set(skill, finding);
    if (!same) this.options.store?.saveFinding(server, skill, finding);
    return !same;
  }

  /** A server that lists new names all the time cannot fill the database with findings. */
  private trimFindings(server: string): void {
    const own = this.findings.get(server);
    if (!own || own.size <= MAX_PASSING_FINDINGS) return;
    const listed = new Set(
      [...(this.kept.get(server)?.values() ?? [])].flatMap(({ list }) => list.skills.map(({ name }) => name)),
    );
    const passing = [...own.keys()].filter((name) => !listed.has(name));
    for (const name of passing.slice(0, Math.max(0, passing.length - MAX_PASSING_FINDINGS))) {
      own.delete(name);
      this.options.store?.deleteFinding(server, name);
    }
  }

  forget(server: string): void {
    this.kept.delete(server);
    this.findings.delete(server);
    this.scanned.delete(server);
    this.options.store?.forget(server);
  }

  /** The owner switched one skill, either way: they have seen what was found in it. */
  switched(server: string, skill: string): void {
    if (this.findings.get(server)?.delete(skill)) this.options.store?.deleteFinding(server, skill);
    this.options.manager.skillsChanged(server);
  }

  // ---- what is on offer

  /** What the connection says that the server's tools come from. */
  private current(server: string): Kept | undefined {
    return this.kept.get(server)?.get(this.options.manager.skillAccount(server));
  }

  private find(server: string, skill: string): ListedSkill | undefined {
    return this.current(server)?.list.skills.find(({ name }) => name === skill);
  }

  counts(server: string): { total: number; on: number } | undefined {
    const skills = this.current(server)?.list.skills ?? [];
    if (skills.length === 0) return undefined;
    const on = this.offers(server)
      ? skills.filter(({ name }) => this.state(server, name) === 'on').length
      : 0;
    return { total: skills.length, on };
  }

  /** The skills a client on this profile may have: the owner's own, then by server, each by name. */
  offered(profile?: string): OfferedSkill[] {
    const { own } = this.options;
    if (!own?.any && ![...this.kept.values()].some((accounts) => [...accounts.values()].some(hasSkills)))
      return [];
    const { servers } = profileView(this.options.manager, this.options.profiles, profile);
    const mine = (own?.offered(profile, new Set(servers.map(({ name }) => name))) ?? []).map(
      ({ skill, ...origin }): OfferedSkill => ({
        server: OWN_SKILLS,
        own: origin,
        serverStatus: 'ready',
        skill,
      }),
    );
    const theirs = servers.flatMap((server) =>
      !this.offers(server.name)
        ? []
        : (this.current(server.name)?.list.skills ?? [])
            .filter(({ name }) => this.state(server.name, name) === 'on')
            .map((skill) => ({
              server: server.name,
              ...(server.description ? { serverDescription: server.description } : {}),
              serverStatus: server.status.state,
              skill,
            })),
    );
    return [...mine, ...theirs];
  }

  /**
   * The native list: a name is given to the first server that has it, and the list ends at what clients
   * take. Every other skill on offer still answers when asked for by its address.
   */
  native(offered: readonly OfferedSkill[]): {
    entries: Skill[];
    left: Map<string, NonNullable<SkillInfo['notNative']>>;
  } {
    const entries: Skill[] = [];
    const left = new Map<string, NonNullable<SkillInfo['notNative']>>();
    const taken = new Map<string, string>();
    let bytes = 2;
    let full = false;
    for (const { server, skill } of offered) {
      const id = skillId(server, skill.name);
      const by = taken.get(skill.name);
      if (by !== undefined) {
        left.set(id, { reason: 'name_taken', by });
        continue;
      }
      taken.set(skill.name, server);
      const entry = nativeEntry(server, skill);
      bytes += Buffer.byteLength(JSON.stringify(entry), 'utf8') + 1;
      full ||= entries.length >= NATIVE_SKILLS_MAX || bytes > NATIVE_LIST_MAX_BYTES;
      if (full) left.set(id, { reason: 'list_full' });
      else entries.push(entry);
    }
    return { entries, left };
  }

  /** What `list_servers` passes on of a server's instructions. */
  instructions(server: string): string | undefined {
    const { instructions, instructionsWarning } = this.current(server) ?? {};
    if (instructions === undefined || !this.offers(server)) return undefined;
    if (instructionsWarning && this.reads(server)) return undefined;
    return instructions.length > SERVER_INSTRUCTIONS_LIMIT
      ? `${wholeCut(instructions, SERVER_INSTRUCTIONS_LIMIT)} (cut)`
      : instructions;
  }

  /** Everything the owner sees of one server. */
  info(server: string): ServerSkillsResponse {
    const { list, instructions, instructionsWarning } = this.current(server) ?? { list: EMPTY_SKILL_LIST };
    const { left } = this.native(this.offered());
    const reads = this.reads(server);
    return {
      server,
      offer: this.offers(server),
      skills: list.skills.map(({ name, description, files }) => {
        const id = skillId(server, name);
        const finding = reads ? this.findings.get(server)?.get(name) : undefined;
        const notNative = left.get(id);
        return {
          id,
          name,
          description,
          state: this.state(server, name),
          ...(finding ? { finding } : {}),
          files: files.map(({ path, size, digest }) => ({ path, size, digest })),
          ...(notNative ? { notNative } : {}),
        };
      }),
      unsupported: list.unsupported,
      ...(instructions !== undefined
        ? {
            instructions: {
              text: instructions,
              cut: instructions.length > SERVER_INSTRUCTIONS_LIMIT,
              ...(instructionsWarning && reads ? { warning: instructionsWarning } : {}),
            },
          }
        : {}),
    };
  }

  // ---- reading

  /** Why a client on this profile may not have a skill now; undefined when it may. */
  private refusal(server: string, skill: string, profile: string | undefined): SkillRefusal | undefined {
    const view = profileView(this.options.manager, this.options.profiles, profile);
    const at = { server, skill };
    if (!view.scope.includes(server) || !this.options.manager.has(server)) return { why: 'unknown' };
    if (!this.find(server, skill)) return { why: 'unknown' };
    if (!this.entry(server)?.enabled) return { why: 'server_disabled', ...at };
    if (!this.offers(server)) return { why: 'off', ...at };
    const state = this.state(server, skill);
    if (state === 'off_by_owner') return { why: 'off', ...at };
    if (state === 'off_by_firewall') {
      const { warning } = this.findings.get(server)!.get(skill)!;
      return { why: 'firewall', warning, now: false, ...at };
    }
    return undefined;
  }

  /** One file of a skill, for a client on this profile. */
  async read(
    server: string,
    skill: string,
    path: string = SKILL_MANIFEST,
    options: { profile?: string; signal?: AbortSignal } = {},
  ): Promise<SkillRead | SkillRefusal> {
    if (server === OWN_SKILLS) return this.readOwn(skill, path, options.profile);
    const refused = this.refusal(server, skill, options.profile);
    if (refused) return refused;
    const read = await this.readFile(server, skill, path, options.signal, () =>
      this.refusal(server, skill, options.profile),
    );
    if ('why' in read) {
      // Switched off, disabled or removed meanwhile: that is the reason, not how the connection ended.
      return (read.why === 'failed' ? this.refusal(server, skill, options.profile) : undefined) ?? read;
    }
    // The owner may have switched it off meanwhile, or this very read found something.
    const after = this.refusal(server, skill, options.profile);
    if (!after) return read;
    return after.why === 'firewall' ? { ...after, now: true, file: read.file.path } : after;
  }

  private readOwn(name: string, path: string, profile: string | undefined): SkillRead | SkillRefusal {
    const { own } = this.options;
    const offered = this.offered(profile).find((each) => each.own && each.skill.name === name);
    if (!own || !offered) {
      // Kept back by a switch: say so. Out of this profile's reach: as if it did not exist.
      const back = own?.refusal(name);
      if (!back || !this.reachesOwn(name, profile)) return { why: 'unknown' };
      return back.why === 'off'
        ? { why: 'off', server: OWN_SKILLS, skill: name }
        : {
            why: 'firewall',
            warning: back.warning,
            now: false,
            server: OWN_SKILLS,
            skill: name,
            file: back.file,
          };
    }
    const read = own.file(name, path);
    if (!read) {
      const files = offered.skill.files.map((each) => each.path);
      return { why: 'no_file', server: OWN_SKILLS, skill: name, file: path, files };
    }
    return { server: OWN_SKILLS, own: offered.own!, ...read };
  }

  private reachesOwn(name: string, profile: string | undefined): boolean {
    const { servers } = profileView(this.options.manager, this.options.profiles, profile);
    return this.options.own?.reaches(name, profile, new Set(servers.map((server) => server.name))) ?? false;
  }

  /** One file for the owner, who sees it whatever its switch and the firewall say. */
  view(server: string, skill: string, path: string = SKILL_MANIFEST): Promise<SkillRead | SkillRefusal> {
    return this.readFile(server, skill, path, undefined, () => undefined);
  }

  private async readFile(
    server: string,
    name: string,
    path: string,
    signal: AbortSignal | undefined,
    stillRefused: () => SkillRefusal | undefined,
  ): Promise<SkillRead | SkillRefusal> {
    const { manager } = this.options;
    for (let again = false; ; again = true) {
      const skill = this.find(server, name);
      if (!skill) return { why: 'unknown' };
      const file = skillFile(skill, path);
      if (!file) {
        const files = skill.files.map((each) => each.path);
        return { why: 'no_file', server, skill: name, file: path, files };
      }
      const at = { server, skill: name, file: file.path };
      const account = manager.skillAccount(server);
      try {
        const content = await manager.readSkill(server, skill, file, signal);
        const warning = this.scanFile(server, name, file.path, content);
        return {
          server,
          skill,
          file,
          content,
          ...(account === DEFAULT_ACCOUNT ? {} : { account }),
          ...(warning ? { warning } : {}),
        };
      } catch (error) {
        if (signal?.aborted) return { why: 'cancelled', ...at };
        if (error instanceof SkillFileError) {
          if (error.problem === 'secret' || again) return { why: error.problem, ...at };
          // The server may have changed the file without a word: its list says so.
          await withLimit(manager.refreshSkills(server), manager.entry(server).timeoutMs, signal);
          if (signal?.aborted) return { why: 'cancelled', ...at };
          const refused = stillRefused();
          if (refused) return refused;
          continue;
        }
        if (error instanceof CallTimeoutError) return { why: 'timeout', ...at };
        if (error instanceof ConflictError && error.code === 'not_ready') return { why: 'not_ready', ...at };
        const message = manager.redactFor(server, (error as Error)?.message ?? String(error), account);
        return { why: 'failed', message, ...at };
      }
    }
  }

  private scanFile(
    server: string,
    skill: string,
    file: string,
    { text }: SkillFileContent,
  ): ChangeWarning | undefined {
    if (text === undefined || !this.reads(server)) return undefined;
    const warning = scanDefinition([text]);
    if (!warning) return undefined;
    const { manager } = this.options;
    if (this.setFinding(server, skill, { file, warning })) manager.skillsChanged(server);
    if (manager.skillAccount(server) === DEFAULT_ACCOUNT) manager.warnAboutSkill(server, skill, warning);
    return warning;
  }
}

/** Waits for something that does not end with the client's request or on time by itself. */
function withLimit(work: Promise<void>, ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref();
    signal?.addEventListener('abort', () => resolve(), { once: true });
    void work.finally(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

const hasSkills = ({ list }: Kept): boolean => list.skills.length > 0;

/** The first `max` characters, without half of a pair at the end. */
function wholeCut(text: string, max: number): string {
  const code = text.charCodeAt(max - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
}

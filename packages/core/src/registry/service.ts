// The registry in MCPier (Sprint 10, decisions 13 to 17; decision records D-116 to D-120):
// search and details with the ways MCPier can run each server, prefilling an Add server entry
// (pinned to its version, with provenance), the daily check for newer versions of registry
// servers (under the `updateCheck` setting), and updating one by confirmation. MCPier never
// updates a server by itself.
import { EventEmitter } from 'node:events';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import {
  isSecretRef,
  REGISTRY_OPTION_KINDS,
  slugify,
  slugProblem,
  type McpierConfig,
  type RegistryOptionKind,
  type RegistryPrefillRequest,
  type RegistryPrefillResponse,
  type RegistrySearchResponse,
  type RegistryServerResponse,
  type RegistryUpdatePlan,
  type RegistryUpdateRequest,
  type RegistryUpdatesResponse,
  type RegistryUpdateState,
  type RegistryVersionsResponse,
  type ServerEntry,
} from '@mcpier/shared';
import type { ConfigService } from '../config-service.js';
import type { Logger } from '../logger.js';
import { InvalidRequestError, NotFoundError } from '../manager/errors.js';
import { compareVersions } from '../update.js';
import { withSuffix } from '../clients/import.js';
import { RegistryNotFoundError, REGISTRY_PAGE_SIZE, type RegistryClient } from './client.js';
import {
  preferredIconUrl,
  type RegistryIconImage,
  type RegistryIconRequest,
  type RegistryIcons,
  type RegistryIconSource,
} from './icons.js';
import {
  buildEntry,
  noticeFor,
  officialMeta,
  optionsOf,
  registryIcons,
  resultOf,
  valuesFromEntry,
  type BuiltOption,
  type CommandFor,
  type RegistryEntry,
  type RuntimeFinder,
} from './mapping.js';
import { isOfficial, officialFor, plainWord, publisherName } from './publishers.js';

export const REGISTRY_CHECK_INTERVAL_MS = 24 * 60 * 60_000;
/** After a check that reached nothing (offline), the next one comes this soon. */
export const REGISTRY_RETRY_INTERVAL_MS = 60 * 60_000;

/**
 * The windows tried for "recently updated" (an empty search in the dashboard). The registry lists
 * by name, so a window is read whole (at most `RECENT_MAX_PAGES` pages of 100) and sorted here: a
 * window too busy to read whole is narrowed, one too quiet is widened.
 */
export const RECENT_WINDOWS_MS = { first: 2 * 3_600_000, busy: 30 * 60_000, quiet: 24 * 3_600_000 };
export const RECENT_MAX_PAGES = 3;
/** The start of a window is rounded down to this, so repeated asks hit the client's cache. */
const RECENT_ROUND_MS = 10 * 60_000;
const RECENT_CURSOR = /^recent:(\d+)$/;
/**
 * A search reads this many registry pages of 100 and ranks them here (the registry lists matches
 * by name, so the official server can sit far down the list); past them, the registry's order.
 */
export const RANKED_MAX_PAGES = 3;
/** So many searched words are looked up among the makers. */
const MAKER_WORDS = 4;
const RANKED_CURSOR = /^ranked:(\d+)$/;
/** Most registry entries remembered for their icons (from searches), so an icon needs no lookup. */
const SEEN_LIMIT = 1000;

/**
 * How well a registry entry fits a search, higher first: its own name or title is the text
 * (`github`, `github-mcp-server`), its publisher is the text (`io.github.github/…`), its name
 * starts with or contains it. Before all of these come the servers of the product's own maker, by the list
 * in `publishers.ts`. Entries that score the same keep the registry's order.
 */
export function matchScore(entry: RegistryEntry, text: string): number {
  const query = text.toLowerCase();
  const name = entry.server.name.toLowerCase();
  const slash = name.indexOf('/');
  const base = slash >= 0 ? name.slice(slash + 1) : name;
  const title = (entry.server.title ?? '').toLowerCase();
  const publisher = plainWord(publisherName(name));
  const plain = plainWord(text);
  const exactNames = [query, `${query}-mcp`, `${query}-mcp-server`, `mcp-server-${query}`, `${query}-server`];
  let score = 0;
  if (exactNames.includes(base) || title === query || title === `${query} mcp server`) score += 100;
  if (officialFor(plain).includes(entry.server.name)) score += 1050;
  else if (isOfficial(name)) score += plain.length >= 3 && publisher.includes(plain) ? 1000 : 150;
  else if (plain && publisher === plain) score += 200;
  if (base.startsWith(query) || title.startsWith(query)) score += 30;
  else if (base.includes(query) || title.includes(query)) score += 10;
  return score;
}

interface StoredState {
  checkedAt?: string;
  servers: Record<
    string,
    {
      /** The registry entry this is about: a server added again under the same name may be another. */
      name?: string;
      latest?: string;
      status?: 'active' | 'deprecated' | 'deleted';
      statusMessage?: string;
      gone?: boolean;
    }
  >;
}

export interface RegistryServiceOptions {
  client: RegistryClient;
  config: ConfigService;
  logger: Logger;
  runtime: RuntimeFinder;
  /** `registry-check.json` in the data directory. */
  stateFile: string;
  /** The `updateCheck` setting (and whether checks may run at all here). */
  enabled: () => boolean;
  now?: () => number;
  /** Tests: what a package runs (a local fixture instead of a real package). */
  commandFor?: CommandFor;
  /** Registry icons for the dashboard (absent: no icon is ever fetched). */
  icons?: RegistryIcons;
}

const ORDER: RegistryOptionKind[] = ['remote', 'npm', 'pypi'];

export class RegistryService extends EventEmitter<{ changed: [string[]] }> {
  private state: StoredState;
  private timer: NodeJS.Timeout | undefined;
  private closed = false;
  /** Icons and website of entries seen in searches, by `<name>@<version>`. */
  private readonly seen = new Map<string, RegistryIconSource>();
  private readonly now: () => number;

  constructor(private readonly options: RegistryServiceOptions) {
    super();
    this.now = options.now ?? Date.now;
    this.state = this.read();
  }

  private read(): StoredState {
    try {
      const parsed = JSON.parse(readFileSync(this.options.stateFile, 'utf8')) as StoredState;
      return { ...parsed, servers: parsed.servers ?? {} };
    } catch {
      return { servers: {} };
    }
  }

  private write(): void {
    const temp = `${this.options.stateFile}.tmp`;
    writeFileSync(temp, `${JSON.stringify(this.state, null, 2)}\n`);
    renameSync(temp, this.options.stateFile);
  }

  private options_(entry: RegistryEntry) {
    const built = optionsOf(entry.server, this.options.runtime, this.options.commandFor);
    built.options.sort((a, b) => ORDER.indexOf(a.option.kind) - ORDER.indexOf(b.option.kind));
    return built;
  }

  // ---- Search and details

  async search(
    text: string,
    cursor?: string,
    options: { recent?: boolean } = {},
  ): Promise<RegistrySearchResponse> {
    if (text.trim().length > 0 && text.trim().length < 3) {
      throw new InvalidRequestError('Type at least 3 characters to search the MCP registry.');
    }
    if (options.recent && text.trim().length === 0) return this.recent(cursor);
    if (text.trim().length > 0 && (cursor === undefined || RANKED_CURSOR.test(cursor))) {
      return this.ranked(text.trim(), cursor);
    }
    const { entries, nextCursor } = await this.options.client.search(text, cursor);
    return { ...this.sorted(entries), ...(nextCursor ? { nextCursor } : {}) };
  }

  /** The first pages of a search, best match first, 30 a page (the cursor is `ranked:<offset>`). */
  private async ranked(text: string, cursor?: string): Promise<RegistrySearchResponse> {
    const offset = cursor ? Number(RANKED_CURSOR.exec(cursor)![1]) : 0;
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length > 1) return this.rankedWords(words, offset);
    const entries: RegistryEntry[] = [];
    let next: string | undefined;
    for (let page = 0; page < RANKED_MAX_PAGES; page++) {
      const answer = await this.options.client.search(text, next, 100);
      entries.push(...answer.entries);
      next = answer.nextCursor;
      if (!next) break;
    }
    entries.push(...(await this.makers([text], entries, next !== undefined)));
    const order = new Map(entries.map((entry, index) => [entry, index]));
    const ordered = [...entries].sort(
      (a, b) => matchScore(b, text) - matchScore(a, text) || order.get(a)! - order.get(b)!,
    );
    const { results, hidden } = this.sorted(ordered);
    const end = offset + REGISTRY_PAGE_SIZE;
    const nextCursor = end < results.length ? `ranked:${end}` : next;
    return {
      results: results.slice(offset, end),
      hidden: offset === 0 ? hidden : [],
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  /**
   * Several words ("brave search"). The registry looks for the text inside names, which have no
   * spaces, so it is asked for the words joined as names join them and for the longest word alone;
   * kept are the entries that have every word in their name, title or description.
   */
  private async rankedWords(words: string[], offset: number): Promise<RegistrySearchResponse> {
    const joined = words.join('-');
    const longest = [...words].sort((a, b) => b.length - a.length)[0]!;
    const found = new Map<string, RegistryEntry>();
    let more = false;
    for (const text of longest.length >= 3 ? [joined, longest] : [joined]) {
      let next: string | undefined;
      for (let page = 0; page < RANKED_MAX_PAGES; page++) {
        const answer = await this.options.client.search(text, next, 100);
        for (const entry of answer.entries) found.set(entry.server.name, entry);
        next = answer.nextCursor;
        if (!next) break;
      }
      more ||= next !== undefined;
    }
    for (const entry of await this.makers(words, [...found.values()], more))
      found.set(entry.server.name, entry);
    const matching = [...found.values()].filter(({ server }) => {
      const text = `${server.name} ${server.title ?? ''} ${server.description ?? ''}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
    const score = (entry: RegistryEntry) =>
      Math.max(
        matchScore(entry, joined),
        matchScore(entry, words.join(' ')),
        // "brave search": the maker is one of the words.
        ...(isOfficial(entry.server.name) ? words.map((word) => matchScore(entry, word)) : []),
      );
    const { results, hidden } = this.sorted(matching.sort((a, b) => score(b) - score(a)));
    const end = offset + REGISTRY_PAGE_SIZE;
    return {
      results: results.slice(offset, end),
      hidden: offset === 0 ? hidden : [],
      ...(end < results.length ? { nextCursor: `ranked:${end}` } : {}),
    };
  }

  /**
   * The servers of a searched product's own maker that the first pages did not bring: the registry lists by
   * name, and "github" is in the name of everything published with a GitHub account. A question that fails
   * only leaves its answer out.
   */
  private async makers(words: string[], have: RegistryEntry[], more: boolean): Promise<RegistryEntry[]> {
    const known = new Set(have.map(({ server }) => server.name));
    const { client } = this.options;
    // A few words name a product; a pasted sentence does not get a request for each of its words.
    const asked = words.slice(0, MAKER_WORDS).flatMap((word) => [
      // `.github/` is in `io.github.github/…` and `.notion/` in `com.notion/…`: the end of a publisher.
      ...(more && /^[a-z0-9-]{3,}$/i.test(word)
        ? [client.search(`.${word.toLowerCase()}/`, undefined, 100).then(({ entries }) => entries)]
        : []),
      ...officialFor(plainWord(word))
        .filter((name) => !known.has(name))
        .map((name) => client.version(name).then((entry) => [entry])),
    ]);
    const found = new Map<string, RegistryEntry>();
    for (const answer of await Promise.allSettled(asked)) {
      if (answer.status === 'rejected') continue;
      for (const entry of answer.value)
        if (!known.has(entry.server.name)) found.set(entry.server.name, entry);
    }
    return [...found.values()];
  }

  private sorted(entries: RegistryEntry[]): Pick<RegistrySearchResponse, 'results' | 'hidden'> {
    const results: RegistrySearchResponse['results'] = [];
    const hidden: RegistrySearchResponse['hidden'] = [];
    for (const entry of entries) {
      if (officialMeta(entry).status === 'deleted') continue;
      this.see(entry);
      const { options, hidden: notOffered } = this.options_(entry);
      const result = resultOf(
        entry,
        options.map((option) => option.option.kind),
        notOffered,
      );
      (options.length > 0 ? results : hidden).push(result);
    }
    return { results, hidden };
  }

  private see(entry: RegistryEntry): void {
    const key = `${entry.server.name}@${entry.server.version}`;
    this.seen.delete(key);
    this.seen.set(key, {
      icons: registryIcons(entry.server),
      ...(entry.server.websiteUrl ? { websiteUrl: entry.server.websiteUrl } : {}),
    });
    if (this.seen.size > SEEN_LIMIT) {
      const oldest = this.seen.keys().next().value;
      if (oldest !== undefined) this.seen.delete(oldest);
    }
  }

  /** Recently updated servers, newest first, 30 a page (the cursor is `recent:<offset>`). */
  private async recent(cursor?: string): Promise<RegistrySearchResponse> {
    let offset = 0;
    if (cursor !== undefined) {
      const match = RECENT_CURSOR.exec(cursor);
      if (!match) throw new InvalidRequestError('That cursor is not one MCPier gave for recent servers.');
      offset = Number(match[1]);
    }
    const now = Math.floor(this.now() / RECENT_ROUND_MS) * RECENT_ROUND_MS;
    const read = async (windowMs: number) => {
      const since = new Date(now - windowMs).toISOString();
      const entries: RegistryEntry[] = [];
      let next: string | undefined;
      for (let page = 0; page < RECENT_MAX_PAGES; page++) {
        const answer = await this.options.client.updatedSince(since, next);
        entries.push(...answer.entries);
        next = answer.nextCursor;
        if (!next) break;
      }
      return { entries, complete: next === undefined };
    };
    let window = await read(RECENT_WINDOWS_MS.first);
    if (!window.complete) window = await read(RECENT_WINDOWS_MS.busy);
    else if (window.entries.length < REGISTRY_PAGE_SIZE) {
      const quiet = await read(RECENT_WINDOWS_MS.quiet);
      if (quiet.entries.length > window.entries.length) window = quiet;
    }
    const time = (entry: RegistryEntry) => {
      const meta = officialMeta(entry);
      return Date.parse(meta.updatedAt ?? meta.publishedAt ?? '') || 0;
    };
    const { results } = this.sorted([...window.entries].sort((a, b) => time(b) - time(a)));
    const page = results.slice(offset, offset + REGISTRY_PAGE_SIZE);
    const end = offset + REGISTRY_PAGE_SIZE;
    // Results MCPier cannot run are left out here: this list is for browsing, not for searching.
    return {
      recent: true,
      results: page,
      hidden: [],
      ...(end < results.length ? { nextCursor: `recent:${end}` } : {}),
    };
  }

  /** A registry server's icon (the website's favicon too with `website`), or undefined. */
  async icon(
    name: string,
    version: string,
    request: RegistryIconRequest = {},
  ): Promise<RegistryIconImage | undefined> {
    const icons = this.options.icons;
    if (!icons) return undefined;
    const source = async (): Promise<RegistryIconSource> => {
      const known = this.seen.get(`${name}@${version}`);
      if (known) return known;
      const entry = await this.entry(name, version);
      this.see(entry);
      return this.seen.get(`${entry.server.name}@${entry.server.version}`)!;
    };
    return icons.get(name, version, source, request);
  }

  async server(name: string, version = 'latest'): Promise<RegistryServerResponse> {
    const entry = await this.entry(name, version);
    const { options, hidden } = this.options_(entry);
    return {
      server: resultOf(
        entry,
        options.map((option) => option.option.kind),
        hidden,
      ),
      ...(entry.server.websiteUrl ? { websiteUrl: entry.server.websiteUrl } : {}),
      ...(entry.server.repository?.url ? { repositoryUrl: entry.server.repository.url } : {}),
      options: options.map((option) => option.option),
      hiddenOptions: hidden,
    };
  }

  async versions(name: string): Promise<RegistryVersionsResponse> {
    const list = await this.options.client.versions(name).catch((error: unknown) => {
      if (error instanceof RegistryNotFoundError)
        throw new NotFoundError(`The MCP registry has no server named "${name}".`);
      throw error;
    });
    return {
      name,
      versions: list
        .filter((entry) => officialMeta(entry).status !== 'deleted')
        .map((entry) => {
          const meta = officialMeta(entry);
          return {
            version: entry.server.version,
            status: meta.status ?? 'active',
            isLatest: meta.isLatest === true,
            ...(meta.publishedAt ? { publishedAt: meta.publishedAt } : {}),
          };
        })
        .sort((a, b) => compareVersions(b.version, a.version)),
    };
  }

  private async entry(name: string, version: string, fresh = false): Promise<RegistryEntry> {
    try {
      const entry = await this.options.client.version(name, version, fresh);
      if (officialMeta(entry).status === 'deleted') throw new RegistryNotFoundError('');
      return entry;
    } catch (error) {
      if (error instanceof RegistryNotFoundError) {
        throw new NotFoundError(
          `The MCP registry has no server named "${name}"${version === 'latest' ? '' : ` at version ${version}`}.`,
        );
      }
      throw error;
    }
  }

  private choose(entry: RegistryEntry, kind?: RegistryOptionKind): BuiltOption {
    const { options } = this.options_(entry);
    if (kind !== undefined && !REGISTRY_OPTION_KINDS.includes(kind)) {
      throw new InvalidRequestError(`"option" must be one of: ${REGISTRY_OPTION_KINDS.join(', ')}.`);
    }
    const usable = options.filter((option) => option.option.available);
    const chosen = kind ? options.find((option) => option.option.kind === kind) : (usable[0] ?? options[0]);
    if (!chosen) {
      throw new InvalidRequestError(
        kind
          ? `"${entry.server.name}" cannot run as ${kind} with MCPier. It offers: ${options.map((option) => option.option.kind).join(', ') || 'nothing MCPier supports'}.`
          : `"${entry.server.name}" has no way to run that MCPier supports.`,
      );
    }
    if (!chosen.option.available)
      throw new InvalidRequestError(chosen.option.unavailable ?? 'That way to run it is not available here.');
    return chosen;
  }

  /** Values given by id or key; a secret variable takes only a reference (never echoed). */
  private values(built: BuiltOption, given: Record<string, string> = {}): Record<string, string> {
    const values: Record<string, string> = {};
    for (const [key, value] of Object.entries(given)) {
      const variable =
        built.option.variables.find((entry) => entry.id === key) ??
        built.option.variables.find((entry) => entry.key === key);
      if (!variable) {
        throw new InvalidRequestError(
          `"${key}" is not a variable of this server. Its variables: ${built.option.variables.map((entry) => entry.key).join(', ') || 'none'}.`,
        );
      }
      if (variable.secret && !isSecretRef(value, variable.location === 'header' ? 'header' : 'env')) {
        throw new InvalidRequestError(
          `"${variable.key}" is a secret, so it takes only a reference: ${variable.key}=secret:<name>. Store the value first with: mcpier secret set <name>`,
        );
      }
      values[variable.id] = value;
    }
    return values;
  }

  private missing(built: BuiltOption, values: Record<string, string>): string[] {
    return built.option.variables
      .filter((variable) => variable.required && !variable.default && !values[variable.id])
      .map((variable) => variable.id);
  }

  async prefill(request: RegistryPrefillRequest): Promise<RegistryPrefillResponse> {
    const entry = await this.entry(request.name, request.version ?? 'latest');
    const built = this.choose(entry, request.option);
    const values = this.values(built, request.values);
    const taken = new Set(this.options.config.config.servers.map((server) => server.name));
    const lastPart = request.name.split('/').pop() ?? request.name;
    let name = request.as ?? withSuffix(slugify(lastPart) || slugify(request.name) || 'server', taken);
    if (request.as !== undefined) {
      const problem = slugProblem(name);
      if (problem) throw new InvalidRequestError(`"${name}" cannot be a server name: it ${problem}.`);
      if (taken.has(name)) throw new InvalidRequestError(`A server named "${name}" already exists.`);
      name = request.as;
    }
    const registry = { name: entry.server.name, version: entry.server.version, option: built.option.kind };
    const icon = this.iconUrlFor(entry);
    return {
      entry: {
        name,
        ...(entry.server.description ? { description: entry.server.description } : {}),
        ...(icon ? { icon } : {}),
        // URL and argument parts still without a value stay visible (`{name}`, `<hint>`), never dropped.
        ...buildEntry(built, values, true),
        registry,
      },
      option: built.option,
      registry,
      notice: noticeFor(built, values),
      missing: this.missing(built, values),
    };
  }

  /**
   * The icon a new entry carries: the registry entry's own (chosen without fetching), else the
   * website favicon the dashboard already showed for it. Never fetched here.
   */
  private iconUrlFor(entry: RegistryEntry): string | undefined {
    const own = preferredIconUrl(registryIcons(entry.server));
    if (own) return own;
    const icons = this.options.icons;
    if (!icons) return undefined;
    for (const theme of [undefined, 'light', 'dark'] as const) {
      const cached = icons.cached(entry.server.name, entry.server.version, {
        website: true,
        ...(theme ? { theme } : {}),
      });
      if (cached?.url) return cached.url;
    }
    return undefined;
  }

  // ---- Updates (decision 17)

  private registryServers(config: McpierConfig = this.options.config.config): ServerEntry[] {
    return config.servers.filter((server) => server.registry !== undefined);
  }

  status(): RegistryUpdatesResponse {
    return {
      enabled: this.options.enabled(),
      ...(this.state.checkedAt ? { checkedAt: this.state.checkedAt } : {}),
      servers: this.registryServers().map((server) => this.stateOf(server)),
    };
  }

  /** What the last check found for this server, unless it was about another registry entry. */
  private knownOf(server: ServerEntry): StoredState['servers'][string] | undefined {
    const known = this.state.servers[server.name];
    return known?.name !== undefined && known.name !== server.registry?.name ? undefined : known;
  }

  private stateOf(server: ServerEntry): RegistryUpdateState {
    const registry = server.registry!;
    const known = this.knownOf(server);
    const note = known?.gone
      ? 'This server is no longer in the MCP registry.'
      : known?.status === 'deprecated'
        ? `Deprecated in the MCP registry${known.statusMessage ? `: ${known.statusMessage}` : '.'}`
        : undefined;
    const available =
      !note && known?.latest !== undefined && compareVersions(known.latest, registry.version) > 0;
    return {
      server: server.name,
      registry: {
        name: registry.name,
        version: registry.version,
        option: registry.option as RegistryOptionKind,
      },
      ...(known?.latest ? { latest: known.latest } : {}),
      available,
      ...(known?.status ? { status: known.status } : {}),
      ...(note ? { note } : {}),
    };
  }

  /** Asks the registry for each registry server's latest version (never when checks are off). */
  async check(): Promise<RegistryUpdatesResponse> {
    if (!this.options.enabled()) return this.status();
    const changed: string[] = [];
    const servers = this.registryServers();
    let answered = 0;
    const current = new Set(servers.map((server) => server.name));
    for (const name of Object.keys(this.state.servers))
      if (!current.has(name)) delete this.state.servers[name];
    for (const server of servers) {
      const before = JSON.stringify(this.state.servers[server.name] ?? {});
      try {
        const entry = await this.options.client.version(server.registry!.name, 'latest', true);
        const meta = officialMeta(entry);
        this.state.servers[server.name] = {
          name: server.registry!.name,
          latest: entry.server.version,
          status: meta.status ?? 'active',
          ...(meta.statusMessage ? { statusMessage: meta.statusMessage } : {}),
        };
      } catch (error) {
        if (error instanceof RegistryNotFoundError)
          this.state.servers[server.name] = { name: server.registry!.name, gone: true };
        else continue; // Unreachable: logged by the client; the last answer stays.
      }
      answered++;
      if (JSON.stringify(this.state.servers[server.name]) !== before) changed.push(server.name);
    }
    // Nothing answered (offline): that was no check, and the next one comes soon.
    if (answered > 0 || servers.length === 0) this.state.checkedAt = new Date(this.now()).toISOString();
    try {
      this.write();
    } catch (error) {
      this.options.logger.warn(
        { err: { message: (error as Error).message } },
        'Could not save the registry check',
      );
    }
    if (changed.length > 0) this.emit('changed', changed);
    return this.status();
  }

  /** Checks at start when the last check is a day old, then once a day. */
  start(): void {
    const last = this.state.checkedAt ? Date.parse(this.state.checkedAt) : 0;
    const due = Math.max(0, last + REGISTRY_CHECK_INTERVAL_MS - this.now());
    const run = async () => {
      const before = this.state.checkedAt;
      const wanted = this.options.enabled() && this.registryServers().length > 0;
      if (wanted) await this.check().catch(() => {});
      if (this.closed) return;
      const missed = wanted && this.state.checkedAt === before;
      this.timer = setTimeout(
        () => void run(),
        missed ? REGISTRY_RETRY_INTERVAL_MS : REGISTRY_CHECK_INTERVAL_MS,
      );
      this.timer.unref();
    };
    this.timer = setTimeout(() => void run(), due);
    this.timer.unref();
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
  }

  private stored(serverName: string): ServerEntry & { registry: NonNullable<ServerEntry['registry']> } {
    const server = this.options.config.config.servers.find((entry) => entry.name === serverName);
    if (!server) throw new NotFoundError(`No server named "${serverName}".`);
    if (!server.registry)
      throw new InvalidRequestError(
        `"${serverName}" was not added from the MCP registry, so it has no registry version to update.`,
      );
    return server as ServerEntry & { registry: NonNullable<ServerEntry['registry']> };
  }

  private async updateParts(serverName: string, to?: string) {
    const server = this.stored(serverName);
    const target = to ?? this.knownOf(server)?.latest;
    if (!target)
      throw new InvalidRequestError(
        `No newer version of "${serverName}" is known. Check for updates first, or give the version.`,
      );
    const [old, next] = await Promise.all([
      this.entry(server.registry.name, server.registry.version).catch(() => undefined),
      this.entry(server.registry.name, target, true),
    ]);
    const kind = server.registry.option as RegistryOptionKind;
    const after = this.options_(next).options.find((option) => option.option.kind === kind);
    if (!after)
      throw new InvalidRequestError(
        `Version ${target} of "${server.registry.name}" cannot run as ${kind} anymore. Add it again with another way to run it.`,
      );
    const before = old ? this.options_(old).options.find((option) => option.option.kind === kind) : undefined;
    const current = before ? valuesFromEntry(before, server as unknown as Record<string, unknown>) : {};
    const oldIds = new Set(before?.option.variables.map((variable) => variable.id) ?? []);
    const newIds = new Set(after.option.variables.map((variable) => variable.id));
    return {
      server,
      target,
      before,
      after,
      current,
      added: after.option.variables.filter((variable) => !oldIds.has(variable.id)),
      removed: (before?.option.variables ?? []).filter((variable) => !newIds.has(variable.id)),
    };
  }

  /**
   * The new version's entry with what the user changed by hand kept: arguments that are not the
   * registry's (added after its own), and another command than the registry's (a full path).
   */
  private withOwnParts(
    parts: { server: ServerEntry; before: BuiltOption | undefined; current: Record<string, string> },
    rebuilt: Record<string, unknown>,
  ): Record<string, unknown> {
    if (parts.server.transport !== 'stdio' || rebuilt.transport !== 'stdio') return rebuilt;
    const old = parts.before ? buildEntry(parts.before, parts.current) : undefined;
    const given = [...((old?.args as string[] | undefined) ?? (rebuilt.args as string[]))];
    const pinned = parts.server.registry?.version;
    const own = parts.server.args.filter((arg) => {
      const at = given.indexOf(arg);
      if (at !== -1) given.splice(at, 1);
      // Without the old version's entry, its pinned package is still not an argument of the user's.
      return at === -1 && (old !== undefined || !pinned || !arg.endsWith(`@${pinned}`));
    });
    const command =
      old && parts.server.command !== old.command ? parts.server.command : (rebuilt.command as string);
    return { ...rebuilt, command, args: [...(rebuilt.args as string[]), ...own] };
  }

  private describeStored(server: ServerEntry): string {
    return server.transport === 'http'
      ? server.url
      : [server.command, ...server.args].map((part) => (/[\s"]/.test(part) ? `"${part}"` : part)).join(' ');
  }

  async planUpdate(serverName: string, to?: string): Promise<RegistryUpdatePlan> {
    const parts = await this.updateParts(serverName, to);
    const required = this.missing(parts.after, parts.current);
    return {
      server: serverName,
      from: parts.server.registry.version,
      to: parts.target,
      before: this.describeStored(parts.server),
      after: this.describeStored({
        ...parts.server,
        ...this.withOwnParts(parts, buildEntry(parts.after, parts.current, true)),
      } as ServerEntry),
      added: parts.added,
      removed: parts.removed,
      required,
      inputs: parts.after.option.variables.filter(
        (variable) => parts.added.includes(variable) || required.includes(variable.id),
      ),
    };
  }

  /** Rewrites the entry for the new version (the manager restarts it), keeping every value set. */
  async update(serverName: string, request: RegistryUpdateRequest): Promise<ServerEntry> {
    const parts = await this.updateParts(serverName, request.to);
    const given = this.values(parts.after, request.values);
    const values = { ...parts.current, ...given };
    const missing = this.missing(parts.after, values);
    if (missing.length > 0) {
      const keys = missing.map(
        (id) => parts.after.option.variables.find((variable) => variable.id === id)?.key ?? id,
      );
      throw new InvalidRequestError(`Version ${parts.target} needs a value for: ${keys.join(', ')}.`);
    }
    const rebuilt = this.withOwnParts(parts, buildEntry(parts.after, values));
    let saved: ServerEntry | undefined;
    await this.options.config.update((draft) => {
      const index = draft.servers.findIndex((entry) => entry.name === serverName);
      if (index === -1) throw new NotFoundError(`No server named "${serverName}".`);
      const stored = draft.servers[index] as unknown as Record<string, unknown>;
      const ownEnv = new Set(
        (parts.before?.slots ?? []).filter((slot) => slot.location === 'env').map((slot) => slot.key),
      );
      const ownHeaders = new Set(
        (parts.before?.slots ?? []).filter((slot) => slot.location === 'header').map((slot) => slot.key),
      );
      const keep = (map: unknown, own: Set<string>) =>
        Object.fromEntries(
          Object.entries((map ?? {}) as Record<string, string>).filter(([key]) => !own.has(key)),
        );
      const next: Record<string, unknown> = {
        ...stored,
        ...rebuilt,
        registry: { ...(stored.registry as object), version: parts.target },
      };
      if (rebuilt.transport === 'stdio')
        next.env = { ...keep(stored.env, ownEnv), ...(rebuilt.env as object) };
      else next.headers = { ...keep(stored.headers, ownHeaders), ...(rebuilt.headers as object) };
      draft.servers[index] = next as unknown as McpierConfig['servers'][number];
      saved = next as unknown as ServerEntry;
    });
    this.options.logger.info(
      { server: serverName, from: parts.server.registry.version, to: parts.target },
      'Registry server updated',
    );
    this.emit('changed', [serverName]);
    return saved!;
  }
}

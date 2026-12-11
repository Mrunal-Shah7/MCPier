// The official MCP registry, read by the gateway (never the dashboard, so the CSP is unchanged;
// Sprint 10, decision 12; decision record D-116). Plain HTTPS GETs with a 10-second limit and
// only `user-agent: MCPier/<version>` and `accept`: no cookies, no token, no identifier. One
// injected fetcher. Answers are cached in memory for 10 minutes. A failure (no answer, an error
// status, an unusable body) is one line in the gateway log and a short error for the caller.
import type { Logger } from '../logger.js';
import { defaultUpdateFetcher, type UpdateFetcher } from '../update.js';
import type { RegistryEntry } from './mapping.js';

export const REGISTRY_BASE_URL = 'https://registry.modelcontextprotocol.io/v0.1';
export const REGISTRY_TIMEOUT_MS = 10_000;
export const REGISTRY_CACHE_MS = 10 * 60_000;
export const REGISTRY_PAGE_SIZE = 30;

/** The registry could not be reached or gave an unusable answer. */
export class RegistryUnavailableError extends Error {
  constructor() {
    super("Couldn't reach the MCP registry. Try again in a moment.");
    this.name = 'RegistryUnavailableError';
  }
}

/** The registry has no such server or version. */
export class RegistryNotFoundError extends Error {
  constructor(what: string) {
    super(`The MCP registry has no ${what}.`);
    this.name = 'RegistryNotFoundError';
  }
}

export interface RegistryClientOptions {
  /** The API's base, with its version (`…/v0.1`). Tests point it at a fixture host. */
  baseUrl?: string;
  version: string;
  logger: Logger;
  fetcher?: UpdateFetcher;
  now?: () => number;
  timeoutMs?: number;
}

export class RegistryClient {
  private readonly cache = new Map<string, { at: number; value: unknown }>();
  private readonly base: string;
  private readonly fetcher: UpdateFetcher;
  private readonly now: () => number;

  constructor(private readonly options: RegistryClientOptions) {
    this.base = (options.baseUrl ?? REGISTRY_BASE_URL).replace(/\/+$/, '');
    this.fetcher = options.fetcher ?? defaultUpdateFetcher;
    this.now = options.now ?? Date.now;
  }

  private async get<T>(path: string, fresh = false): Promise<T> {
    const url = `${this.base}${path}`;
    const cached = this.cache.get(url);
    if (!fresh && cached && this.now() - cached.at < REGISTRY_CACHE_MS) return cached.value as T;
    let answer;
    try {
      answer = await this.fetcher(
        url,
        { 'user-agent': `MCPier/${this.options.version}`, accept: 'application/json' },
        this.options.timeoutMs ?? REGISTRY_TIMEOUT_MS,
      );
    } catch (error) {
      this.options.logger.warn(
        { path: path.split('?')[0], reason: (error as Error).message },
        'MCP registry not reached',
      );
      throw new RegistryUnavailableError();
    }
    if (answer.status === 404) throw new RegistryNotFoundError('such server or version');
    let value: T;
    try {
      if (answer.status !== 200) throw new Error(`HTTP ${answer.status}`);
      value = JSON.parse(answer.body) as T;
      if (!value || typeof value !== 'object') throw new Error('not an object');
    } catch (error) {
      this.options.logger.warn(
        { path: path.split('?')[0], reason: (error as Error).message },
        'MCP registry answer unusable',
      );
      throw new RegistryUnavailableError();
    }
    this.cache.set(url, { at: this.now(), value });
    return value;
  }

  /** The latest version of each server whose name contains the text (the registry needs 3 characters). */
  async search(
    text: string,
    cursor?: string,
    limit = REGISTRY_PAGE_SIZE,
  ): Promise<{ entries: RegistryEntry[]; nextCursor?: string }> {
    const params = new URLSearchParams({ version: 'latest', limit: String(limit) });
    if (text.trim()) params.set('search', text.trim());
    if (cursor) params.set('cursor', cursor);
    const answer = await this.get<{ servers?: RegistryEntry[]; metadata?: { nextCursor?: string } }>(
      `/servers?${params}`,
    );
    const entries = Array.isArray(answer.servers)
      ? answer.servers.filter((entry) => entry?.server?.name)
      : [];
    return { entries, ...(answer.metadata?.nextCursor ? { nextCursor: answer.metadata.nextCursor } : {}) };
  }

  /** The latest version of each server updated since a time (ISO), 100 a page, by name. */
  async updatedSince(
    since: string,
    cursor?: string,
  ): Promise<{ entries: RegistryEntry[]; nextCursor?: string }> {
    const params = new URLSearchParams({ version: 'latest', limit: '100', updated_since: since });
    if (cursor) params.set('cursor', cursor);
    const answer = await this.get<{ servers?: RegistryEntry[]; metadata?: { nextCursor?: string } }>(
      `/servers?${params}`,
    );
    const entries = Array.isArray(answer.servers)
      ? answer.servers.filter((entry) => entry?.server?.name)
      : [];
    return { entries, ...(answer.metadata?.nextCursor ? { nextCursor: answer.metadata.nextCursor } : {}) };
  }

  /** One version (`latest` for the newest). */
  async version(name: string, version = 'latest', fresh = false): Promise<RegistryEntry> {
    const entry = await this.get<RegistryEntry>(
      `/servers/${encodeURIComponent(name)}/versions/${encodeURIComponent(version)}`,
      fresh,
    );
    if (!entry.server?.name) throw new RegistryUnavailableError();
    return entry;
  }

  async versions(name: string): Promise<RegistryEntry[]> {
    const answer = await this.get<{ servers?: RegistryEntry[] }>(
      `/servers/${encodeURIComponent(name)}/versions`,
    );
    return Array.isArray(answer.servers) ? answer.servers.filter((entry) => entry?.server?.version) : [];
  }
}

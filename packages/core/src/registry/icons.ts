// Registry server icons in the dashboard: the gateway fetches them (the dashboard's CSP allows
// images from 'self' only) and keeps them in memory. The result list asks only for the icons the
// registry entry names; the details of one server may also ask for its website's favicon, so a
// search never contacts a publisher's own site. Every fetch goes through the one `IconFetcher`
// (https only, a size limit, 5 seconds, no cookies or headers), at most a few at a time.
import { createHash } from 'node:crypto';
import type { Logger } from '../logger.js';
import { fetchImage, IconAttempts, orderedIcons, siteFavicon, type IconVariant } from '../icons/discover.js';
import type { IconFetcher } from '../icons/fetcher.js';
import type { IconContentType } from '../icons/image-type.js';
import type { UpstreamIcon } from '../upstream/types.js';

/** How long a server without a usable icon is remembered as such. */
export const REGISTRY_ICON_FAILURE_MS = 60 * 60_000;
/** Most icons (and misses) kept in memory; the oldest go first. */
export const REGISTRY_ICON_CACHE_SIZE = 300;
/** Most icon fetches running at once. */
export const REGISTRY_ICON_CONCURRENCY = 6;
/**
 * Longest an icon request waits for a fetch still running (TR-019): past it the dashboard is told
 * to ask again later while the fetch goes on, so a slow publisher's site never holds one of the
 * browser's few connections to the gateway while the next page waits for its data.
 */
export const REGISTRY_ICON_WAIT_MS = 2_500;

export interface RegistryIconSource {
  icons: UpstreamIcon[];
  websiteUrl?: string;
}

export interface RegistryIconImage {
  bytes: Uint8Array;
  contentType: IconContentType;
  etag: string;
  /** The registry entry's own icon, or its website's favicon. */
  source: 'registry' | 'website';
  /** Where it came from: an `https` URL a server entry's `icon` field can hold, if it is one. */
  url?: string;
}

export interface RegistryIconRequest {
  theme?: 'light' | 'dark';
  /** Also try the website's favicon when the entry names no usable icon. */
  website?: boolean;
}

type Cached = { image: RegistryIconImage } | { missAt: number };

/** The registry icons in a theme's order of preference: that theme, then none, then the other. */
export function iconsForTheme(icons: UpstreamIcon[], theme?: 'light' | 'dark'): UpstreamIcon[][] {
  const plain = icons.filter((icon) => icon.theme === undefined);
  const light = icons.filter((icon) => icon.theme === 'light');
  const dark = icons.filter((icon) => icon.theme === 'dark');
  if (theme === 'dark') return [dark, plain, light];
  if (theme === 'light') return [light, plain, dark];
  return [plain, light, dark];
}

/** The `https` URL of the icon a new server entry should carry, chosen without fetching anything. */
export function preferredIconUrl(icons: UpstreamIcon[]): string | undefined {
  for (const group of iconsForTheme(icons)) {
    const found = orderedIcons(group).find((icon) => icon.src.startsWith('https://'));
    if (found) return found.src;
  }
  return undefined;
}

export class RegistryIcons {
  private readonly cache = new Map<string, Cached>();
  private readonly inFlight = new Map<string, Promise<RegistryIconImage | undefined>>();
  private readonly waiting: (() => void)[] = [];
  private running = 0;
  private readonly now: () => number;

  constructor(private readonly options: { fetcher: IconFetcher; logger: Logger; now?: () => number }) {
    this.now = options.now ?? Date.now;
  }

  private key(name: string, version: string, request: RegistryIconRequest): string {
    return `${name}@${version}#${request.theme ?? ''}#${request.website ? 'w' : ''}`;
  }

  /** What is cached for this request, without fetching (undefined: nothing found or not tried). */
  cached(name: string, version: string, request: RegistryIconRequest = {}): RegistryIconImage | undefined {
    const hit = this.cache.get(this.key(name, version, request));
    return hit && 'image' in hit ? hit.image : undefined;
  }

  /** The icon for one registry server version: from memory, or fetched once (concurrent asks share it). */
  async get(
    name: string,
    version: string,
    source: () => Promise<RegistryIconSource>,
    request: RegistryIconRequest = {},
  ): Promise<RegistryIconImage | undefined> {
    const key = this.key(name, version, request);
    const hit = this.cache.get(key);
    if (hit) {
      if ('image' in hit) return hit.image;
      if (this.now() - hit.missAt < REGISTRY_ICON_FAILURE_MS) return undefined;
    }
    const pending = this.inFlight.get(key);
    if (pending) return pending;
    const run = this.limited(async () => {
      const found = await this.find(name, await source(), request);
      this.remember(key, found ? { image: found } : { missAt: this.now() });
      return found;
    }).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, run);
    return run;
  }

  private remember(key: string, value: Cached): void {
    this.cache.delete(key);
    this.cache.set(key, value);
    while (this.cache.size > REGISTRY_ICON_CACHE_SIZE) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
  }

  /** Runs at most `REGISTRY_ICON_CONCURRENCY` tasks at once (`running` never goes past it). */
  private async limited<T>(task: () => Promise<T>): Promise<T> {
    // A freed slot is handed straight to the next in line, so a caller arriving meanwhile cannot
    // take it as well (TR-015).
    if (this.running >= REGISTRY_ICON_CONCURRENCY) {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else this.running++;
    try {
      return await task();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.running--;
    }
  }

  /** Fetches running now (tests). */
  get active(): number {
    return this.running;
  }

  private async find(
    name: string,
    source: RegistryIconSource,
    request: RegistryIconRequest,
  ): Promise<RegistryIconImage | undefined> {
    const { fetcher } = this.options;
    const attempts = new IconAttempts();
    for (const group of iconsForTheme(source.icons, request.theme)) {
      for (const icon of orderedIcons(group)) {
        try {
          if (!icon.src.startsWith('data:') && !fetcher.allowed(new URL(icon.src))) continue;
          const image = await fetchImage(fetcher, icon.src);
          return this.image(image, 'registry', icon.src.startsWith('https://') ? icon.src : undefined);
        } catch (error) {
          attempts.add('server', icon.src, (error as Error).message);
        }
      }
    }
    if (request.website && source.websiteUrl) {
      const image = await siteFavicon(fetcher, source.websiteUrl, 'website', attempts);
      if (image)
        return this.image(image, 'website', image.url.startsWith('https://') ? image.url : undefined);
    }
    if (attempts.list.length > 0) {
      this.options.logger.debug({ registry: name, attempts: attempts.list }, 'No registry icon found');
    }
    return undefined;
  }

  private image(variant: IconVariant, source: 'registry' | 'website', url?: string): RegistryIconImage {
    const etag = `"${createHash('sha256').update(variant.bytes).digest('hex').slice(0, 32)}"`;
    return { bytes: variant.bytes, contentType: variant.contentType, etag, source, ...(url ? { url } : {}) };
  }
}

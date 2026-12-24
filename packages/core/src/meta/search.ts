import MiniSearch from 'minisearch';
import type { SearchWeights, ServerStatus, ToolInfo } from '@mcpier/shared';

/**
 * Splits a tool or parameter name into words: underscores, hyphens, dots, spaces and
 * camelCase boundaries (`create_issue` → create, issue; `listDirectory` → list, directory;
 * `getHTTPStatus` → get, http, status).
 */
export function splitWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_.\-/:]+/)
    .map((word) => word.toLowerCase())
    .filter(Boolean);
}

/** Words that say nothing about a tool, left out of a query before matching. */
const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'by',
  'for',
  'from',
  'i',
  'in',
  'into',
  'it',
  'me',
  'my',
  'of',
  'on',
  'or',
  'some',
  'the',
  'this',
  'to',
  'with',
]);

/** A query's words, without stop words (unless it is nothing but stop words). */
export function queryWords(query: string): string[] {
  // A lone symbol ("echo ?", "text & back") is not a word: nothing could ever match it.
  const words = splitWords(query).filter((word) => /[\p{L}\p{N}]/u.test(word));
  const kept = words.filter((word) => !STOP_WORDS.has(word));
  return kept.length > 0 ? kept : words;
}

/**
 * How many of a query's words a tool must match (exactly, as a prefix or within one or two
 * letters) to be returned: every word of a one- or two-word query, two thirds of a longer one.
 */
export function wordsNeeded(count: number): number {
  return count <= 2 ? count : Math.ceil((count * 2) / 3);
}

/** A tool that may be searched, with what the index needs to know about its server. */
export interface SearchCandidate {
  tool: ToolInfo;
  serverDescription?: string;
  serverStatus: ServerStatus;
}

export interface ScoredCandidate {
  candidate: SearchCandidate;
  score: number;
}

/**
 * Ranking behind one small interface (SPEC 5.2): given a query and candidate tools, return a
 * scored list, best first. MiniSearch is the only implementation now; embeddings or another
 * ranker can replace it without touching anything else.
 */
export interface ToolRanker {
  /** `loose`: every tool that matches any word (for "did you mean"); otherwise weak matches are cut. */
  rank(
    query: string,
    candidates: readonly SearchCandidate[],
    weights: SearchWeights,
    options?: { loose?: boolean },
  ): ScoredCandidate[];
}

const FIELDS = [
  'nameWords',
  'title',
  'description',
  'parameterNames',
  'serverName',
  'serverDescription',
] as const;

function parameterNames(tool: ToolInfo): string {
  const properties = (tool.inputSchema as { properties?: Record<string, unknown> }).properties ?? {};
  return Object.keys(properties).flatMap(splitWords).join(' ');
}

/** MiniSearch (BM25-style) with fuzzy and prefix matching. Rebuilt once per candidate set. */
export class MiniSearchRanker implements ToolRanker {
  // One index per candidate set (the whole catalog, and each profile's part of it), dropped
  // with the set when the catalog is rebuilt.
  private readonly built = new WeakMap<
    readonly SearchCandidate[],
    { weights: SearchWeights; index: MiniSearch }
  >();

  private indexFor(candidates: readonly SearchCandidate[], weights: SearchWeights): MiniSearch {
    const cached = this.built.get(candidates);
    if (cached && cached.weights === weights) return cached.index;
    const index = new MiniSearch({
      fields: [...FIELDS],
      idField: 'id',
      searchOptions: {
        boost: {
          nameWords: weights.name,
          title: weights.title,
          description: weights.description,
          parameterNames: weights.parameterNames,
          serverName: weights.serverName,
          serverDescription: weights.serverDescription,
        },
        fuzzy: 0.2,
        prefix: true,
        combineWith: 'OR',
      },
    });
    index.addAll(
      candidates.map((candidate, position) => ({
        id: position,
        nameWords: splitWords(candidate.tool.name).join(' '),
        title: candidate.tool.title ?? '',
        description: candidate.tool.description ?? '',
        parameterNames: parameterNames(candidate.tool),
        serverName: splitWords(candidate.tool.server).join(' '),
        serverDescription: candidate.serverDescription ?? '',
      })),
    );
    this.built.set(candidates, { weights, index });
    return index;
  }

  rank(
    query: string,
    candidates: readonly SearchCandidate[],
    weights: SearchWeights,
    options: { loose?: boolean } = {},
  ): ScoredCandidate[] {
    if (!query.trim() || candidates.length === 0) return [];
    const index = this.indexFor(candidates, weights);
    const words = queryWords(query);
    const needed = options.loose ? 1 : wordsNeeded(new Set(words).size);
    return (
      index
        .search(words.join(' ') || query)
        // A tool that matches too few of the words is not what was asked for: "send email"
        // must not return every tool whose description says "sends" (TR-027).
        .filter((hit) => new Set(hit.queryTerms).size >= needed)
        .map((hit) => ({ candidate: candidates[hit.id as number]!, score: hit.score }))
    );
  }
}

export interface SearchHit {
  tool: ToolInfo;
  score: number;
  available: boolean;
  serverStatus: ServerStatus;
}

export interface SearchQuery {
  query: string;
  limit: number;
  /** Only this server's tools. */
  server?: string;
  /**
   * Only these servers' tools (a named profile). They are filtered out before ranking, so the
   * ranking and `limit` see the profile's tools alone.
   */
  servers?: ReadonlySet<string>;
  /** Keep tools that match any word ("did you mean" suggestions). */
  loose?: boolean;
}

export interface SearchSource {
  /** Every searchable tool: enabled tools on enabled servers, available or not. */
  candidates(): SearchCandidate[];
  weights(): SearchWeights;
}

/**
 * The search index the meta-tools and `mcpier tools search` use. It holds a snapshot of the
 * candidates; `invalidate()` (on tool, status or config changes) schedules a debounced
 * rebuild, and searches keep using the previous snapshot until the new one is swapped in,
 * so a search never fails or waits for a rebuild.
 */
export class SearchIndex {
  private snapshot: { candidates: SearchCandidate[]; weights: SearchWeights };
  /** Each profile's part of the snapshot, kept so its ranking index is built once. */
  private scoped = new Map<string, SearchCandidate[]>();
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly source: SearchSource,
    private readonly ranker: ToolRanker = new MiniSearchRanker(),
    private readonly debounceMs = 100,
  ) {
    this.snapshot = { candidates: source.candidates(), weights: source.weights() };
  }

  /** Schedules a rebuild. Many changes in a burst cause one rebuild. */
  invalidate(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.rebuildNow(), this.debounceMs);
    this.timer.unref();
  }

  rebuildNow(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.snapshot = { candidates: this.source.candidates(), weights: this.source.weights() };
    this.scoped = new Map();
  }

  private candidatesFor(servers: ReadonlySet<string> | undefined): SearchCandidate[] {
    const all = this.snapshot.candidates;
    if (!servers) return all;
    const key = [...servers].sort().join(' ');
    let part = this.scoped.get(key);
    if (!part) {
      part = all.filter((candidate) => servers.has(candidate.tool.server));
      // A small bound: a gateway has a handful of profiles.
      if (this.scoped.size >= 64) this.scoped.clear();
      this.scoped.set(key, part);
    }
    return part;
  }

  /** Server names that currently have searchable tools. */
  serverNames(): string[] {
    return [...new Set(this.snapshot.candidates.map((candidate) => candidate.tool.server))].sort();
  }

  /**
   * Ranked matches: available tools first, then unavailable ones, each group by score. An
   * empty query with a server filter lists that server's tools (available first, by name).
   */
  search({ query, limit, server, servers, loose }: SearchQuery): SearchHit[] {
    const { weights } = this.snapshot;
    const candidates = this.candidatesFor(servers);
    if (!query.trim() && !server) return [];
    const inScope = (candidate: SearchCandidate) => !server || candidate.tool.server === server;
    // Rank the whole snapshot (its index is built once) and filter afterwards.
    const scored: ScoredCandidate[] = query.trim()
      ? this.ranker
          .rank(query, candidates, weights, loose ? { loose } : {})
          .filter((hit) => inScope(hit.candidate))
      : candidates
          .filter(inScope)
          .sort((a, b) => a.tool.name.localeCompare(b.tool.name))
          .map((candidate) => ({ candidate, score: 0 }));
    const toHit = ({ candidate, score }: ScoredCandidate): SearchHit => ({
      tool: candidate.tool,
      score,
      available: candidate.tool.available,
      serverStatus: candidate.serverStatus,
    });
    const hits = scored.map(toHit);
    // Stable: within each group the ranker's order (best score first) is kept.
    return [...hits.filter((hit) => hit.available), ...hits.filter((hit) => !hit.available)].slice(0, limit);
  }

  /** Up to `count` full names close to a name nobody has (for "did you mean"). */
  suggest(fullName: string, count = 3, servers?: ReadonlySet<string>): string[] {
    const words = splitWords(fullName.replace('__', ' ')).join(' ');
    return this.search({ query: words, limit: count, loose: true, ...(servers ? { servers } : {}) }).map(
      (hit) => hit.tool.fullName,
    );
  }

  close(): void {
    clearTimeout(this.timer);
  }
}

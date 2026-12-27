// A skill from an address on GitHub (change 034). MCPier asks two hosts only, api.github.com and
// raw.githubusercontent.com, without an account or a cookie, and follows no redirect to another.
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import {
  OWN_SKILL_MAX_BYTES,
  OWN_SKILL_MAX_FILES,
  type OwnSkillSource,
  type SkillChoices,
} from '@mcpier/shared';
import type { Logger } from '../logger.js';
import { InvalidRequestError } from '../manager/errors.js';
import { SKILL_MANIFEST } from './entries.js';
import { isLeftOut, TOO_LARGE, type SkillFiles } from './own-files.js';

export const GITHUB_API_URL = 'https://api.github.com';
export const GITHUB_RAW_URL = 'https://raw.githubusercontent.com';
const TIMEOUT_MS = 15_000;
/** For all files of one skill. */
const FETCH_MS = 2 * 60_000;
/** The list of a large repository's files is several megabytes. */
const MAX_LIST_BYTES = 20 * 1024 * 1024;
const AT_ONCE = 6;
const MAX_CHOICES = 100;
/** How many parts of an address may belong to a branch's name (`feature/new/skill`). */
const MAX_REF_PARTS = 4;

export interface GitHubAnswer {
  status: number;
  headers: Record<string, string | undefined>;
  body: Buffer;
}
export type GitHubFetcher = (
  url: string,
  headers: Record<string, string>,
  maxBytes: number,
) => Promise<GitHubAnswer>;

/** node:http(s) directly: no redirect is followed and no header added that was not asked for. */
export const defaultGitHubFetcher: GitHubFetcher = (url, headers, maxBytes) =>
  new Promise((resolve, reject) => {
    const target = new URL(url);
    const send = target.protocol === 'https:' ? httpsRequest : httpRequest;
    const req = send(target, { method: 'GET', headers, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) req.destroy(new Error('the answer is too large'));
        else chunks.push(chunk);
      });
      res.on('end', () => {
        clearTimeout(timer);
        resolve({
          status: res.statusCode ?? 0,
          headers: Object.fromEntries(
            Object.entries(res.headers).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]),
          ),
          body: Buffer.concat(chunks),
        });
      });
      res.on('error', reject);
    });
    // For the whole answer: one that trickles must not hold the request for ever.
    const timer = setTimeout(() => req.destroy(new Error('no answer in time')), TIMEOUT_MS);
    req.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    req.end();
  });

export interface GitHubAddress {
  repo: string;
  /** What follows `/tree/` or `/blob/`: a branch, tag or commit, then the path. */
  rest: string[];
}

const HOW =
  'Give the address of a repository, a folder or a SKILL.md on GitHub, like https://github.com/owner/repository/tree/main/skills/my-skill.';

/** Reads an address a user copied from the browser. */
export function parseGitHubAddress(text: string): GitHubAddress {
  let url: URL;
  try {
    url = new URL(/^[\w-]+:\/\//.test(text.trim()) ? text.trim() : `https://${text.trim()}`);
  } catch {
    throw new InvalidRequestError(`This is not an address. ${HOW}`);
  }
  if (!['github.com', 'www.github.com'].includes(url.hostname) || !/^https?:$/.test(url.protocol))
    throw new InvalidRequestError(`Only addresses on github.com can be fetched. ${HOW}`);
  let parts: string[];
  try {
    parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    throw new InvalidRequestError(`This is not an address. ${HOW}`);
  }
  const [owner, name, kind, ...rest] = parts;
  const plain = /^[\w.-]+$/;
  if (
    !owner ||
    !name ||
    !plain.test(owner) ||
    !plain.test(name) ||
    [owner, name].some((part) => /^\.+$/.test(part))
  )
    throw new InvalidRequestError(`This address names no repository. ${HOW}`);
  if (kind !== undefined && kind !== 'tree' && kind !== 'blob')
    throw new InvalidRequestError(`This page of GitHub is not a folder. ${HOW}`);
  if (rest.some((part) => part === '.' || part === '..' || part.includes('/')))
    throw new InvalidRequestError(`This is not an address. ${HOW}`);
  if (rest.at(-1)?.toLowerCase() === 'skill.md') rest.pop();
  else if (kind === 'blob') throw new InvalidRequestError(`This is a file, not a skill's folder. ${HOW}`);
  return { repo: `${owner}/${name.replace(/\.git$/, '')}`, rest };
}

interface TreeItem {
  path: string;
  mode: string;
  type: string;
  size?: number;
}

const encoded = (path: string) => path.split('/').map(encodeURIComponent).join('/');
const COMMIT = /^[0-9a-f]{40}$/;

export interface GitHubOptions {
  version: string;
  logger: Logger;
  fetcher?: GitHubFetcher;
  /** Tests point these at a stand-in. */
  apiUrl?: string;
  rawUrl?: string;
}

export class GitHubSkills {
  private readonly fetcher: GitHubFetcher;
  private readonly api: string;
  private readonly raw: string;

  constructor(private readonly options: GitHubOptions) {
    this.fetcher = options.fetcher ?? defaultGitHubFetcher;
    this.api = options.apiUrl ?? GITHUB_API_URL;
    this.raw = options.rawUrl ?? GITHUB_RAW_URL;
  }

  private async get(url: string, accept: string, maxBytes: number): Promise<GitHubAnswer> {
    const headers = { 'user-agent': `MCPier/${this.options.version}`, accept };
    let answer: GitHubAnswer;
    try {
      answer = await this.fetcher(url, headers, maxBytes);
      // A repository that was renamed answers with its new address, on the same host.
      const to = answer.headers.location;
      if (
        [301, 302, 307, 308].includes(answer.status) &&
        to &&
        new URL(to, url).origin === new URL(url).origin
      )
        answer = await this.fetcher(new URL(to, url).href, headers, maxBytes);
    } catch (error) {
      this.options.logger.warn({ reason: (error as Error).message }, 'GitHub not reached');
      throw new InvalidRequestError("MCPier couldn't reach GitHub. Try again in a moment.");
    }
    if ((answer.status === 403 || answer.status === 429) && answer.headers['x-ratelimit-remaining'] === '0') {
      const reset = Number(answer.headers['x-ratelimit-reset']) * 1000;
      const minutes = Number.isFinite(reset)
        ? Math.max(1, Math.ceil((reset - Date.now()) / 60_000))
        : undefined;
      throw new InvalidRequestError(
        `GitHub allows 60 requests an hour without an account, and they are used up. ${minutes ? `Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.` : 'Try again later.'}`,
      );
    }
    return answer;
  }

  private async json<T>(path: string): Promise<T | undefined> {
    const answer = await this.get(`${this.api}${path}`, 'application/vnd.github+json', MAX_LIST_BYTES);
    // 409: the repository is empty. 422: there is no such commit.
    if ([404, 409, 422, 451].includes(answer.status)) return undefined;
    if (answer.status !== 200) {
      this.options.logger.warn({ status: answer.status }, 'GitHub answer unusable');
      throw new InvalidRequestError(
        `GitHub answered with an error (${answer.status}). Try again in a moment.`,
      );
    }
    try {
      return JSON.parse(answer.body.toString('utf8')) as T;
    } catch {
      throw new InvalidRequestError('GitHub gave an answer that MCPier cannot read. Try again in a moment.');
    }
  }

  /** The newest commit that touched a folder; undefined when there is no such folder, branch or repository. */
  async newest(at: Pick<OwnSkillSource, 'repo' | 'path' | 'ref'>): Promise<string | undefined> {
    const query = new URLSearchParams({
      per_page: '1',
      ...(at.ref ? { sha: at.ref } : {}),
      ...(at.path ? { path: at.path } : {}),
    });
    const commits = await this.json<{ sha?: unknown }[]>(`/repos/${at.repo}/commits?${query}`);
    const sha = Array.isArray(commits) ? commits[0]?.sha : undefined;
    return typeof sha === 'string' && COMMIT.test(sha) ? sha : undefined;
  }

  /** Where the address leads: a branch's name may hold slashes, so the shortest that is one counts. */
  private async locate({ repo, rest }: GitHubAddress): Promise<OwnSkillSource> {
    if (rest.length === 0) {
      const commit = await this.newest({ repo, path: '' });
      if (commit) return { type: 'github', repo, path: '', commit };
    }
    for (let parts = 1; parts <= Math.min(rest.length, MAX_REF_PARTS); parts++) {
      const ref = rest.slice(0, parts).join('/');
      const path = rest.slice(parts).join('/');
      // `HEAD` is the default branch, whatever its name is or becomes.
      const at = ref === 'HEAD' ? {} : { ref };
      const commit = await this.newest({ repo, path, ...at });
      if (commit) return { type: 'github', repo, path, ...at, commit };
    }
    throw new InvalidRequestError(
      'GitHub has nothing at this address. It may be misspelled or gone, or the repository is private: add a private skill as a folder.',
    );
  }

  /** The files of the skill at an address, or the skills to choose from below it. */
  async fetch(address: string): Promise<{ files: SkillFiles; source: OwnSkillSource } | SkillChoices> {
    return this.at(await this.locate(parseGitHubAddress(address)));
  }

  /** A skill's folder as it is at its newest commit. */
  async fetchNewest(source: OwnSkillSource): Promise<{ files: SkillFiles; source: OwnSkillSource }> {
    const commit = await this.newest(source);
    const found = commit ? await this.at({ ...source, commit }) : undefined;
    if (!found || 'choices' in found)
      throw new InvalidRequestError(
        'The skill is no longer at the address it came from. The one you have stays.',
      );
    return found;
  }

  private async at(
    source: OwnSkillSource,
  ): Promise<{ files: SkillFiles; source: OwnSkillSource } | SkillChoices> {
    const { repo, path, commit } = source;
    const tree = await this.json<{ tree?: TreeItem[]; truncated?: boolean }>(
      // The folder's own tree: the whole one of a large repository is cut short.
      `/repos/${repo}/git/trees/${commit}${path ? `:${encoded(path)}` : ''}?recursive=1`,
    );
    if (tree?.truncated)
      throw new InvalidRequestError(
        "There is too much at this address to look through. Give the address of the skill's own folder.",
      );
    const root = path ? `${path}/` : '';
    const below = (Array.isArray(tree?.tree) ? tree.tree : [])
      .filter((item) => item.type !== 'tree')
      .filter((item) => !isLeftOut(item.path));
    if (!below.some((item) => item.path === SKILL_MANIFEST)) {
      const at = below
        .filter((item) => item.path.endsWith(`/${SKILL_MANIFEST}`))
        .map((item) => root + item.path.slice(0, -SKILL_MANIFEST.length - 1))
        .sort();
      if (at.length === 0) throw new InvalidRequestError('There is no SKILL.md at this address or below it.');
      return {
        choices: at.slice(0, MAX_CHOICES).map((each) => ({
          path: each,
          url: `https://github.com/${repo}/tree/${encoded(source.ref ?? 'HEAD')}/${encoded(each)}`,
        })),
      };
    }
    for (const item of below)
      if (item.type !== 'blob' || !['100644', '100755'].includes(item.mode))
        throw new InvalidRequestError(
          `"${item.path}" is a link or another repository, which a skill cannot have.`,
        );
    const bytes = below.reduce((sum, item) => sum + (item.size ?? 0), 0);
    if (below.length > OWN_SKILL_MAX_FILES || bytes > OWN_SKILL_MAX_BYTES)
      throw new InvalidRequestError(
        `This skill has ${below.length} files and ${(bytes / 1024 / 1024).toFixed(1)} MB. ${TOO_LARGE}`,
      );

    const files: SkillFiles = new Map(below.map((item) => [item.path, Buffer.alloc(0)]));
    let queue = [...below];
    const until = Date.now() + FETCH_MS;
    const worker = async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        const answer = await this.get(
          `${this.raw}/${repo}/${commit}/${encoded(root + item.path)}`,
          '*/*',
          OWN_SKILL_MAX_BYTES,
        );
        if (answer.status !== 200 || (item.size !== undefined && answer.body.length !== item.size))
          throw new InvalidRequestError(
            `MCPier could not fetch "${item.path}" from GitHub. Try again in a moment.`,
          );
        if (Date.now() > until)
          throw new InvalidRequestError('GitHub took too long to answer. Try again in a moment.');
        files.set(item.path, answer.body);
      }
    };
    try {
      await Promise.all(Array.from({ length: AT_ONCE }, worker));
    } finally {
      // After a failure the others take nothing more.
      queue = [];
    }
    return { files, source };
  }
}

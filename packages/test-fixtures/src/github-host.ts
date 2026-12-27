// A stand-in for GitHub on 127.0.0.1 (change 034): the commits, trees and raw files MCPier asks for, of
// repositories made in memory. It records every request, and can be out of requests or point elsewhere.
import { createHash } from 'node:crypto';
import { listenFixture, type RunningFixture } from './http-common.js';

export interface GitHubFile {
  text?: string;
  data?: Buffer;
  /** `120000` is a link, `160000` another repository. */
  mode?: string;
}
export type GitHubRepo = Record<string, string | GitHubFile>;

interface Commit {
  sha: string;
  files: Map<string, Required<Pick<GitHubFile, 'mode'>> & { data: Buffer }>;
}

export interface GitHubHost extends RunningFixture {
  /** `apiUrl` and `rawUrl` for the gateway. */
  apiUrl: string;
  rawUrl: string;
  /** Adds a commit to a branch: the whole repository as it is then. */
  commit(repo: string, files: GitHubRepo, branch?: string): string;
  /** From now on there are no requests left. */
  exhaust(resetInSeconds: number): void;
  /** A tree of more files is cut short, as GitHub does with large ones. */
  cutTreesAt(entries: number): void;
  /** Answers every request with a redirect. */
  redirectTo(url: string | undefined): void;
  requests: { path: string; headers: Record<string, string> }[];
}

export async function startGitHubHost(): Promise<GitHubHost> {
  const branches = new Map<string, Commit[]>();
  const requests: GitHubHost['requests'] = [];
  let count = 0;
  let resetAt: number | undefined;
  let redirect: string | undefined;
  let limit = Infinity;

  const running = await listenFixture((request) => {
    const url = new URL(request.url);
    requests.push({ path: url.pathname + url.search, headers: Object.fromEntries(request.headers) });
    const answer = (status: number, body: string | Buffer, headers: Record<string, string> = {}) =>
      new Response(typeof body === 'string' ? body : new Uint8Array(body), { status, headers });
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
      answer(status, JSON.stringify(body), { 'content-type': 'application/json', ...headers });
    if (redirect) return answer(302, 'Moved', { location: redirect });
    if (resetAt !== undefined && url.pathname.startsWith('/api/'))
      return json(
        403,
        { message: 'API rate limit exceeded' },
        { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(resetAt) },
      );

    const commits = /^\/api\/repos\/([^/]+\/[^/]+)\/commits$/.exec(url.pathname);
    if (commits) {
      const history = branches.get(`${commits[1]}#${url.searchParams.get('sha') ?? 'main'}`);
      if (!history) return json(404, { message: 'Not Found' });
      const path = url.searchParams.get('path');
      const under = (commit: Commit | undefined) =>
        JSON.stringify(
          [...(commit?.files ?? [])]
            .filter(([file]) => !path || file === path || file.startsWith(`${path}/`))
            .map(([file, { data }]) => [file, data.toString('base64')]),
        );
      // The newest commit in which something below the path is not as in the one before it.
      for (let index = history.length - 1; index >= 0; index--)
        if (under(history[index]) !== under(history[index - 1]))
          return json(200, [{ sha: history[index]!.sha }]);
      return json(200, []);
    }
    const find = (repo: string, sha: string) =>
      [...branches]
        .filter(([key]) => key.startsWith(`${repo}#`))
        .flatMap(([, all]) => all)
        .find((each) => each.sha === sha);
    const tree = /^\/api\/repos\/([^/]+\/[^/]+)\/git\/trees\/([0-9a-f]+)(?::(.*))?$/.exec(url.pathname);
    if (tree) {
      const commit = find(tree[1]!, tree[2]!);
      if (!commit) return json(404, { message: 'Not Found' });
      // `<commit>:<path>` is the tree of that folder, with paths inside it.
      const root = tree[3] ? `${decodeURIComponent(tree[3])}/` : '';
      const all = [...commit.files].filter(([path]) => path.startsWith(root));
      if (all.length === 0) return json(404, { message: 'Not Found' });
      return json(200, {
        sha: commit.sha,
        truncated: all.length > limit,
        tree: all.slice(0, limit).map(([path, { mode, data }]) => ({
          path: path.slice(root.length),
          mode,
          type: mode === '160000' ? 'commit' : 'blob',
          ...(mode === '160000' ? {} : { size: data.length }),
        })),
      });
    }
    const raw = /^\/raw\/([^/]+\/[^/]+)\/([0-9a-f]+)\/(.+)$/.exec(url.pathname);
    const file =
      raw && find(raw[1]!, raw[2]!)?.files.get(raw[3]!.split('/').map(decodeURIComponent).join('/'));
    return file ? answer(200, file.data) : answer(404, 'Not Found');
  });

  return {
    ...running,
    apiUrl: `${new URL(running.url).origin}/api`,
    rawUrl: `${new URL(running.url).origin}/raw`,
    requests,
    commit(repo, files, branch = 'main') {
      const sha = createHash('sha1').update(`${repo}${branch}${count++}`).digest('hex');
      const key = `${repo}#${branch}`;
      const all = new Map(
        Object.entries(files).map(([path, file]) => {
          const { text = '', data, mode = '100644' } = typeof file === 'string' ? { text: file } : file;
          return [path, { mode, data: data ?? Buffer.from(text, 'utf8') }] as const;
        }),
      );
      branches.set(key, [...(branches.get(key) ?? []), { sha, files: all }]);
      return sha;
    },
    exhaust(resetInSeconds) {
      resetAt = Math.floor(Date.now() / 1000) + resetInSeconds;
    },
    cutTreesAt(entries) {
      limit = entries;
    },
    redirectTo(to) {
      redirect = to;
    },
  };
}

// A fixture MCP registry (Sprint 10) on 127.0.0.1, serving the real responses saved in
// `registry/` (Phase 0.4) plus a small echo server with two versions, in the official API's
// shapes (`/v0.1/servers`, `/versions`, `/versions/<version>`). It can be slow, answer 500 or an
// invalid body, "publish" a newer version, and it records every request's headers.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { listenFixture, type RunningFixture } from './http-common.js';

const FIXTURE_DIR = fileURLToPath(new URL('../registry/', import.meta.url));

interface Entry {
  server: { name: string; version: string; [key: string]: unknown };
  _meta: {
    'io.modelcontextprotocol.registry/official': {
      status: string;
      isLatest: boolean;
      [key: string]: unknown;
    };
  };
}

const meta = (status = 'active', isLatest = true) => ({
  'io.modelcontextprotocol.registry/official': {
    status,
    statusChangedAt: '2026-10-01T00:00:00Z',
    publishedAt: '2026-10-01T00:00:00Z',
    isLatest,
  },
});

/** The fixture echo server: npm, a secret token, a mode with a default; 1.1.0 adds a required region. */
export function echoEntry(version: string): Entry {
  const env: Record<string, unknown>[] = [
    { name: 'ECHO_TOKEN', description: 'Your echo token', isRequired: true, isSecret: true },
  ];
  if (version === '1.0.0') env.push({ name: 'ECHO_MODE', description: 'Echo mode', default: 'plain' });
  else env.push({ name: 'ECHO_REGION', description: 'The region', isRequired: true });
  return {
    server: {
      name: 'io.github.mcpier-fixture/echo',
      title: 'Echo fixture',
      description: 'Echoes what it is given (an MCPier test fixture).',
      version,
      websiteUrl: 'https://example.com/echo',
      repository: { url: 'https://github.com/mcpier-fixture/echo', source: 'github' },
      packages: [
        {
          registryType: 'npm',
          identifier: '@mcpier-fixture/echo',
          version,
          transport: { type: 'stdio' },
          environmentVariables: env,
        },
      ],
    },
    _meta: meta('active', true),
  };
}

export interface RegistryHost extends RunningFixture {
  /** The API base to give MCPier (`http://127.0.0.1:<port>/v0.1`). */
  base: string;
  /** Every request's path and query, oldest first. */
  requests(): string[];
  /** Make answers slow (milliseconds), fail with 500, or answer a body that is not JSON. */
  mode: { delayMs?: number; fail?: 'error' | 'invalid' };
  /** Adds a version; it becomes the latest. */
  publish(entry: Entry): void;
  /** Takes every version of a server away (undoes `publish`). */
  unpublish(name: string): void;
  /** Marks a server deprecated (or removes it: `deleted`). */
  setStatus(name: string, status: 'deprecated' | 'deleted' | 'active', message?: string): void;
}

export async function startRegistryHost(): Promise<RegistryHost> {
  const all: Entry[] = [];
  for (const file of readdirSync(FIXTURE_DIR).sort()) {
    if (!file.endsWith('.json') || file === 'list-page.json') continue;
    const parsed = JSON.parse(readFileSync(`${FIXTURE_DIR}${file}`, 'utf8')) as Entry | { servers: Entry[] };
    for (const entry of 'servers' in parsed ? parsed.servers : [parsed]) {
      if (
        !all.some(
          (known) => known.server.name === entry.server.name && known.server.version === entry.server.version,
        )
      ) {
        all.push(entry);
      }
    }
  }
  all.push(echoEntry('1.0.0'));
  const requests: string[] = [];
  const mode: RegistryHost['mode'] = {};
  const official = (entry: Entry) => entry._meta['io.modelcontextprotocol.registry/official'];
  const latest = (name: string) =>
    all.filter((entry) => entry.server.name === name).find((entry) => official(entry).isLatest);
  const json = (value: unknown, status = 200) =>
    new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });

  const fixture = await listenFixture(async (request) => {
    const url = new URL(request.url);
    requests.push(url.pathname + url.search);
    if (mode.delayMs) await new Promise((resolve) => setTimeout(resolve, mode.delayMs));
    if (mode.fail === 'error') return json({ title: 'Internal Server Error', status: 500 }, 500);
    if (mode.fail === 'invalid') return new Response('<html>not json</html>', { status: 200 });
    const path = url.pathname.replace(/^\/v0\.1/, '');
    const visible = (entry: Entry) => official(entry).status !== 'deleted';
    if (path === '/servers') {
      const search = url.searchParams.get('search')?.toLowerCase() ?? '';
      const since = url.searchParams.get('updated_since');
      const updated = (entry: Entry) =>
        Date.parse(String(official(entry).updatedAt ?? official(entry).publishedAt ?? '')) || 0;
      const limit = Number(url.searchParams.get('limit') ?? 30);
      const names = [...new Set(all.map((entry) => entry.server.name))].sort();
      const rows = names
        .map((name) => latest(name))
        .filter((entry): entry is Entry => entry !== undefined && visible(entry))
        .filter((entry) => entry.server.name.toLowerCase().includes(search))
        .filter((entry) => !since || updated(entry) >= Date.parse(since));
      const start = Number(url.searchParams.get('cursor') ?? 0);
      const page = rows.slice(start, start + limit);
      const next = start + limit < rows.length ? String(start + limit) : undefined;
      return json({ servers: page, metadata: { count: page.length, ...(next ? { nextCursor: next } : {}) } });
    }
    const match = /^\/servers\/([^/]+)\/versions(?:\/([^/]+))?$/.exec(path);
    if (match) {
      const name = decodeURIComponent(match[1]!);
      const versions = all.filter((entry) => entry.server.name === name && visible(entry));
      if (versions.length === 0)
        return json({ title: 'Not Found', status: 404, detail: 'Server not found' }, 404);
      if (!match[2]) return json({ servers: versions, metadata: { count: versions.length } });
      const version = decodeURIComponent(match[2]);
      const found =
        version === 'latest' ? latest(name) : versions.find((entry) => entry.server.version === version);
      return found && visible(found) ? json(found) : json({ title: 'Not Found', status: 404 }, 404);
    }
    return json({ title: 'Not Found', status: 404 }, 404);
  });

  return {
    ...fixture,
    base: `http://127.0.0.1:${fixture.port}/v0.1`,
    requests: () => [...requests],
    mode,
    publish(entry) {
      for (const known of all) if (known.server.name === entry.server.name) official(known).isLatest = false;
      all.push(entry);
    },
    unpublish(name) {
      for (let index = all.length - 1; index >= 0; index--) {
        if (all[index]!.server.name === name) all.splice(index, 1);
      }
    },
    setStatus(name, status, message) {
      for (const entry of all) {
        if (entry.server.name !== name) continue;
        official(entry).status = status;
        if (message) official(entry).statusMessage = message;
      }
    },
  };
}

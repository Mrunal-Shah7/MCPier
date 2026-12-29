// Sprint 10, Phase 4: the MCP registry (decisions 12 to 17). The client (search, details,
// versions, pagination, the 10-minute cache with a clock, silent failures with one log line, only
// the user agent and standard headers), the mapping (pinned npm, PyPI and remote; hidden types
// with reasons; deprecated; deleted never shown; PyPI disabled without uvx; the option order;
// variables), prefilling (names with suffixes, secrets only as references, missing required ones),
// and updates (the daily check, the badge state, the plan, required values, the rewrite,
// `updateCheck` off, deprecated and gone). Everything against the fixture registry host.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { echoEntry, startRegistryHost, type RegistryHost } from '@mcpier/test-fixtures';
import {
  ConfigService,
  createGatewayLogger,
  isOfficial,
  matchScore,
  publisherName,
  publisherOf,
  RegistryClient,
  RegistryService,
  RegistryUnavailableError,
  saveConfig,
} from '../src/index.js';

let host: RegistryHost;
const cleanups: (() => void)[] = [];
beforeAll(async () => {
  host = await startRegistryHost();
});
afterAll(async () => {
  for (const cleanup of cleanups) cleanup();
  await host.close();
});

async function setup(options: { uvx?: boolean; updateCheck?: boolean; servers?: unknown[] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'mcpier-registry-'));
  const log = createGatewayLogger({ file: join(dir, 'gateway.log') });
  await saveConfig(join(dir, 'config.json'), {
    settings: options.updateCheck === false ? { updateCheck: false } : {},
    servers: options.servers ?? [{ name: 'mcp-server', transport: 'stdio', command: 'x', args: [], env: {} }],
  } as never);
  const config = await ConfigService.load(join(dir, 'config.json'), log.logger, 10);
  const clock = { now: Date.parse('2026-10-28T10:00:00.000Z') };
  const client = new RegistryClient({
    baseUrl: host.base,
    version: '2.0.0',
    logger: log.logger,
    now: () => clock.now,
  });
  const service = new RegistryService({
    client,
    config,
    logger: log.logger,
    stateFile: join(dir, 'registry-check.json'),
    runtime: (command) =>
      command === 'uvx' && options.uvx === false ? undefined : `C:\\bin\\${command}.cmd`,
    enabled: () => config.config.settings.updateCheck !== false,
    now: () => clock.now,
  });
  cleanups.push(() => {
    service.close();
    config.close();
    log.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { dir, config, client, service, clock, log: () => readFileSync(join(dir, 'gateway.log'), 'utf8') };
}

describe('the registry client', () => {
  it('searches by name, pages with the cursor, and caches answers for 10 minutes', async () => {
    const t = await setup();
    const before = host.requests().length;
    const first = await t.client.search('ai.');
    expect(first.entries.length).toBeGreaterThan(0);
    await t.client.search('ai.');
    expect(host.requests().length).toBe(before + 1);
    t.clock.now += 11 * 60_000;
    await t.client.search('ai.');
    expect(host.requests().length).toBe(before + 2);
    expect(host.requests().at(-1)).toContain('version=latest');
    expect(host.requests().at(-1)).toContain('search=ai.');
  });

  it('pages: the next cursor gives the next rows', async () => {
    const t = await setup();
    const all = await t.client.search('');
    expect(all.nextCursor).toBeUndefined();
    const second = await t.client.search('', '3');
    expect(second.entries[0]!.server.name).toBe(all.entries[3]!.server.name);
  });

  it('details and versions', async () => {
    const t = await setup();
    expect((await t.client.version('ai.2kw/mcp-server')).server.version).toBe('8.0.3');
    expect((await t.client.versions('ai.2kw/mcp-server')).map((entry) => entry.server.version)).toEqual([
      '8.0.3',
      '7.3.2',
      '6.3.0',
    ]);
  });

  it('a slow answer, a 500 and an invalid body are one log line each and a short error', async () => {
    const t = await setup();
    const quick = new RegistryClient({
      baseUrl: host.base,
      version: '2.0.0',
      logger: createGatewayLogger({ file: join(t.dir, 'q.log') }).logger,
      timeoutMs: 100,
    });
    for (const mode of [{ delayMs: 400 }, { fail: 'error' as const }, { fail: 'invalid' as const }]) {
      Object.assign(host.mode, mode);
      await expect(quick.search(`x${Math.random()}`)).rejects.toBeInstanceOf(RegistryUnavailableError);
      host.mode.delayMs = undefined;
      host.mode.fail = undefined;
    }
    await new Promise((resolve) => setTimeout(resolve, 450));
    const lines = readFileSync(join(t.dir, 'q.log'), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(3);
    expect(lines.join('\n')).toMatch(/MCP registry (not reached|answer unusable)/);
  });

  it('sends only the user agent and the standard headers', async () => {
    const t = await setup();
    await t.client.version('ai.candlefeed/candlefeed-mcp');
    const headers = host.receivedHeaders().at(-1)!;
    expect(headers['user-agent']).toBe('MCPier/2.0.0');
    expect(Object.keys(headers).sort()).toEqual(['accept', 'connection', 'host', 'user-agent'].sort());
  });
});

describe('mapping', () => {
  it('npm, PyPI and remote produce the pinned command or URL, remote first', async () => {
    const t = await setup();
    const npm = await t.service.server('ai.2kw/mcp-server');
    expect(npm.options.map((option) => [option.kind, option.preview])).toEqual([
      ['npm', 'npx -y @2kw/ai-mcp-server@8.0.3'],
    ]);
    expect(
      npm.options[0]!.variables.map((variable) => [variable.key, variable.required, variable.secret]),
    ).toEqual([
      ['AI_2KW_API_KEY', true, true],
      ['AI_2KW_BASE_URL', false, false],
      ['AI_2KW_MEMORY', false, false],
    ]);
    const pypi = await t.service.server('ai.arsentev/contextburn');
    expect(pypi.options[0]).toMatchObject({
      kind: 'pypi',
      preview: 'uvx contextburn@0.2.1 mcp',
      available: true,
    });
    const both = await t.service.server('ai.anomalyarmor/armor-mcp');
    expect(both.options.map((option) => option.kind)).toEqual(['remote', 'pypi']);
    expect(both.options[0]!.preview).toBe('https://mcp.anomalyarmor.ai/mcp');
    const args = await t.service.server('ai.dinglebear/apprise-rmcp');
    expect(args.options[0]!.preview).toBe('npx -y apprise-rmcp@0.1.3 mcp');
    expect(args.options[0]!.variables.find((variable) => variable.key === 'APPRISE_URL')).toMatchObject({
      default: 'http://localhost:8000',
      required: false,
    });
    const template = await t.service.server('ai.biel/biel-ai');
    expect(template.options[0]!.preview).toBe('https://mcp.biel.ai/v2/{project_slug}/mcp');
    expect(template.options[0]!.variables.map((variable) => variable.id)).toContain('url.project_slug');
    expect(template.hiddenOptions).toEqual([{ kind: 'remote', reason: expect.stringContaining('SSE') }]);
    expect(npm.repositoryUrl ?? npm.websiteUrl).toBeDefined();
  });

  it('hides Docker-only, SSE-only and MCPB entries with their reason; deprecated is marked', async () => {
    const t = await setup();
    const search = await t.service.search('');
    const hidden = Object.fromEntries(search.hidden.map((result) => [result.name, result.hidden]));
    expect(hidden['ai.aliengiraffe/spotdb']).toContain('Docker');
    expect(hidden['ai.agentrapay/agentra']).toContain('SSE');
    expect(search.results.map((result) => result.name)).toContain('ai.autonomous.harness/harness');
    const harness = await t.service.server('ai.autonomous.harness/harness');
    expect(harness.hiddenOptions).toEqual([{ kind: 'mcpb', reason: expect.stringContaining('MCPB') }]);
    expect(search.results.find((result) => result.name === 'ai.agentplaybooks/agentplaybooks')).toMatchObject(
      { status: 'deprecated', namespace: 'ai.agentplaybooks' },
    );
  });

  it('a deleted server never appears', async () => {
    const t = await setup();
    host.setStatus('ai.candlefeed/candlefeed-mcp', 'deleted');
    try {
      const search = await t.service.search('candlefeed');
      expect([...search.results, ...search.hidden]).toEqual([]);
      await expect(t.service.server('ai.candlefeed/candlefeed-mcp', '0.1.5')).rejects.toThrow(
        'has no server',
      );
    } finally {
      host.setStatus('ai.candlefeed/candlefeed-mcp', 'active');
    }
  });

  it('PyPI is disabled when uvx is not found, with the fix', async () => {
    const t = await setup({ uvx: false });
    const option = (await t.service.server('ai.candlefeed/candlefeed-mcp')).options[0]!;
    expect(option).toMatchObject({
      kind: 'pypi',
      available: false,
      unavailable: expect.stringContaining('mcpier doctor'),
    });
    await expect(t.service.prefill({ name: 'ai.candlefeed/candlefeed-mcp' })).rejects.toThrow(
      'uvx was not found',
    );
  });
});

describe('prefilling an entry', () => {
  it('pins the version, records provenance, suffixes the name, and gives the notice', async () => {
    const t = await setup();
    const prefill = await t.service.prefill({ name: 'ai.2kw/mcp-server' });
    expect(prefill.entry).toMatchObject({
      name: 'mcp-server-2',
      description: expect.stringContaining('EU-hosted'),
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@2kw/ai-mcp-server@8.0.3'],
      env: {},
      registry: { name: 'ai.2kw/mcp-server', version: '8.0.3', option: 'npm' },
    });
    expect(prefill.missing).toEqual(['env:AI_2KW_API_KEY']);
    expect(prefill.notice).toBe(
      "Registry servers are published by their authors. MCPier doesn't review them. This will run: npx -y @2kw/ai-mcp-server@8.0.3",
    );
    const remote = await t.service.prefill({ name: 'ai.anomalyarmor/armor-mcp' });
    expect(remote.notice).toContain('This will connect to: https://mcp.anomalyarmor.ai/mcp');
  });

  it('a URL part without a value stays visible and is missing, never dropped', async () => {
    const t = await setup();
    const prefill = await t.service.prefill({ name: 'ai.biel/biel-ai' });
    expect(prefill.entry.url).toBe('https://mcp.biel.ai/v2/{project_slug}/mcp');
    expect(prefill.missing).toContain('url.project_slug');
    const filled = await t.service.prefill({
      name: 'ai.biel/biel-ai',
      values: { 'url.project_slug': 'docs' },
    });
    expect(filled.entry.url).toBe('https://mcp.biel.ai/v2/docs/mcp');
    expect(filled.missing).toEqual([]);
  });

  it('a secret variable takes only a reference; a plain value is refused without echoing it', async () => {
    const t = await setup();
    const plain = 'sk-PlainValueMustNotEcho';
    const error = (await t.service
      .prefill({ name: 'ai.2kw/mcp-server', values: { AI_2KW_API_KEY: plain } })
      .catch((caught: unknown) => caught)) as Error;
    expect(error.message).toContain('AI_2KW_API_KEY=secret:<name>');
    expect(error.message).toContain('mcpier secret set');
    expect(error.message).not.toContain(plain);
    const ok = await t.service.prefill({
      name: 'ai.2kw/mcp-server',
      values: { AI_2KW_API_KEY: 'secret:twokw-key', AI_2KW_MEMORY: 'true' },
    });
    expect(ok.entry.env).toEqual({ AI_2KW_API_KEY: 'secret:twokw-key', AI_2KW_MEMORY: 'true' });
    expect(ok.missing).toEqual([]);
    await expect(t.service.prefill({ name: 'ai.2kw/mcp-server', values: { NOPE: 'x' } })).rejects.toThrow(
      '"NOPE" is not a variable',
    );
  });
});

describe('updates', () => {
  const echo = (version = '1.0.0') => ({
    name: 'echo',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', `@mcpier-fixture/echo@${version}`],
    env: { ECHO_TOKEN: 'secret:echo-token', ECHO_MODE: 'loud', EXTRA: 'kept' },
    registry: { name: 'io.github.mcpier-fixture/echo', version, option: 'npm' },
  });

  it('the daily check finds a newer version; the plan lists variables added and removed; the update needs the new required one', async () => {
    const t = await setup({ servers: [echo()] });
    expect((await t.service.check()).servers).toEqual([
      expect.objectContaining({ server: 'echo', available: false, latest: '1.0.0' }),
    ]);
    host.publish(echoEntry('1.1.0'));
    const state = await t.service.check();
    expect(state.servers[0]).toMatchObject({ available: true, latest: '1.1.0' });
    expect(t.service.status().checkedAt).toBe('2026-10-28T10:00:00.000Z');
    const plan = await t.service.planUpdate('echo');
    expect(plan).toMatchObject({
      from: '1.0.0',
      to: '1.1.0',
      before: 'npx -y @mcpier-fixture/echo@1.0.0',
      after: 'npx -y @mcpier-fixture/echo@1.1.0',
      required: ['env:ECHO_REGION'],
    });
    expect(plan.added.map((variable) => variable.key)).toEqual(['ECHO_REGION']);
    expect(plan.removed.map((variable) => variable.key)).toEqual(['ECHO_MODE']);
    expect(plan.inputs.map((variable) => variable.key)).toEqual(['ECHO_REGION']);
    await expect(t.service.update('echo', {})).rejects.toThrow('needs a value for: ECHO_REGION');
    await t.service.update('echo', { values: { 'env:ECHO_REGION': 'eu' } });
    const saved = t.config.config.servers.find((server) => server.name === 'echo')!;
    expect(saved).toMatchObject({
      args: ['-y', '@mcpier-fixture/echo@1.1.0'],
      env: { ECHO_TOKEN: 'secret:echo-token', ECHO_REGION: 'eu', EXTRA: 'kept' },
      registry: { version: '1.1.0' },
    });
    expect(t.service.status().servers[0]).toMatchObject({ available: false });
  });

  it('a required variable that is still empty is asked for too, not only new ones', async () => {
    const t = await setup({ servers: [{ ...echo('1.0.0'), name: 'bare', env: {} }] });
    const plan = await t.service.planUpdate('bare', '1.1.0');
    expect(plan.inputs.map((variable) => variable.key).sort()).toEqual(['ECHO_REGION', 'ECHO_TOKEN']);
    expect(plan.required.sort()).toEqual(['env:ECHO_REGION', 'env:ECHO_TOKEN']);
  });

  it('updateCheck off makes no registry request', async () => {
    const t = await setup({ servers: [echo()], updateCheck: false });
    const before = host.requests().length;
    expect((await t.service.check()).enabled).toBe(false);
    expect(host.requests().length).toBe(before);
  });

  it('deprecated and gone show their note and no badge', async () => {
    const t = await setup({
      servers: [
        {
          ...echo(),
          name: 'old',
          registry: { name: 'ai.agentplaybooks/agentplaybooks', version: '0.9.0', option: 'remote' },
          transport: 'http',
          url: 'https://x',
          headers: {},
        },
        {
          ...echo(),
          name: 'gone',
          registry: { name: 'io.github.nobody/gone', version: '1.0.0', option: 'npm' },
        },
      ],
    });
    const state = await t.service.check();
    expect(state.servers.find((server) => server.server === 'old')).toMatchObject({
      available: false,
      note: expect.stringContaining('Deprecated'),
    });
    expect(state.servers.find((server) => server.server === 'gone')).toMatchObject({
      available: false,
      note: 'This server is no longer in the MCP registry.',
    });
  });
});

describe('search ranking (TR-028)', () => {
  const entry = (name: string, title?: string) => {
    const base = echoEntry('1.0.0');
    return { ...base, server: { ...base.server, name, ...(title ? { title } : { title: undefined }) } };
  };

  it('scores the server named for the text, then its publisher, then a name that starts with it', () => {
    const score = (name: string, title?: string) => matchScore(entry(name, title) as never, 'github');
    expect(score('io.github.github/github-mcp-server')).toBeGreaterThan(
      score('io.github.someone/github-notes'),
    );
    expect(score('io.github.someone/github-notes')).toBeGreaterThan(score('com.acme/mcp-for-github'));
    expect(score('com.acme/mcp-for-github')).toBeGreaterThan(score('com.acme/unrelated'));
    expect(score('com.acme/x', 'GitHub')).toBe(100 + 30);
  });

  it('knows who published an entry, and official ones by the list only (TR-098)', () => {
    for (const [name, publisher, own, official] of [
      ['io.github.getsentry/sentry-mcp', 'github.com/getsentry', 'getsentry', true],
      ['com.notion/mcp', 'notion.com', 'notion', true],
      ['com.figma.mcp/mcp', 'mcp.figma.com', 'figma', true],
      ['io.github.PagerDuty/pagerduty-mcp', 'github.com/PagerDuty', 'pagerduty', true],
      // Strangers with a fitting name.
      ['al.square/fiskalizimi', 'square.al', 'square', false],
      ['io.github.someone/github-mcp-server', 'github.com/someone', 'someone', false],
      // Names that a host gives to anybody are not the host's.
      ['app.vercel.shop/mcp', 'shop.vercel.app', 'shop', false],
      ['app.netlify.kb-1/kb', 'kb-1.netlify.app', 'kb-1', false],
      // A longer account that only begins like an official one.
      ['io.github.github-official/x', 'github.com/github-official', 'github-official', false],
      ['com.microsoft.evil/x', 'evil.microsoft.com', 'microsoft', false],
      ['odd', 'odd', '', false],
    ] as const) {
      expect(publisherOf(name), name).toBe(publisher);
      expect(publisherName(name), name).toBe(own);
      expect(isOfficial(name), name).toBe(official);
    }
  });

  it("the maker's server comes before servers named for it (TR-098)", () => {
    const first = (text: string, ...names: string[]) =>
      names
        .map((name) => [matchScore(entry(name) as never, text), name] as const)
        .sort((a, b) => b[0] - a[0])[0]![1];
    expect(first('sentry', 'com.mcparmory/sentry', 'io.github.getsentry/sentry-mcp')).toBe(
      'io.github.getsentry/sentry-mcp',
    );
    expect(first('jira', 'com.x/jira', 'com.atlassian/atlassian-mcp-server')).toBe(
      'com.atlassian/atlassian-mcp-server',
    );
    expect(
      first(
        'playwright',
        'com.pagespool/playwright',
        'com.microsoft/playwright-cloud',
        'io.github.microsoft/playwright-mcp',
      ),
    ).toBe('io.github.microsoft/playwright-mcp');
    // Not on the list: the publisher of that name, before a stranger's server of that name.
    expect(first('acme', 'io.github.x/acme', 'com.acme/tools')).toBe('com.acme/tools');
    // Official, but the maker of something else.
    expect(first('acme', 'com.microsoft/acme-connector', 'com.acme/tools')).toBe('com.acme/tools');
  });

  it("asks for the maker's own server when the first pages do not hold it, and lives without an answer (TR-098)", async () => {
    const t = await setup();
    const asked: string[] = [];
    let failing = false;
    const client = {
      search: async (text: string, cursor?: string) => {
        asked.push(text);
        if (text === '.github/') {
          if (failing) throw new RegistryUnavailableError();
          return {
            entries: [entry('io.github.github/github-mcp-server', 'GitHub'), entry('locker.github/catalog')],
          };
        }
        // Every account's name holds the text, and there is always more.
        const page = Number(cursor ?? 0);
        return {
          entries: Array.from({ length: 100 }, (_, i) => entry(`io.github.a${page}-${i}/github-mcp`)),
          nextCursor: String(page + 1),
        };
      },
      version: async (name: string) => {
        asked.push(name);
        if (failing) throw new RegistryUnavailableError();
        return entry(name);
      },
    };
    const service = new RegistryService({
      client: client as unknown as RegistryClient,
      config: t.config,
      logger: createGatewayLogger({ file: join(t.dir, 'makers.log') }).logger,
      stateFile: join(t.dir, 'makers.json'),
      runtime: (command) => `C:\\bin\\${command}.cmd`,
      enabled: () => false,
    });
    cleanups.push(() => service.close());
    const { results, nextCursor } = await service.search('github');
    expect(results[0]).toMatchObject({
      name: 'io.github.github/github-mcp-server',
      official: true,
      publisher: 'github.com/github',
    });
    expect(results.filter((result) => result.official)).toHaveLength(1);
    expect(nextCursor).toBe('ranked:30');
    expect(asked).toEqual(['github', 'github', 'github', '.github/']);
    // Several words, one of them the maker's.
    expect((await service.search('github echoes')).results[0]?.name).toBe(
      'io.github.github/github-mcp-server',
    );
    // Another word than the maker's name.
    expect((await service.search('jira')).results[0]?.name).toBe('com.atlassian/atlassian-mcp-server');
    failing = true;
    const without = await service.search('github');
    expect(without.results).toHaveLength(30);
    expect((await service.search('jira')).results).toHaveLength(30);
  });

  it('reads the first registry pages and puts the best fit first, paging the rest here', async () => {
    const t = await setup();
    const names = [
      ...Array.from({ length: 40 }, (_, i) => `ai.example${String(i).padStart(2, '0')}/tools-for-github`),
      'io.github.github/github-mcp-server',
    ];
    const asked: (string | undefined)[] = [];
    const client = {
      search: async (_text: string, cursor?: string, limit?: number) => {
        asked.push(`${cursor ?? ''}:${limit}`);
        return { entries: names.map((name) => entry(name)) };
      },
    };
    const service = new RegistryService({
      client: client as unknown as RegistryClient,
      config: t.config,
      logger: createGatewayLogger({ file: join(t.dir, 'ranked.log') }).logger,
      stateFile: join(t.dir, 'ranked.json'),
      runtime: (command) => `C:\\bin\\${command}.cmd`,
      enabled: () => false,
    });
    cleanups.push(() => service.close());
    const first = await service.search('github');
    expect(asked).toEqual([':100']);
    expect(first.results[0]!.name).toBe('io.github.github/github-mcp-server');
    expect(first.results).toHaveLength(30);
    expect(first.nextCursor).toBe('ranked:30');
    const second = await service.search('github', first.nextCursor);
    expect(second.results).toHaveLength(11);
    expect(second.nextCursor).toBeUndefined();
  });
});

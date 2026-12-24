// The gateway bugs of the debug run (change 025), one block per triage line. The number in each
// name is the bug's number in the change's build note. Each failed before its fix.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  accountEntry,
  API_PATHS,
  defaultConfig,
  PROFILE_PATHS,
  ServerEntrySchema,
  type AuthStatusResponse,
  type ProfileListResponse,
} from '@mcpier/shared';
import { echoEntry, fixtureScripts, startRegistryHost } from '@mcpier/test-fixtures';
import {
  ApprovalService,
  APPROVAL_TTL_MS,
  CallLog,
  ConfigService,
  createGatewayLogger,
  getPlatform,
  openDatabase,
  queryWords,
  RegistryClient,
  RegistryService,
  saveConfig,
  type CallEvent,
} from '../src/index.js';
import { pointsAtMcpier } from '../src/clients/recognise.js';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  waitUntil,
  type TestGateway,
} from '../../../test/helpers/gateway.js';
import { OAUTH_SERVER, startOAuthWorld, type OAuthWorld } from '../../../test/helpers/oauth.js';

const { processes } = getPlatform();
const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'mcpier-debug-run-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function gatewayWith(config: Record<string, unknown>, timing = {}): Promise<TestGateway> {
  const t = await startTestGateway({ config: config as never, timing: { ...FAST_TIMING, ...timing } });
  cleanups.push(() => t.cleanup());
  return t;
}

async function api<T>(t: TestGateway, method: string, path: string, body?: unknown) {
  const response = await fetch(`http://127.0.0.1:${t.port}${path}`, {
    method,
    headers: { authorization: `Bearer ${t.token}`, 'content-type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, json: (text ? JSON.parse(text) : {}) as T, text };
}

const stdio = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  transport: 'stdio' as const,
  command: process.execPath,
  args: [fixtureScripts.stdio],
  ...extra,
});

/** A process that never answers, and writes its pid to a new file in `dir`. */
const silent = (name: string, dir: string, extra: Record<string, unknown> = {}) =>
  stdio(name, {
    args: [
      '-e',
      `require('fs').writeFileSync(require('path').join(${JSON.stringify(dir)}, String(process.pid)), ''); setInterval(() => {}, 1000)`,
    ],
    startupTimeoutMs: 60_000,
    ...extra,
  });

/** An MCP server that does one thing at a time: a call blocks it, and it can skip its first pings. */
function singleThreaded(dir: string, skipPings = 0): string {
  const file = join(dir, 'single.cjs');
  writeFileSync(
    file,
    `let pings = 0;
const send = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n');
require('readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  if (m.method === 'initialize') send(m.id, { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'single', version: '1' } });
  else if (m.method === 'tools/list') send(m.id, { tools: [{ name: 'work', inputSchema: { type: 'object' } }] });
  else if (m.method === 'ping') { if (++pings > ${skipPings}) send(m.id, {}); }
  else if (m.method === 'tools/call') { const end = Date.now() + 1500; while (Date.now() < end); send(m.id, { content: [{ type: 'text', text: 'done' }] }); }
}).on('close', () => process.exit(0));
`,
  );
  return file;
}

describe('server lifecycle (TR-059)', () => {
  it('5: stopping, restarting or removing a server that is still starting ends its process', async () => {
    const dir = tempDir();
    const t = await gatewayWith({ servers: [silent('stuck', dir)] });
    const { manager } = t.gateway;
    const pids = () => readdirSync(dir).map(Number);
    await waitUntil(() => pids().length === 1, 15_000);
    void manager.restart('stuck');
    await waitUntil(() => pids().length === 2, 15_000);
    await manager.stop('stuck');
    await waitUntil(() => pids().every((pid) => !processes.isAlive(pid)), 10_000);
    expect(manager.status('stuck').state).toBe('stopped');
  });

  it('6: a server disabled while it restarts stays stopped', async () => {
    const t = await gatewayWith({ servers: [stdio('files')] });
    const { manager, config } = t.gateway;
    await waitForStatus(t.gateway, 'files', 'ready');
    const restarting = manager.restart('files');
    await config.update((draft) => {
      draft.servers[0]!.enabled = false;
    });
    await restarting;
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(manager.status('files').state).toBe('stopped');
  });

  it('7: a health check never ends a call, and one missed check does not drop the server', async () => {
    const dir = tempDir();
    const t = await gatewayWith(
      { servers: [stdio('single', { args: [singleThreaded(dir, 1)] })] },
      { healthIntervalMs: 100, healthTimeoutMs: 200 },
    );
    const { manager } = t.gateway;
    await waitForStatus(t.gateway, 'single', 'ready');
    const seen: string[] = [];
    manager.on('status', (_name, info) => seen.push(info.state));
    const outcome = await manager.callTool('single__work', {});
    expect(outcome.kind === 'result' && outcome.result.content).toEqual([{ type: 'text', text: 'done' }]);
    // Its first ping goes unanswered; the check made again right after is answered.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(seen).toEqual([]);
  });

  it('23, 51: a secret restarts only what uses it, never a stopped or disabled server, and says which', async () => {
    const t = await gatewayWith({
      servers: [
        stdio('files', {
          env: { WHO: 'me' },
          accounts: [{ name: 'work', env: { WHO: 'secret:files-work' } }],
        }),
        stdio('off', { enabled: false, env: { WHO: 'secret:files-work' } }),
        stdio('halted', { env: { WHO: 'secret:files-work' } }),
      ],
    });
    await t.secrets.set('files-work', 'one');
    const { manager } = t.gateway;
    await waitForStatus(t.gateway, 'files', 'ready');
    await manager.stop('halted');
    const pid = manager.pid('files');
    const first = await api<{ restarted: string[] }>(t, 'PUT', API_PATHS.secret('files-work'), {
      value: 'two',
    });
    expect(first.json.restarted).toEqual([]);
    expect(manager.pid('files')).toBe(pid);
    expect(manager.status('halted').state).toBe('stopped');
    // Once the account runs, its own connection restarts; the server's own does not.
    await manager.useAccount('files', 'work');
    const second = await api<{ restarted: string[] }>(t, 'PUT', API_PATHS.secret('files-work'), {
      value: 'three',
    });
    expect(second.json.restarted).toEqual(['files']);
    expect(manager.pid('files')).toBe(pid);
  });

  it("53: a removed server's log goes with it", async () => {
    const t = await gatewayWith({ servers: [stdio('files')] });
    await waitForStatus(t.gateway, 'files', 'ready');
    const log = join(t.home.paths.logsDir, 'files.log');
    expect(existsSync(log)).toBe(true);
    await api(t, 'DELETE', API_PATHS.server('files'));
    await waitUntil(() => !existsSync(log), 10_000);
  });
});

describe('accounts and sign-in (TR-060)', () => {
  it('1: "default" is the server\'s own account, also when another one is its default', async () => {
    const t = await gatewayWith({
      servers: [
        stdio('files', {
          env: { WHO: 'personal' },
          defaultAccount: 'work',
          accounts: [{ name: 'work', env: { WHO: 'work' } }],
        }),
      ],
      profiles: [{ name: 'own', servers: ['files'], accounts: { files: { only: ['default'] } } }],
    });
    await waitForStatus(t.gateway, 'files', 'ready');
    const who = async (body: Record<string, unknown>) =>
      (
        await api(t, 'POST', '/api/tools/files__env_echo/test', {
          arguments: { name: 'WHO' },
          mode: 'model',
          ...body,
        })
      ).text;
    expect(await who({ account: 'default' })).toContain('personal');
    expect(await who({})).toContain('"text":"work"');
    // A profile limited to the server's own account never reaches the other one.
    expect(await who({ profile: 'own' })).toContain('personal');
  });

  it('19: a header replaces the same header in any case, and is refused twice on save', async () => {
    const entry = ServerEntrySchema.parse({
      name: 'api',
      transport: 'http',
      url: 'https://x.example/mcp',
      headers: { Authorization: 'Bearer a', 'X-Team': 't' },
      accounts: [{ name: 'work', headers: { authorization: 'Bearer b' } }],
    });
    expect((accountEntry(entry, 'work') as { headers: unknown }).headers).toEqual({
      'X-Team': 't',
      authorization: 'Bearer b',
    });
    const t = await gatewayWith({ servers: [] });
    const twice = { headers: { Authorization: 'a', authorization: 'b' }, enabled: false };
    const add = await api(t, 'POST', API_PATHS.servers, { ...entry, accounts: undefined, ...twice });
    expect(add.status).toBe(400);
    expect(add.text).toContain('is given twice');
    await api(t, 'POST', API_PATHS.servers, { ...entry, enabled: false });
    expect((await api(t, 'PATCH', API_PATHS.server('api'), twice)).status).toBe(400);
  });

  it('34: an account\'s own OAuth client counts without an "auth" of its own', () => {
    const entry = ServerEntrySchema.parse({
      name: 'api',
      transport: 'http',
      url: 'https://x.example/mcp',
      auth: 'oauth',
      oauth: { clientId: 'server' },
      accounts: [{ name: 'work', oauth: { clientId: 'mine' } }],
    });
    expect((accountEntry(entry, 'work') as { oauth?: unknown }).oauth).toEqual({ clientId: 'mine' });
  });

  it('20: deleting an OAuth server revokes its sign-in', async () => {
    const world: OAuthWorld = await startOAuthWorld();
    cleanups.push(() => world.close());
    await world.signIn();
    expect((await world.api('DELETE', API_PATHS.server(OAUTH_SERVER))).status).toBe(200);
    expect(world.fixture.log.revocations.length).toBeGreaterThan(0);
  });

  it('16: a client the provider no longer knows is registered again', async () => {
    const world = await startOAuthWorld();
    cleanups.push(() => world.close());
    // It answers so on the way back.
    await world.signIn();
    await world.api('POST', `/api/servers/${OAUTH_SERVER}/auth/logout`);
    expect(world.fixture.log.registrations).toHaveLength(1);
    world.fixture.options.rejectAuthorization = { error: 'invalid_client' };
    const page = await world.finish((await world.startSignIn()).authorizationUrl);
    expect(page.html).toContain('registers itself again');
    delete world.fixture.options.rejectAuthorization;
    await world.signIn();
    expect(world.fixture.log.registrations).toHaveLength(2);
    // It says so on its own page and never comes back: the third try registers again.
    await world.api('POST', `/api/servers/${OAUTH_SERVER}/auth/logout`);
    for (let n = 0; n < 2; n++) await world.startSignIn();
    expect(world.fixture.log.registrations).toHaveLength(2);
    await world.startSignIn();
    expect(world.fixture.log.registrations).toHaveLength(3);
    const status = await world.api<AuthStatusResponse>('GET', `/api/servers/${OAUTH_SERVER}/auth`);
    expect(status.body.status.signedIn).toBe(false);
  });
});

describe('profiles (TR-061)', () => {
  const config = {
    servers: [
      stdio('files', {
        enabled: false,
        env: { WHO: 'a' },
        accounts: [
          { name: 'work', env: { WHO: 'b' } },
          { name: 'club', env: { WHO: 'c' } },
        ],
      }),
    ],
    profiles: [
      { name: 'both', servers: ['files'], accounts: { files: { default: 'work', only: ['work', 'club'] } } },
      { name: 'one', servers: ['files'], accounts: { files: { only: ['club'] } } },
    ],
  };
  const rules = async (t: TestGateway, name: string) =>
    (await api<ProfileListResponse>(t, 'GET', PROFILE_PATHS.list)).json.profiles.find(
      (profile) => profile.name === name,
    );

  it('10: removing an account cleans the rules, and never opens a profile to other accounts', async () => {
    const t = await gatewayWith(config);
    expect((await api(t, 'DELETE', '/api/servers/files/accounts/work')).status).toBe(200);
    expect((await rules(t, 'both'))?.accounts).toEqual({ files: { only: ['club'] } });
    const refused = await api(t, 'DELETE', '/api/servers/files/accounts/club');
    expect(refused.status).toBe(409);
    expect(refused.text).toContain('\\"one\\"');
    expect((await rules(t, 'one'))?.accounts).toEqual({ files: { only: ['club'] } });
  });

  it('11: deleting a server leaves no rule behind, so no config warning', async () => {
    const t = await gatewayWith(config);
    await api(t, 'DELETE', API_PATHS.server('files'));
    expect(t.gateway.config.warnings).toBeUndefined();
    expect(readFileSync(t.home.paths.config, 'utf8')).not.toContain('"accounts"');
  });
});

describe('clients and registry (TR-062)', () => {
  it('14: another local server at /mcp is not taken for MCPier', () => {
    const at = (url: string) => pointsAtMcpier({ url }, 47800);
    expect(at('http://localhost:3000/mcp')).toBeUndefined();
    expect(at('http://127.0.0.1:47800/mcp')).toMatchObject({ profile: 'default' });
    expect(at('http://127.0.0.1:47111/mcp/p/work')).toMatchObject({ profile: 'work' });
  });

  async function registry(servers: unknown[]) {
    const host = await startRegistryHost();
    const dir = tempDir();
    const log = createGatewayLogger({ file: join(dir, 'gateway.log') });
    await saveConfig(join(dir, 'config.json'), { settings: {}, servers } as never);
    const config = await ConfigService.load(join(dir, 'config.json'), log.logger, 10);
    const service = new RegistryService({
      client: new RegistryClient({ baseUrl: host.base, version: '2.0.0', logger: log.logger }),
      config,
      logger: log.logger,
      stateFile: join(dir, 'registry-check.json'),
      runtime: (command) => `C:\\bin\\${command}.cmd`,
      enabled: () => true,
    });
    cleanups.push(() => {
      service.close();
      config.close();
      log.close();
      return host.close();
    });
    return { host, service, config };
  }

  const NAME = 'io.github.mcpier-fixture/echo';
  it('37: an update keeps the arguments and the command the user set', async () => {
    const start = await registry([]);
    const { entry } = await start.service.prefill({
      name: NAME,
      version: '1.0.0',
      values: { ECHO_TOKEN: 'secret:echo' },
      as: 'echo',
    });
    const mine = {
      ...entry,
      command: 'C:\\my\\npx.cmd',
      args: [...(entry.args as string[]), '--mine', 'yes'],
    };
    const t = await registry([mine]);
    t.host.publish(echoEntry('1.1.0'));
    const plan = await t.service.planUpdate('echo', '1.1.0');
    expect(plan.after).toContain('--mine yes');
    const saved = await t.service.update('echo', { to: '1.1.0', values: { ECHO_REGION: 'eu' } });
    expect(saved).toMatchObject({ command: 'C:\\my\\npx.cmd' });
    const args = (saved as { args: string[] }).args;
    expect(args.slice(-2)).toEqual(['--mine', 'yes']);
    expect(args.join(' ')).toContain('@1.1.0');
    expect(args.join(' ')).not.toContain('@1.0.0');
  });

  it('47: words with a space between them find names that join them', async () => {
    const { service } = await registry([]);
    const found = await service.search('mcpier echo');
    expect(found.results.map((result) => result.name)).toContain(NAME);
    expect((await service.search('mcpier nothinglikethis')).results).toEqual([]);
  });

  it('31, 58: a check is about one registry entry, and one that reached nothing is not a check', async () => {
    const entry = (name: string) => ({
      ...stdio('echo'),
      registry: { name, version: '1.0.0', option: 'npm' },
    });
    const { host, service, config } = await registry([entry(NAME)]);
    host.publish(echoEntry('1.1.0'));
    host.mode.fail = 'error';
    await service.check();
    expect(service.status().checkedAt).toBeUndefined();
    delete host.mode.fail;
    await service.check();
    expect(service.status().servers[0]).toMatchObject({ available: true });
    await config.update((draft) => {
      draft.servers[0] = entry('io.github.someone/else') as never;
    });
    expect(service.status().servers[0]).toMatchObject({ available: false });
  });
});

describe('search, call log and approvals (TR-063, TR-066)', () => {
  it('21: a lone symbol is not a word of the query', () => {
    expect(queryWords('echo ?')).toEqual(['echo']);
    expect(queryWords('text & back')).toEqual(['text', 'back']);
  });

  it('30: a database that is only locked is left alone', () => {
    const dir = tempDir();
    const file = join(dir, 'mcpier.db');
    writeFileSync(file, 'the calls so far');
    const log = createGatewayLogger({ file: join(dir, 'test.log') });
    const busy = Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' });
    const opened = openDatabase(file, log.logger, () => {
      throw busy;
    });
    log.close();
    expect(opened.db).toBeUndefined();
    expect(opened.movedTo).toBeUndefined();
    expect(opened.problem).toContain('left as it is');
    expect(readFileSync(file, 'utf8')).toBe('the calls so far');
  });

  it('22: account and outcome filters find the calls inside a script', () => {
    const dir = tempDir();
    mkdirSync(dir, { recursive: true });
    const log = createGatewayLogger({ file: join(dir, 'test.log') });
    const { db } = openDatabase(join(dir, 'mcpier.db'), log.logger);
    const calls = new CallLog(db!, { settings: () => defaultConfig().settings, logger: log.logger });
    const event = (extra: Partial<CallEvent>): CallEvent => ({
      at: new Date().toISOString(),
      client: { name: 'agent' },
      era: 'modern',
      tool: 'files__read',
      server: 'files',
      durationMs: 1,
      outcome: 'ok',
      ...extra,
    });
    calls.toolCalled(event({ id: 1, tool: 'execute', server: undefined, script: true }));
    calls.toolCalled(event({ id: 2, parentId: 1, account: 'work', outcome: 'tool_error' }));
    calls.toolCalled(event({ id: 3 }));
    const ids = (filter: Parameters<CallLog['listCalls']>[0]) =>
      calls.listCalls(filter).calls.map((call) => call.id);
    expect(ids({ account: 'work' })).toEqual([2]);
    expect(ids({ outcome: 'tool_error' })).toEqual([2]);
    expect(ids({ account: 'default' })).toEqual([3]);
    expect(ids({})).toEqual([3, 1]);
    db!.close();
    log.close();
  });

  it('33: an unanswered request says it is gone when its time is up', async () => {
    let now = 1_000;
    const approvals = new ApprovalService(() => now);
    const seen: number[] = [];
    approvals.on('changed', (pending) => seen.push(pending));
    void approvals.request(
      { tool: 'a__b', server: 'a', client: {}, arguments: {}, argsHash: 'x', destructive: false },
      0,
    );
    now += APPROVAL_TTL_MS - 20;
    // Another change plans the expiry again, now 20 ms away.
    approvals.allowAlways(undefined, 'c__d');
    now += 40;
    await waitUntil(() => seen.at(-1) === 0, 5_000);
  });
});

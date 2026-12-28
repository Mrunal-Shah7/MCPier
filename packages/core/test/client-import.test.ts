// Sprint 10, Phase 2: Import from a client (decision 9). For each client: stdio and HTTP servers,
// a plain token in an env, a bearer header and an OAuth block go through the existing importer;
// secrets land in the (fake) secret store and nowhere else; keep is the default; keep some and
// remove some in one Import (one backup, one write); a failure at the MCPier step writes nothing
// to the client; a failed client write leaves the servers in MCPier; Undo restores the client and
// leaves the servers in MCPier.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { connectSnippet, DUPLICATE_NOTE, type ClientId } from '@mcpier/shared';
import {
  ClientService,
  ConfigService,
  createClientImporter,
  createGatewayLogger,
  FakeFileSecurity,
  FakeSecretStore,
  saveConfig,
} from '../src/index.js';
import { CLIENTS_HERE, containerOf, JSON_CLIENT, createClientRoot } from '../../../test/helpers/clients.js';

const TOKEN = 'ghp_ImportedEnvToken1234567';
const BEARER = 'sk_live_ImportedBearer98765';
const CLIENT_SECRET = 'oauth-client-secret-ImportMe-55';
const VALUES = [TOKEN, BEARER, CLIENT_SECRET];
const cleanups: (() => Promise<void> | void)[] = [];
afterAll(async () => {
  for (const cleanup of cleanups) await cleanup();
});

async function setup(options: { failConfig?: boolean } = {}) {
  const clients = createClientRoot();
  const dataDir = mkdtempSync(join(tmpdir(), 'mcpier-import-'));
  const configFile = join(dataDir, 'config.json');
  await saveConfig(configFile, {
    servers: [{ name: 'github', transport: 'stdio', command: 'x', args: [], env: {} }],
    profiles: [{ name: 'work', servers: [] }],
  } as never);
  const log = createGatewayLogger({ file: join(dataDir, 'gateway.log') });
  const config = await ConfigService.load(configFile, log.logger, 10);
  if (options.failConfig) {
    config.update = async () => {
      throw new Error('config.json could not be written');
    };
  }
  const secrets = new FakeSecretStore();
  await secrets.set('linear-api-key', 'existing-value-never-overwritten');
  const changed: string[][] = [];
  const faults: { afterWrite?: (file: string) => void } = {};
  const service = new ClientService({
    dataDir,
    env: clients.env,
    files: new FakeFileSecurity(),
    logger: log.logger,
    faults,
    profiles: () => config.profiles.map((profile) => profile.name),
    expected: (client, profile) =>
      connectSnippet(client, {
        nodePath: 'C:\\node\\node.exe',
        cliEntry: 'C:\\m\\mcpier.js',
        port: 47911,
        profile,
      }).entry!,
    importer: createClientImporter({
      config,
      secrets,
      logger: log.logger,
      secretsChanged: (names) => changed.push(names),
    }),
  });
  cleanups.push(async () => {
    config.close();
    log.close();
    clients.cleanup();
    rmSync(dataDir, { recursive: true, force: true });
  });
  return {
    clients,
    dataDir,
    configFile,
    config,
    secrets,
    service,
    changed,
    faults,
    logFile: join(dataDir, 'gateway.log'),
  };
}

const servers = {
  github: {
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-github'],
    env: { GITHUB_TOKEN: TOKEN },
  },
  linear: { url: 'https://mcp.linear.app/mcp', headers: { Authorization: `Bearer ${BEARER}` } },
  notion: {
    url: 'https://mcp.notion.com/mcp',
    oauth: { clientId: 'abc', clientSecret: CLIENT_SECRET, scopes: 'read write' },
  },
  local: { command: './run.cmd', args: ['--x'] },
};

function fileFor(client: ClientId): string {
  if (client === 'codex') {
    return [
      '# codex',
      '[mcp_servers.github]',
      'command = "npx"',
      'args = ["-y", "@modelcontextprotocol/server-github"]',
      '',
      '[mcp_servers.github.env]',
      `GITHUB_TOKEN = "${TOKEN}"`,
      '',
      '[mcp_servers.linear]',
      'url = "https://mcp.linear.app/mcp"',
      `http_headers = { Authorization = "Bearer ${BEARER}" }`,
      '',
      '[mcp_servers.local]',
      'command = "./run.cmd"',
      'args = ["--x"]',
      '',
    ].join('\n');
  }
  return JSON.stringify({ [containerOf(client)]: serversOf(client) }, null, 2);
}

/** The same four servers in each client's own words. */
function serversOf(client: ClientId): Record<string, Record<string, unknown>> {
  if (client === 'vscode' || client === 'copilot')
    return { ...servers, linear: { type: 'http', ...servers.linear } };
  if (client === 'cline')
    return {
      ...servers,
      linear: { type: 'streamableHttp', ...servers.linear },
      notion: { type: 'streamableHttp', ...servers.notion },
    };
  if (client === 'devin') return { ...servers, linear: { transport: 'http', ...servers.linear } };
  if (client === 'opencode')
    return {
      github: {
        type: 'local',
        command: [servers.github.command, ...servers.github.args],
        environment: servers.github.env,
        enabled: true,
      },
      linear: { type: 'remote', ...servers.linear },
      notion: { type: 'remote', ...servers.notion },
      local: { type: 'local', command: [servers.local.command, ...servers.local.args] },
    };
  return servers;
}

const CLIENTS = CLIENTS_HERE;

describe('Import from a client', () => {
  it.each(CLIENTS)(
    '%s: the preview, keep by default, then keep some and remove some in one write',
    async (client) => {
      const t = await setup();
      const original = fileFor(client);
      t.clients.write(client, original);
      const preview = await t.service.planImport(client, { profiles: ['work'] });
      const byKey = Object.fromEntries(preview.servers!.map((server) => [server.key, server]));
      expect(byKey.github).toMatchObject({
        name: 'github-2',
        transport: 'stdio',
        secrets: true,
        action: 'keep',
        selected: true,
        profiles: ['work'],
      });
      expect(byKey.linear).toMatchObject({
        name: 'linear',
        transport: 'http',
        secrets: true,
        action: 'keep',
      });
      expect(byKey.local).toMatchObject({ workingFolder: true, secrets: false });
      if (client !== 'codex') expect(byKey.notion).toMatchObject({ oauth: true, secrets: true });
      expect(preview).toMatchObject({ added: ['mcpier-work'], removed: [] });
      expect(JSON.stringify(preview)).not.toMatch(new RegExp(VALUES.join('|')));

      // Keep github and local, remove linear (and notion where it exists).
      const remove = client === 'codex' ? ['linear'] : ['linear', 'notion'];
      const plan = await t.service.planImport(client, { profiles: ['work'], remove });
      expect(plan.removed).toEqual(remove);
      const result = await t.service.confirm(plan.planId);
      expect(result.servers).toEqual(expect.arrayContaining(['github-2', 'linear', 'local']));

      // MCPier: the servers with references, in the profile; the secrets in the store only.
      const saved = readFileSync(t.configFile, 'utf8');
      expect(saved).toContain('secret:github-2-github-token');
      expect(saved).toContain('Bearer secret:linear-authorization');
      expect(saved).not.toMatch(new RegExp(VALUES.join('|')));
      expect(await t.secrets.get('github-2-github-token')).toBe(TOKEN);
      expect(await t.secrets.get('linear-authorization')).toBe(BEARER);
      expect(await t.secrets.get('linear-api-key')).toBe('existing-value-never-overwritten');
      if (client !== 'codex') expect(await t.secrets.get('notion-client-secret')).toBe(CLIENT_SECRET);
      expect(t.config.profiles.find((profile) => profile.name === 'work')?.servers).toEqual(
        expect.arrayContaining(['github-2', 'linear', 'local']),
      );

      // The client: one backup, MCPier's entry added, the removed ones gone, the kept ones untouched.
      const backups = t.service.backups(client);
      expect(backups).toHaveLength(1);
      const after = t.clients.read(client);
      if (client === 'codex') {
        expect(after).toContain(original.slice(0, original.indexOf('[mcp_servers.linear]')));
        expect(after).not.toContain('linear');
        expect(after).toContain('[mcp_servers.local]\ncommand = "./run.cmd"');
      } else {
        const parsed = JSON.parse(after) as Record<string, Record<string, unknown>>;
        const map = parsed[containerOf(client)]!;
        expect(Object.keys(map).sort()).toEqual(['github', 'local', 'mcpier-work']);
        expect(map.github).toEqual(serversOf(client).github);
      }
      // Nothing else holds a value: history, log.
      const elsewhere = readFileSync(t.service.changesFile, 'utf8') + readFileSync(t.logFile, 'utf8');
      expect(elsewhere).not.toMatch(new RegExp(VALUES.join('|')));
      expect(readdirSync(t.service.backupDir(t.service.target(client))).join(' ')).not.toMatch(
        new RegExp(VALUES.join('|')),
      );
    },
  );

  it('keeping any server adds the one-line duplicate note; removing all of them does not', async () => {
    const t = await setup();
    t.clients.write('cursor', fileFor('cursor'));
    expect((await t.service.planImport('cursor')).notes).toContain(DUPLICATE_NOTE);
    const all = await t.service.planImport('cursor', { remove: ['github', 'linear', 'notion', 'local'] });
    expect(all.notes).not.toContain(DUPLICATE_NOTE);
  });

  it('a server that holds a placeholder is left out with the reason, and stays in the client (TR-067)', async () => {
    const t = await setup();
    const held = { url: 'https://held.example/mcp', headers: { Authorization: 'Bearer ${input:token}' } };
    const block = { mcpServers: { held, linear: servers.linear } };
    t.clients.write('cursor', JSON.stringify(block, null, 2));
    const plan = await t.service.planImport('cursor', { remove: ['held', 'linear'] });
    const byKey = Object.fromEntries(plan.servers!.map((server) => [server.key, server]));
    expect(byKey.held).toMatchObject({
      transport: 'http',
      selected: false,
      secrets: false,
      error: 'Authorization holds the placeholder ${input:token}: put the real value in its place.',
    });
    expect((await t.service.confirm(plan.planId)).servers).toEqual(['linear']);
    const after = JSON.parse(t.clients.read('cursor')) as { mcpServers: Record<string, unknown> };
    expect(after.mcpServers.held).toEqual(held);
    expect(after.mcpServers).not.toHaveProperty('linear');
    expect((await t.secrets.listNames()).sort()).toEqual(['linear-api-key', 'linear-authorization']);
  });

  it.each([
    [
      'devin',
      {
        off: { command: 'npx', args: ['-y', 'x'], disabled: true },
        old: { url: 'https://old.example/sse', transport: 'sse' },
        mcpier: { url: 'http://127.0.0.1:47911/mcp', transport: 'http' },
        used: { url: 'https://u.example/mcp', disabledTools: ['a'] },
      },
      { used: ['disabledTools'] },
    ],
    [
      'cline',
      {
        off: { command: 'npx', args: ['-y', 'x'], disabled: true },
        old: { type: 'sse', url: 'https://old.example/sse' },
        untyped: { url: 'https://untyped.example/mcp' },
        mcpier: { type: 'streamableHttp', url: 'http://127.0.0.1:47911/mcp' },
        used: { type: 'streamableHttp', url: 'https://u.example/mcp', autoApprove: ['a'], timeout: 60 },
      },
      { used: ['autoApprove', 'timeout'] },
    ],
    [
      'copilot',
      {
        // GitHub's own word for stdio, and what all tools are.
        off: { type: 'local', command: 'npx', args: ['-y', 'x'], tools: ['*'], disabled: true },
        old: { type: 'sse', url: 'https://old.example/sse', tools: ['*'] },
        mcpier: { type: 'http', url: 'http://127.0.0.1:47911/mcp', tools: ['*'] },
        used: { type: 'http', url: 'https://u.example/mcp', tools: ['a'] },
      },
      { used: ['tools'] },
    ],
    [
      'opencode',
      {
        off: { type: 'local', command: ['npx', '-y', 'x'], enabled: false },
        held: { type: 'remote', url: 'https://held.example/mcp', headers: { Key: '{env:HELD_KEY}' } },
        file: { type: 'local', command: ['npx', '{file:~/x}'] },
        mcpier: { type: 'remote', url: 'http://127.0.0.1:47911/mcp' },
        used: { type: 'local', command: ['u'], environment: { A: 'b' }, cwd: 'C:\\x', timeout: 5 },
      },
      { used: ['cwd', 'timeout'] },
    ],
  ] as [ClientId, Record<string, Record<string, unknown>>, Record<string, string[]>][])(
    "%s: its own fields; what cannot come is left out with a reason, and MCPier's entry is not offered",
    async (client, entries, ignored) => {
      const t = await setup();
      const text = JSON.stringify({ [containerOf(client)]: entries }, null, 2);
      t.clients.write(client, text);
      const plan = await t.service.planImport(client, {
        remove: Object.keys(entries).filter((k) => k !== 'mcpier'),
      });
      const byKey = Object.fromEntries(plan.servers!.map((server) => [server.key, server]));
      expect(byKey).not.toHaveProperty('mcpier');
      expect(byKey.used!.ignored).toEqual(ignored.used);
      const left = Object.keys(byKey).filter((key) => byKey[key]!.error);
      if (client === 'opencode') {
        expect(left.sort()).toEqual(['file', 'held']);
        expect(byKey.held).toMatchObject({
          transport: 'http',
          selected: false,
          error: 'Key holds the placeholder {env:HELD_KEY}: put the real value in its place.',
        });
        expect(byKey.file!.error).toBe(
          'command holds the placeholder {file:~/x}: put the real value in its place.',
        );
      } else {
        expect(left.sort()).toEqual(client === 'cline' ? ['old', 'untyped'] : ['old']);
        for (const key of left) expect(byKey[key]!.error).toContain('deprecated HTTP+SSE transport');
      }
      expect((await t.service.confirm(plan.planId)).servers!.sort()).toEqual(['off', 'used']);
      const saved = t.config.config.servers;
      expect(saved.find((server) => server.name === 'off')).toMatchObject({
        enabled: false,
        transport: 'stdio',
        command: 'npx',
        args: ['-y', 'x'],
      });
      if (client === 'opencode')
        expect(saved.find((server) => server.name === 'used')).toMatchObject({
          command: 'u',
          args: [],
          env: { A: 'b' },
        });
      const after = JSON.parse(t.clients.read(client)) as Record<string, Record<string, unknown>>;
      expect(Object.keys(after[containerOf(client)]!).sort()).toEqual([...left, 'mcpier'].sort());
    },
  );

  it('cline: servers as its CLI writes them, one level down under "transport"', async () => {
    const t = await setup();
    const entries = {
      remote: {
        transport: {
          type: 'streamableHttp',
          url: 'https://r.example/mcp',
          headers: { Authorization: `Bearer ${BEARER}` },
        },
      },
      loc: { transport: { type: 'stdio', command: 'npx', args: ['-y', 'x'] }, disabled: true },
      old: { transport: { type: 'sse', url: 'https://old.example/sse' } },
      mine: { transport: { type: 'streamableHttp', url: 'http://127.0.0.1:47911/mcp' } },
    };
    t.clients.write('cline', JSON.stringify({ mcpServers: entries }));
    const plan = await t.service.planImport('cline');
    expect(plan.servers!.map((server) => [server.key, server.transport, Boolean(server.error)])).toEqual([
      ['remote', 'http', false],
      ['loc', 'stdio', false],
      ['old', 'http', true],
    ]);
    await t.service.confirm(plan.planId);
    expect(await t.secrets.get('remote-authorization')).toBe(BEARER);
    expect(t.config.config.servers.find((server) => server.name === 'loc')).toMatchObject({
      enabled: false,
      command: 'npx',
    });
  });

  it('an Import failing at the MCPier step writes nothing to the client', async () => {
    const t = await setup({ failConfig: true });
    const original = fileFor('cursor');
    t.clients.write('cursor', original);
    const plan = await t.service.planImport('cursor', { remove: ['linear'] });
    await expect(t.service.confirm(plan.planId)).rejects.toThrow('config.json could not be written');
    expect(t.clients.read('cursor')).toBe(original);
    expect(t.service.backups('cursor')).toEqual([]);
    expect(await t.secrets.listNames()).toEqual(['linear-api-key']);
  });

  it('a client write failing after the MCPier step leaves the servers in MCPier, and says so', async () => {
    const t = await setup();
    const original = fileFor('cursor');
    t.clients.write('cursor', original);
    t.faults.afterWrite = (file) => writeFileSync(file, '{ not json');
    const plan = await t.service.planImport('cursor', { servers: ['github'], remove: ['github'] });
    await expect(t.service.confirm(plan.planId)).rejects.toThrow(
      /added to MCPier \(github-2\) and work there, but Grok Build \(formerly Cursor\)'s file was not changed/,
    );
    expect(t.clients.read('cursor')).toBe(original);
    expect(t.config.config.servers.map((server) => server.name)).toContain('github-2');
  });

  it('Undo of an Import restores the client and leaves the servers in MCPier, with the preview saying so', async () => {
    const t = await setup();
    const original = fileFor(JSON_CLIENT);
    t.clients.write(JSON_CLIENT, original);
    const plan = await t.service.planImport(JSON_CLIENT, {
      servers: ['github', 'linear'],
      remove: ['github', 'linear'],
    });
    const { change } = await t.service.confirm(plan.planId);
    expect(change).toMatchObject({
      kind: 'import',
      removed: ['github', 'linear'],
      added: ['mcpier'],
      servers: ['github-2', 'linear'],
    });
    const undo = await t.service.planUndo(change.id);
    expect(undo.notes.join(' ')).toContain('stay in MCPier');
    expect(undo).toMatchObject({ removed: ['mcpier'] });
    expect(JSON.stringify(undo)).not.toMatch(new RegExp(VALUES.join('|')));
    await t.service.confirm(undo.planId);
    expect(JSON.parse(t.clients.read(JSON_CLIENT))).toEqual(JSON.parse(original));
    expect(t.config.config.servers.map((server) => server.name)).toEqual(
      expect.arrayContaining(['github-2', 'linear']),
    );
  });
});

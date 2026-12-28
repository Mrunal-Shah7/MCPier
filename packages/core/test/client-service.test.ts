// Sprint 10, Phase 1: the client config engine (decisions 2 to 8). States for each client, plans
// and previews (no other entry's value ever shown), writes (backup, format-preserving edit, atomic
// replace, changed-since check, read-back with restore, unreadable files never written, the backup
// limit and folder permissions, names-only history), Undo and Restore, and the test guard. Every
// file lives under a temporary stand-in for the user's folders.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { connectSnippet, type ClientId } from '@mcpier/shared';
import {
  assertClientPathAllowed,
  ClientError,
  ClientService,
  clientLocations,
  clientTargets,
  createGatewayLogger,
  FakeFileSecurity,
  realUserFolders,
} from '../src/index.js';
import { CLIENTS_HERE, containerOf, JSON_CLIENT, createClientRoot } from '../../../test/helpers/clients.js';

const PORT = 47911;
const NODE = 'C:\\Program Files\\nodejs\\node.exe';
const ENTRY = 'C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\mcpier-gateway\\lib\\mcpier.js';
const SECRET = 'ghp_ClientFileSecret4242';
const cleanups: (() => void)[] = [];
afterAll(() => {
  for (const cleanup of cleanups) cleanup();
});

function setup(options: { profiles?: string[]; npx?: boolean } = {}) {
  const clients = createClientRoot();
  const dataDir = mkdtempSync(join(tmpdir(), 'mcpier-clientdata-'));
  const log = createGatewayLogger({ file: join(dataDir, 'gateway.log') });
  cleanups.push(() => {
    log.close();
    clients.cleanup();
    rmSync(dataDir, { recursive: true, force: true });
  });
  const files = new FakeFileSecurity();
  const profiles = options.profiles ?? ['work'];
  const clock = { now: Date.parse('2026-10-28T10:00:00.000Z') };
  const faults: { afterWrite?: (file: string) => void } = {};
  const service = new ClientService({
    dataDir,
    env: clients.env,
    files,
    logger: log.logger,
    now: () => (clock.now += 1000),
    profiles: () => profiles,
    faults,
    expected: (client, profile) =>
      connectSnippet(client, {
        nodePath: NODE,
        cliEntry: ENTRY,
        port: PORT,
        profile,
        ...(options.npx ? { launcher: { command: 'npx', args: ['-y', 'mcpier-gateway@2'] } } : {}),
      }).entry!,
  });
  return { clients, dataDir, service, files, profiles, clock, faults, logFile: join(dataDir, 'gateway.log') };
}

const bridge = (profile?: string) => ({
  command: NODE,
  args: [ENTRY, 'stdio', ...(profile ? ['--profile', profile] : [])],
});
const url = (profile?: string) => `http://127.0.0.1:${PORT}/mcp${profile ? `/p/${profile}` : ''}`;
const other = { command: 'npx', args: ['-y', '@x/server'], env: { GITHUB_TOKEN: SECRET } };

/** A file for each client with MCPier's entry set up and one other server holding a fake token. */
function fixtures(): Record<ClientId, string> {
  return {
    'claude-desktop': JSON.stringify({ mcpServers: { mcpier: bridge(), github: other } }, null, 2),
    cursor: JSON.stringify({ mcpServers: { mcpier: { url: url() }, github: other } }, null, 2),
    vscode: `{\n  // mine\n  "servers": {\n    "mcpier": { "type": "http", "url": "${url()}" },\n    "github": ${JSON.stringify(other)},\n  },\n}\n`,
    copilot: JSON.stringify(
      { mcpServers: { mcpier: { type: 'http', url: url(), tools: ['*'] }, github: other } },
      null,
      2,
    ),
    codex: `[mcp_servers.mcpier]\ncommand = '${NODE}'\nargs = ['${ENTRY}', 'stdio']\n\n[mcp_servers.github]\ncommand = "npx"\n\n[mcp_servers.github.env]\nGITHUB_TOKEN = "${SECRET}"\n`,
    'claude-code': JSON.stringify(
      {
        numStartups: 4,
        projects: { 'C:\\p': { mcpServers: { local: other } } },
        mcpServers: { mcpier: { type: 'http', url: url() }, github: other },
      },
      null,
      2,
    ),
    devin: JSON.stringify(
      { mcpServers: { mcpier: { url: url(), transport: 'http' }, github: other } },
      null,
      2,
    ),
    cline: JSON.stringify(
      { mcpServers: { mcpier: { type: 'streamableHttp', url: url() }, github: other } },
      null,
      2,
    ),
    opencode: `{\n  // mine\n  "theme": "x",\n  "mcp": {\n    "mcpier": { "type": "remote", "url": "${url()}" },\n    "github": { "type": "local", "command": ["npx"], "environment": { "GITHUB_TOKEN": "${SECRET}" } },\n  },\n}\n`,
  };
}

const onLinux = process.platform === 'linux';
const CLIENTS = CLIENTS_HERE;

describe('states', () => {
  it.each(CLIENTS)(
    '%s: an entry pasted from mcpier connect is set up; other servers are listed by name',
    (client) => {
      const t = setup();
      t.clients.write(client, fixtures()[client]);
      const status = t.service.status(client);
      expect(status).toMatchObject({ found: true, fileExists: true, state: 'ok', servers: ['github'] });
      expect(status.entries).toEqual([
        { name: 'mcpier', profile: 'default', state: 'set_up', reasons: [], otherName: false },
      ]);
      expect(JSON.stringify(status)).not.toContain(SECRET);
    },
  );

  it.each(CLIENTS)('%s: missing, unreadable (position only), not found', (client) => {
    const t = setup();
    expect(t.service.status(client)).toMatchObject({ found: false, state: 'not_found', entries: [] });
    t.clients.install(client);
    expect(t.service.status(client)).toMatchObject({ found: true, fileExists: false, state: 'ok' });
    expect(t.service.status(client).entries[0]).toMatchObject({ name: 'mcpier', state: 'missing' });
    t.clients.write(
      client,
      client === 'codex' ? `a = "${SECRET}"\nb = = 1\n` : `{"mcpServers": {"x": {"env": {"T": ${SECRET}}}}}`,
    );
    const status = t.service.status(client);
    expect(status.state).toBe('unreadable');
    expect(status.parseError).toEqual({ line: expect.any(Number), column: expect.any(Number) });
    expect(JSON.stringify(status)).not.toContain(SECRET.slice(0, 8));
  });

  it.runIf(!onLinux)(
    'outdated: another install path, a port, a launcher, an old major, a deleted profile; another name',
    () => {
      const t = setup({ profiles: ['work'] });
      t.clients.write(
        'claude-desktop',
        JSON.stringify({
          mcpServers: {
            mcpier: { command: NODE, args: ['C:\\old\\repo\\apps\\cli\\dist\\mcpier.js', 'stdio'] },
            'mcpier-gone': bridge('gone'),
            mine: bridge('work'),
          },
        }),
      );
      const entries = t.service.status('claude-desktop').entries;
      expect(entries.find((entry) => entry.name === 'mcpier')).toMatchObject({
        state: 'outdated',
        reasons: [expect.stringContaining('C:\\old\\repo')],
      });
      expect(entries.find((entry) => entry.name === 'mcpier-gone')).toMatchObject({
        state: 'outdated',
        reasons: ['the profile "gone" no longer exists'],
      });
      expect(entries.find((entry) => entry.name === 'mine')).toMatchObject({
        profile: 'work',
        state: 'set_up',
        otherName: true,
      });

      t.clients.write(
        'cursor',
        JSON.stringify({ mcpServers: { mcpier: { url: 'http://localhost:1234/mcp' } } }),
      );
      expect(t.service.status('cursor').entries[0]).toMatchObject({
        state: 'outdated',
        reasons: ['uses port 1234; MCPier uses 47911'],
      });

      const npx = setup({ npx: true });
      npx.clients.write(
        'codex',
        `[mcp_servers.mcpier]\ncommand = "npx"\nargs = ["-y", "mcpier-gateway@1", "stdio"]\n`,
      );
      expect(npx.service.status('codex').entries[0]).toMatchObject({
        state: 'outdated',
        reasons: ['pins mcpier-gateway@1; this MCPier is mcpier-gateway@2'],
      });
      npx.clients.write('codex', `[mcp_servers.mcpier]\ncommand = '${NODE}'\nargs = ['${ENTRY}', 'stdio']\n`);
      expect(npx.service.status('codex').entries[0]!.reasons[0]).toContain('this MCPier runs through npx');
      npx.clients.write('codex', `[mcp_servers.old]\ncommand = "npx"\nargs = ["-y", "mcpier@1", "bridge"]\n`);
      expect(npx.service.status('codex').entries).toContainEqual(
        expect.objectContaining({
          name: 'old',
          otherName: true,
          state: 'outdated',
          reasons: [expect.stringContaining('old package mcpier@1')],
        }),
      );
    },
  );
});

describe('plans and previews', () => {
  it.runIf(!onLinux)(
    'Apply for the default profile and for two profiles; MCPier entries in full, other values never',
    async () => {
      const t = setup({ profiles: ['work', 'home'] });
      t.clients.write('claude-desktop', JSON.stringify({ mcpServers: { github: other } }));
      const one = await t.service.planApply('claude-desktop');
      expect(one).toMatchObject({
        kind: 'apply',
        added: ['mcpier'],
        changed: [],
        removed: [],
        ours: { mcpier: bridge() },
        needsAcknowledge: false,
        nothingToDo: false,
      });
      const two = await t.service.planApply('claude-desktop', { profiles: ['work', 'home'] });
      expect(two.added).toEqual(['mcpier-work', 'mcpier-home']);
      expect(two.ours).toEqual({ 'mcpier-work': bridge('work'), 'mcpier-home': bridge('home') });
      for (const preview of [one, two]) expect(JSON.stringify(preview)).not.toContain(SECRET);
      await expect(t.service.planApply('claude-desktop', { profiles: ['nope'] })).rejects.toThrow(
        'no profile named "nope"',
      );
    },
  );

  it('a set-up client has nothing to do; a recognised entry under another name is updated only when chosen', async () => {
    const t = setup();
    t.clients.write(
      'cursor',
      JSON.stringify({ mcpServers: { mcpier: { url: url() }, local: { url: 'http://127.0.0.1:1/mcp' } } }),
    );
    expect(await t.service.planApply('cursor')).toMatchObject({ nothingToDo: true, added: [], changed: [] });
    expect(await t.service.planApply('cursor', { entries: ['local'] })).toMatchObject({
      changed: ['local'],
      ours: { local: { url: url() } },
    });
  });
});

describe('writes', () => {
  it.each(CLIENTS)(
    '%s: Apply edits only its entry, backs up the original, and records names only',
    async (client) => {
      const t = setup();
      // An unrelated layout: other servers only, so Apply adds an entry.
      const text =
        client === 'codex'
          ? `# keep\r\n[mcp_servers.github]\r\ncommand = "npx"\r\n\r\n[mcp_servers.github.env]\r\nGITHUB_TOKEN = "${SECRET}"\r\n`
          : `\uFEFF${JSON.stringify({ [containerOf(client)]: { github: other } }, null, '\t').replace(/\n/g, '\r\n')}\r\n`;
      t.clients.write(client, text);
      const preview = await t.service.planApply(client);
      const { change } = await t.service.confirm(preview.planId);
      const after = t.clients.read(client);
      expect(after.startsWith(client === 'codex' ? text : text.slice(0, text.indexOf('"github"')))).toBe(
        true,
      );
      expect(after.replace(/\r\n/g, '')).not.toContain('\n');
      if (client !== 'codex') expect(after.charCodeAt(0)).toBe(0xfeff);
      expect(t.service.status(client).entries[0]).toMatchObject({ name: 'mcpier', state: 'set_up' });
      // The backup is the original, byte for byte.
      expect(readFileSync(join(t.service.backupDir(t.service.target(client)), change.backup!), 'utf8')).toBe(
        text,
      );
      const history = readFileSync(t.service.changesFile, 'utf8');
      expect(history).toContain('"added": [\n        "mcpier"');
      expect(history).not.toContain(SECRET);
      expect(history).not.toContain('node.exe');
      expect(readFileSync(t.logFile, 'utf8')).not.toContain(SECRET);
    },
  );

  it('creates the file when only the folder exists, and never creates a folder', async () => {
    const t = setup();
    t.clients.install('vscode');
    const preview = await t.service.planApply('vscode');
    expect(preview.createsFile).toBe(true);
    const { change } = await t.service.confirm(preview.planId);
    expect(change.backup).toBeNull();
    expect(JSON.parse(t.clients.read('vscode'))).toEqual({
      servers: { mcpier: { type: 'http', url: url() } },
    });
    await expect(t.service.planApply('cursor')).rejects.toMatchObject({ code: 'not_installed' });
    expect(existsSync(t.clients.folder('cursor'))).toBe(false);
  });

  it('a file changed between the preview and the confirm is refused, with a fresh preview', async () => {
    const t = setup();
    t.clients.write('cursor', JSON.stringify({ mcpServers: {} }));
    const preview = await t.service.planApply('cursor');
    t.clients.write('cursor', JSON.stringify({ mcpServers: { added: { url: 'https://x' } } }));
    const error = (await t.service.confirm(preview.planId).catch((caught: unknown) => caught)) as ClientError;
    expect(error.code).toBe('file_changed');
    expect(error.preview?.added).toEqual(['mcpier']);
    expect(JSON.parse(t.clients.read('cursor'))).toEqual({ mcpServers: { added: { url: 'https://x' } } });
    await expect(t.service.confirm(error.preview!.planId)).resolves.toBeDefined();
  });

  it('a read-back failure puts the backup back', async () => {
    const t = setup();
    const text = JSON.stringify({ mcpServers: { github: other } });
    t.clients.write(JSON_CLIENT, text);
    t.faults.afterWrite = (file) => writeFileSync(file, '{ broken');
    const preview = await t.service.planApply(JSON_CLIENT);
    await expect(t.service.confirm(preview.planId)).rejects.toMatchObject({ code: 'write_failed' });
    expect(t.clients.read(JSON_CLIENT)).toBe(text);
    expect(t.service.history()).toEqual([]);
  });

  it('an unreadable file is never written, and an expired plan is refused', async () => {
    const t = setup();
    t.clients.write('cursor', '{ "mcpServers": ');
    await expect(t.service.planApply('cursor')).rejects.toMatchObject({ code: 'unreadable' });
    expect(t.clients.read('cursor')).toBe('{ "mcpServers": ');
    t.clients.write('cursor', '{}');
    const preview = await t.service.planApply('cursor');
    t.clock.now += 11 * 60_000;
    await expect(t.service.confirm(preview.planId)).rejects.toMatchObject({ code: 'plan_expired' });
  });

  it('keeps the last 20 backups per client, in a folder restricted like the data directory', async () => {
    const t = setup({ profiles: ['work'] });
    t.clients.write('cursor', '{}');
    for (let i = 0; i < 23; i++) {
      const profiles = i % 2 === 0 ? ['work'] : ['default'];
      const preview = await t.service.planApply('cursor', { profiles });
      if (preview.nothingToDo) {
        // Alternate between adding and removing so every round changes the file.
        const change = t.service.history('cursor')[0]!;
        await t.service.confirm((await t.service.planUndo(change.id)).planId);
      } else await t.service.confirm(preview.planId);
    }
    expect(t.service.backups('cursor')).toHaveLength(20);
    const dir = t.service.backupDir(t.service.target('cursor'));
    expect(readdirSync(dir).filter((name) => !name.includes('.after.'))).toHaveLength(20);
    expect(t.files.restricted).toEqual([{ path: join(t.dataDir, 'backups'), kind: 'directory' }]);
  });
});

describe('Undo and Restore', () => {
  it('undoes an Apply, keeping entries added since; an Undo is recorded and can be undone', async () => {
    const t = setup();
    const text = JSON.stringify({ mcpServers: { github: other } }, null, 2);
    t.clients.write('cursor', text);
    const { change } = await t.service.confirm((await t.service.planApply('cursor')).planId);
    const withMine = JSON.parse(t.clients.read('cursor'));
    withMine.mcpServers.mine = { url: 'https://mine.example/mcp' };
    t.clients.write('cursor', JSON.stringify(withMine, null, 2));
    const undo = await t.service.planUndo(change.id);
    expect(undo).toMatchObject({ kind: 'undo', removed: ['mcpier'], needsAcknowledge: false, replaced: [] });
    const undone = await t.service.confirm(undo.planId);
    expect(undone.change).toMatchObject({ kind: 'undo', undoes: change.id, removed: ['mcpier'] });
    expect(JSON.parse(t.clients.read('cursor')).mcpServers).toEqual({
      github: other,
      mine: { url: 'https://mine.example/mcp' },
    });
    // Undo the Undo: MCPier's entry comes back.
    await t.service.confirm((await t.service.planUndo(undone.change.id)).planId);
    expect(t.service.status('cursor').entries[0]!.state).toBe('set_up');
  });

  it('an entry edited since is flagged and needs the second confirmation', async () => {
    const t = setup();
    t.clients.write('cursor', '{}');
    const { change } = await t.service.confirm((await t.service.planApply('cursor')).planId);
    t.clients.write('cursor', JSON.stringify({ mcpServers: { mcpier: { url: 'http://127.0.0.1:9/mcp' } } }));
    const undo = await t.service.planUndo(change.id);
    expect(undo).toMatchObject({ replaced: ['mcpier'], needsAcknowledge: true });
    await expect(t.service.confirm(undo.planId)).rejects.toMatchObject({ code: 'confirmation_required' });
    await t.service.confirm(undo.planId, { acknowledge: true });
    expect(JSON.parse(t.clients.read('cursor'))).toEqual({});
  });

  it('Restore replaces the whole file after a destructive confirmation', async () => {
    const t = setup();
    const text = `{\n  // original\n  "servers": { "github": ${JSON.stringify(other)} }\n}\n`;
    t.clients.write('vscode', text);
    await t.service.confirm((await t.service.planApply('vscode')).planId);
    const backup = t.service.backups('vscode')[0]!;
    const restore = await t.service.planRestore('vscode', backup.name);
    expect(restore).toMatchObject({ kind: 'restore', removed: ['mcpier'], needsAcknowledge: true });
    expect(JSON.stringify(restore)).not.toContain(SECRET);
    await expect(t.service.confirm(restore.planId)).rejects.toMatchObject({ code: 'confirmation_required' });
    const { change } = await t.service.confirm(restore.planId, { acknowledge: true });
    expect(t.clients.read('vscode')).toBe(text);
    expect(change).toMatchObject({ kind: 'restore', restored: backup.name });
  });
});

describe('the test guard', () => {
  it.runIf(!onLinux)("choosing Claude Desktop's location never looks at a real folder", () => {
    const real = realUserFolders(process.env)!;
    const looked: string[] = [];
    const targets = clientTargets(real, { exists: (path) => (looked.push(path), false) });
    expect(targets.find((target) => target.client === 'claude-desktop')?.file).toContain('Roaming');
    expect(looked).toEqual([]);
  });

  it.each(CLIENTS)('%s: every path to the real location is refused', async (client) => {
    const real = realUserFolders(process.env)!;
    expect(real).toBeDefined();
    for (const location of clientLocations(real).filter((entry) => entry.client === client)) {
      expect(() => assertClientPathAllowed(location.file)).toThrow(
        'Refusing to touch the real client location',
      );
      expect(() => assertClientPathAllowed(location.folder)).toThrow('Refusing');
    }
    // A service pointed at the real folders reads nothing and plans nothing.
    const t = setup();
    const env = { ...process.env };
    delete env.MCPIER_TEST_CLIENT_ROOT;
    const guarded = new ClientService({
      dataDir: t.dataDir,
      env: {
        ...env,
        APPDATA: real.appData,
        LOCALAPPDATA: real.localAppData,
        USERPROFILE: real.profile,
        HOME: real.profile,
      },
      files: t.files,
      logger: createGatewayLogger({ file: join(t.dataDir, 'g2.log') }).logger,
      profiles: () => [],
      expected: () => 'unused',
    });
    expect(guarded.status(client).state).toBe('guarded');
    await expect(guarded.planApply(client)).rejects.toThrow('Refusing to touch the real client location');
  });
});

describe('Undo after the review of change 037', () => {
  it('a Restore over a file that did not parse can be undone, byte for byte', async () => {
    const t = setup();
    const good = JSON.stringify({ mcpServers: { github: other } });
    const file = t.clients.write('cursor', good);
    await t.service.confirm((await t.service.planApply('cursor')).planId);
    const broken = '{ "mcpServers": ';
    writeFileSync(file, broken);
    const plan = await t.service.planRestore('cursor', t.service.backups('cursor')[0]!.name);
    const { change } = await t.service.confirm(plan.planId, { acknowledge: true });
    expect(readFileSync(file, 'utf8')).toBe(good);
    const undo = await t.service.planUndo(change.id);
    await t.service.confirm(undo.planId, { acknowledge: true });
    expect(readFileSync(file, 'utf8')).toBe(broken);
  });

  it('a file that Apply made and the client then added to: no empty container is left', async () => {
    const t = setup();
    t.clients.install('opencode');
    const { change } = await t.service.confirm((await t.service.planApply('opencode')).planId);
    const file = t.clients.file('opencode');
    const now = JSON.parse(readFileSync(file, 'utf8')) as object;
    writeFileSync(file, JSON.stringify({ $schema: 'https://opencode.ai/config.json', ...now }, null, 2));
    await t.service.confirm((await t.service.planUndo(change.id)).planId);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ $schema: 'https://opencode.ai/config.json' });
  });

  it('a comment beside the container is the user’s: both stay', async () => {
    const t = setup();
    const file = t.clients.write('vscode', '{\n  "inputs": []\n}\n');
    const { change } = await t.service.confirm((await t.service.planApply('vscode')).planId);
    writeFileSync(file, readFileSync(file, 'utf8').replace(/\n {2}\}\n\}/, '\n  } // my servers\n}'));
    await t.service.confirm((await t.service.planUndo(change.id)).planId);
    expect(readFileSync(file, 'utf8')).toContain('"servers": {} // my servers');
  });
});

describe('Devin (change 030)', () => {
  it.each([
    [{ url: url(), transport: 'sse' }, 'needs "transport": "http"'],
    [{ serverUrl: url() }, 'has its address in "serverUrl"; it belongs in "url"'],
  ])('%j is outdated, and Apply repairs it', async (entry, reason) => {
    const t = setup();
    t.clients.write('devin', JSON.stringify({ mcpServers: { mcpier: entry } }));
    expect(t.service.status('devin').entries[0]).toMatchObject({ state: 'outdated', reasons: [reason] });
    await t.service.confirm((await t.service.planApply('devin')).planId);
    expect(t.service.status('devin').entries[0]).toMatchObject({ state: 'set_up' });
  });

  it('without a transport it is set up: HTTP is what Devin takes then', () => {
    const t = setup();
    t.clients.write('devin', JSON.stringify({ mcpServers: { mcpier: { url: url() } } }));
    expect(t.service.status('devin').entries[0]).toMatchObject({ state: 'set_up' });
  });
});

describe('Cline (change 030)', () => {
  it("MCPier's entry as the Cline CLI writes it is set up, whatever its name", () => {
    const t = setup();
    const entry = (at: string) => ({ transport: { type: 'streamableHttp', url: at } });
    t.clients.write(
      'cline',
      JSON.stringify({ mcpServers: { mcpier: entry(url()), mine: entry(url('work')) } }),
    );
    expect(t.service.status('cline')).toMatchObject({
      servers: [],
      entries: [
        { name: 'mcpier', state: 'set_up' },
        { name: 'mine', profile: 'work', state: 'set_up', otherName: true },
      ],
    });
  });
});

describe('OpenCode (change 030)', () => {
  const both = (t: ReturnType<typeof setup>) => ({
    json: t.clients.file('opencode'),
    jsonc: `${t.clients.file('opencode')}c`,
  });

  it('comments and trailing commas stay, and Undo puts every byte back', async () => {
    const t = setup();
    const text =
      '{\n  // my theme\n  "theme": "x",\n  "mcp": {\n    // one\n    "a": { "type": "local", "command": ["a"] },\n  },\n}\n';
    const file = t.clients.write('opencode', text);
    const { change } = await t.service.confirm((await t.service.planApply('opencode')).planId);
    const after = readFileSync(file, 'utf8');
    expect(after).toContain('// my theme');
    expect(after).toContain('    // one\n    "a": { "type": "local", "command": ["a"] },\n');
    expect(after).toMatch(
      /"mcpier": \{\s+"type": "remote",\s+"url": "http:\/\/127\.0\.0\.1:47911\/mcp"\s+\}/,
    );
    await t.service.confirm((await t.service.planUndo(change.id)).planId);
    expect(readFileSync(file, 'utf8')).toBe(text);
  });

  it('with both files, only opencode.jsonc is used, and the other is named', async () => {
    const t = setup();
    const { json, jsonc } = both(t);
    t.clients.write('opencode', '{}');
    expect(t.service.status('opencode')).toMatchObject({ file: json, otherFiles: [] });
    writeFileSync(jsonc, '{\n}\n');
    expect(t.service.status('opencode')).toMatchObject({ file: jsonc, otherFiles: [json] });
    await t.service.confirm((await t.service.planApply('opencode')).planId);
    expect(readFileSync(json, 'utf8')).toBe('{}');
    expect(readFileSync(jsonc, 'utf8')).toContain('"mcpier"');
  });

  it('Undo and Restore refuse when OpenCode uses its other file by now', async () => {
    const t = setup();
    const { json, jsonc } = both(t);
    t.clients.write('opencode', '{}');
    const { change } = await t.service.confirm((await t.service.planApply('opencode')).planId);
    const applied = readFileSync(json, 'utf8');
    writeFileSync(jsonc, '{}');
    const message = new RegExp('now uses .*opencode\\.jsonc, so nothing was changed');
    await expect(t.service.planUndo(change.id)).rejects.toThrow(message);
    await expect(t.service.planRestore('opencode', change.backup!)).rejects.toThrow(message);
    expect(readFileSync(json, 'utf8')).toBe(applied);
    expect(readFileSync(jsonc, 'utf8')).toBe('{}');
  });

  it('a preview is refused when the other file appears before it is confirmed', async () => {
    const t = setup();
    const { json, jsonc } = both(t);
    t.clients.write('opencode', '{}');
    const { planId } = await t.service.planApply('opencode');
    writeFileSync(jsonc, '{}');
    await expect(t.service.confirm(planId)).rejects.toMatchObject({ code: 'file_changed' });
    expect(readFileSync(json, 'utf8')).toBe('{}');
  });

  it("version 2's layout is shown as not supported and never written", async () => {
    const t = setup();
    t.clients.write('opencode', '{}');
    const { change } = await t.service.confirm((await t.service.planApply('opencode')).planId);
    const two = JSON.stringify({
      mcp: { servers: { a: { type: 'local', command: ['a'], environment: { T: SECRET } } } },
    });
    const file = t.clients.write('opencode', two);
    const status = t.service.status('opencode');
    expect(status).toMatchObject({
      state: 'ok',
      blocked: "OpenCode 2's layout is not supported yet.",
      entries: [],
      servers: [],
    });
    expect(JSON.stringify(status)).not.toContain(SECRET);
    for (const plan of [
      () => t.service.planApply('opencode'),
      () => t.service.planUndo(change.id),
      () => t.service.planRestore('opencode', change.backup!),
    ])
      await expect(plan()).rejects.toMatchObject({ code: 'blocked' });
    expect(readFileSync(file, 'utf8')).toBe(two);
  });

  it('a version 1 server that is called "servers" is a server', () => {
    const t = setup();
    t.clients.write('opencode', JSON.stringify({ mcp: { servers: { type: 'local', command: ['a'] } } }));
    expect(t.service.status('opencode')).toMatchObject({ servers: ['servers'] });
  });

  it('an entry that runs the bridge as one list is recognised', () => {
    const t = setup();
    const command = ['node', '/opt/mcpier/lib/mcpier.js', 'stdio', '--profile', 'work'];
    t.clients.write('opencode', JSON.stringify({ mcp: { mine: { type: 'local', command } } }));
    expect(t.service.status('opencode').entries).toContainEqual(
      expect.objectContaining({ name: 'mine', profile: 'work', otherName: true, state: 'outdated' }),
    );
  });
});

describe('undoing puts the file back as it was (change 037, TR-083)', () => {
  const befores: [string, ClientId, string][] = [
    ['no container', 'cursor', '{\n  "theme": "dark"\n}\n'],
    ['an empty object', 'cursor', '{}'],
    ['one line without a container', 'cursor', '{"theme":"dark"}'],
    ['Windows line endings and tabs', 'cursor', '{\r\n\t"theme": "dark"\r\n}\r\n'],
    ['comments and a trailing comma', 'vscode', '{\n  // mine\n  "inputs": [],\n}\n'],
    ['an empty container', 'cursor', '{\n  "mcpServers": {}\n}\n'],
    ['TOML without servers', 'codex', 'model = "x"\n'],
  ];
  it.each(befores)('%s: every byte is back', async (_name, client, before) => {
    const t = setup();
    const file = t.clients.write(client, before);
    const { change } = await t.service.confirm((await t.service.planApply(client)).planId);
    expect(readFileSync(file, 'utf8')).not.toBe(before);
    await t.service.confirm((await t.service.planUndo(change.id)).planId);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('something else changed since: that stays, and the container MCPier added goes', async () => {
    const t = setup();
    const file = t.clients.write('cursor', '{\n  "theme": "dark"\n}\n');
    const { change } = await t.service.confirm((await t.service.planApply('cursor')).planId);
    writeFileSync(file, readFileSync(file, 'utf8').replace('"dark"', '"light"'));
    await t.service.confirm((await t.service.planUndo(change.id)).planId);
    expect(readFileSync(file, 'utf8')).toBe('{\n  "theme": "light"\n}\n');
  });

  it('a server added since keeps the container', async () => {
    const t = setup();
    const file = t.clients.write('cursor', '{\n  "theme": "dark"\n}\n');
    const { change } = await t.service.confirm((await t.service.planApply('cursor')).planId);
    const now = JSON.parse(readFileSync(file, 'utf8')) as { mcpServers: Record<string, unknown> };
    now.mcpServers.github = other;
    writeFileSync(file, JSON.stringify(now, null, 2));
    await t.service.confirm((await t.service.planUndo(change.id)).planId);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ theme: 'dark', mcpServers: { github: other } });
  });
});

describe('undoing the Apply that made the file (change 025, bug 52)', () => {
  it('removes the file again, unless something else is in it by then', async () => {
    const t = setup();
    const { file } = t.service.status('cursor');
    mkdirSync(dirname(file), { recursive: true });
    rmSync(file, { force: true });
    const undoOf = async () => {
      const { change } = await t.service.confirm((await t.service.planApply('cursor')).planId);
      return change.id;
    };
    const first = await undoOf();
    await t.service.confirm((await t.service.planUndo(first)).planId);
    expect(existsSync(file)).toBe(false);

    const second = await undoOf();
    const now = JSON.parse(readFileSync(file, 'utf8')) as { mcpServers: Record<string, unknown> };
    now.mcpServers.mine = other;
    writeFileSync(file, JSON.stringify(now));
    await t.service.confirm((await t.service.planUndo(second)).planId);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ mcpServers: { mine: other } });
  });
});

describe.runIf(onLinux)('on Linux (change 031)', () => {
  it('Claude Desktop is listed as not available, and every request for it says so', async () => {
    const t = setup();
    const message = 'Claude Desktop is not available on Linux.';
    expect(t.service.list().map((client) => client.client)).toHaveLength(CLIENTS.length + 1);
    expect(t.service.list().find((client) => client.client === 'claude-desktop')).toMatchObject({
      found: false,
      state: 'not_found',
      file: '',
      unavailable: message,
    });
    expect(() => t.service.status('claude-desktop')).toThrow(message);
    await expect(t.service.planApply('claude-desktop')).rejects.toMatchObject({ code: 'not_found', message });
  });

  it('Apply and Undo keep the mode of the file, and a link stays a link', async () => {
    const t = setup();
    t.clients.install('claude-code');
    const link = t.clients.file('claude-code');
    const dotfiles = join(t.clients.root, 'dotfiles');
    mkdirSync(dotfiles);
    const text =
      '{\n  "numStartups": 4,\n  "mcpServers": {\n    "notes": { "command": "notes-mcp" }\n  }\n}\n';
    writeFileSync(join(dotfiles, 'claude.json'), text, { mode: 0o600 });
    symlinkSync('dotfiles/claude.json', link);
    const mode = () => (statSync(link).mode & 0o777).toString(8);
    const plan = await t.service.planApply('claude-code');
    const { change } = await t.service.confirm(plan.planId);
    expect(readFileSync(join(dotfiles, 'claude.json'), 'utf8')).toContain('"mcpier"');
    expect([readlinkSync(link), mode()]).toEqual(['dotfiles/claude.json', '600']);
    const undo = await t.service.planUndo(change.id);
    await t.service.confirm(undo.planId);
    expect(readFileSync(link, 'utf8')).toBe(text);
    expect([readlinkSync(link), mode()]).toEqual(['dotfiles/claude.json', '600']);
  });

  it('a link to a file that does not exist: nothing is planned, and the answer says what to do', async () => {
    const t = setup();
    t.clients.install('cursor');
    symlinkSync('nowhere.json', t.clients.file('cursor'));
    await expect(t.service.planApply('cursor')).rejects.toMatchObject({
      code: 'unreadable',
      message: `${t.clients.file('cursor')} is a link to nowhere.json, which does not exist. Create that file, or remove the link.`,
    });
  });

  it('a new file is private and has Linux line ends', async () => {
    const t = setup();
    t.clients.install('codex');
    await t.service.confirm((await t.service.planApply('codex')).planId);
    expect(t.clients.read('codex')).not.toContain('\r');
    expect((statSync(t.clients.file('codex')).mode & 0o777).toString(8)).toBe('600');
  });

  it('a link into the real folders is refused', () => {
    const t = setup();
    // A stand-in for the real home: the real one is not touched.
    const env = {
      MCPIER_TEST_FORBIDDEN_HOME: join(t.clients.root, 'home', '.local', 'share', 'mcpier'),
    };
    mkdirSync(join(t.clients.root, 'home', '.cursor'), { recursive: true });
    symlinkSync(join(t.clients.root, 'home', '.cursor'), join(t.clients.root, 'cursor-link'));
    expect(() => assertClientPathAllowed(join(t.clients.root, 'cursor-link'), env)).toThrow('Refusing');
    // Also a file that is not there yet.
    expect(() => assertClientPathAllowed(join(t.clients.root, 'cursor-link', 'mcp.json'), env)).toThrow(
      'Refusing',
    );
  });
});

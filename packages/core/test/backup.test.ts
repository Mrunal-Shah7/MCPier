// Backup and restore: what a backup holds (chosen servers, their profiles, settings on request,
// secret values encrypted, never in clear), the passphrase rules, the preview (clashes, secrets
// here or not, paths moved from the old user folder, commands not found, OAuth), and restore
// with a choice per server and per existing secret, profiles merged, settings without the port.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { typedInCredentials, type BackupFile, type McpierConfigInput, type System } from '@mcpier/shared';
import {
  BackupService,
  ConfigService,
  createGatewayLogger,
  decryptSecrets,
  keepStricter,
  FakeSecretStore,
  movePath,
  saveConfig,
} from '../src/index.js';

const OLD_HOME = 'C:\\Users\\alice';
const NEW_HOME = 'D:\\Profiles\\bob';
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

async function computer(
  home: string,
  config: McpierConfigInput,
  secrets: Record<string, string> = {},
  system: System = 'windows',
) {
  const dir = mkdtempSync(join(tmpdir(), 'mcpier-backup-'));
  const log = createGatewayLogger({ file: join(dir, 'gateway.log') });
  await saveConfig(join(dir, 'config.json'), config as never);
  const service = await ConfigService.load(join(dir, 'config.json'), log.logger, 10);
  const store = new FakeSecretStore();
  for (const [name, value] of Object.entries(secrets)) await store.set(name, value);
  const restarts: string[] = [];
  const backup = new BackupService({
    config: service,
    secrets: store,
    logger: log.logger,
    version: '2.1.0',
    system,
    home: () => home,
    now: () => new Date('2026-12-10T09:00:00.000Z'),
    restartReferencing: async (secret) => {
      restarts.push(secret);
      return service.config.servers
        .filter((server) => JSON.stringify(server).includes(`secret:${secret}`))
        .map((server) => server.name);
    },
    // Only `node` and `npx` are found on these computers.
    findCommand: (command) => (['node', 'npx'].includes(command) ? `C:\\bin\\${command}.exe` : undefined),
  });
  cleanups.push(() => {
    service.close();
    log.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    dir,
    config: service,
    store,
    backup,
    restarts,
    log: () => readFileSync(join(dir, 'gateway.log'), 'utf8'),
  };
}

const OLD_CONFIG: McpierConfigInput = {
  settings: { port: 47900, extraPath: ['C:\\Users\\alice\\tools'], logRetentionDays: 7 },
  servers: [
    {
      name: 'files',
      transport: 'stdio',
      command: 'node',
      args: ['C:\\Users\\alice\\mcp\\files.js', '--root=C:/Users/alice/Documents', 'plain'],
      env: { TOKEN: 'secret:files-token', HOME_DIR: 'C:\\Users\\alice' },
      accounts: [{ name: 'work', env: { HOME_DIR: 'C:\\Users\\alice\\work' } }],
    },
    {
      name: 'github',
      transport: 'http',
      url: 'https://api.github.example/mcp',
      headers: { Authorization: 'Bearer secret:gh-token' },
    },
    { name: 'linear', transport: 'http', url: 'https://mcp.linear.example/mcp', auth: 'oauth' },
    { name: 'tool', transport: 'stdio', command: 'C:\\Users\\alice\\bin\\tool.exe', args: [], env: {} },
  ],
  profiles: [
    { name: 'work', description: 'Work things', servers: ['github', 'linear'] },
    { name: 'local', servers: ['files'] },
  ],
};

describe('backup', () => {
  it('holds the chosen servers, the profiles that list them, and their secrets encrypted', async () => {
    const old = await computer(OLD_HOME, OLD_CONFIG, {
      'files-token': 'ft-123456789',
      'gh-token': 'gh-abcdefgh',
    });
    const file = await old.backup.export({ servers: ['files', 'github'], passphrase: 'correct horse' });
    expect(file).toMatchObject({
      format: 'mcpier-backup',
      version: 1,
      mcpierVersion: '2.1.0',
      home: OLD_HOME,
    });
    expect(file.servers.map((server) => server.name)).toEqual(['files', 'github']);
    expect(file.profiles).toEqual([
      { name: 'work', description: 'Work things', servers: ['github'] },
      { name: 'local', servers: ['files'] },
    ]);
    expect(file.settings).toBeUndefined();
    expect(file.secrets?.names).toEqual(['files-token', 'gh-token']);
    // No value in clear anywhere in the file.
    const text = JSON.stringify(file);
    expect(text).not.toContain('ft-123456789');
    expect(text).not.toContain('gh-abcdefgh');
    expect(await decryptSecrets(file.secrets!, 'correct horse')).toEqual({
      'files-token': 'ft-123456789',
      'gh-token': 'gh-abcdefgh',
    });
    await expect(decryptSecrets(file.secrets!, 'wrong horse')).rejects.toThrow('passphrase is not right');
    // A crafted file cannot make scrypt use gigabytes.
    await expect(decryptSecrets({ ...file.secrets!, N: 2 ** 22 }, 'correct horse')).rejects.toThrow(
      'damaged',
    );
    // A cut authentication tag is refused, even with the right passphrase (TR-015).
    const shortTag = Buffer.from(file.secrets!.tag, 'base64').subarray(0, 4).toString('base64');
    await expect(decryptSecrets({ ...file.secrets!, tag: shortTag }, 'correct horse')).rejects.toThrow();
    expect(old.log()).not.toContain('correct horse');
  });

  it('needs a passphrase of 8 characters when secrets are stored; none without secrets; missing ones listed', async () => {
    const old = await computer(OLD_HOME, OLD_CONFIG, { 'gh-token': 'gh-abcdefgh' });
    await expect(old.backup.export({})).rejects.toThrow('Choose a passphrase');
    await expect(old.backup.export({ passphrase: 'short' })).rejects.toThrow('at least 8');
    const plain = await old.backup.export({ servers: ['linear', 'tool'] });
    expect(plain.secrets).toBeUndefined();
    const all = await old.backup.export({ passphrase: 'long enough', settings: true });
    expect(all.missingSecrets).toEqual(['files-token']);
    expect(all.settings).toMatchObject({ port: 47900, logRetentionDays: 7 });
    expect(all.profiles.map((profile) => profile.name)).toEqual(['work', 'local']);
    await expect(old.backup.export({ servers: ['nope'] })).rejects.toThrow('No server named "nope"');
  });

  it('without secrets: no passphrase, no value, and a restore names what is missing and keeps what is here (TR-095)', async () => {
    const old = await computer(OLD_HOME, OLD_CONFIG, {
      'files-token': 'ft-123456789',
      'gh-token': 'gh-abcdefgh',
    });
    let read = 0;
    const get = old.store.get.bind(old.store);
    old.store.get = (name) => {
      read++;
      return get(name);
    };
    const file = await old.backup.export({ secrets: false });
    expect(read).toBe(0);
    expect(file.secrets).toBeUndefined();
    expect(file.missingSecrets).toBeUndefined();
    const text = JSON.stringify(file);
    expect(text).not.toContain('ft-123456789');
    expect(text).not.toContain('gh-abcdefgh');
    expect(text).toContain('secret:gh-token');
    // A passphrase that is not needed changes nothing.
    expect((await old.backup.export({ secrets: false, passphrase: 'x' })).secrets).toBeUndefined();

    const next = await computer(OLD_HOME, { servers: [] }, { 'gh-token': 'mine-stays' });
    const preview = await next.backup.preview({ backup: file });
    expect(preview.secrets.map(({ name, exists, included }) => [name, exists, included])).toEqual([
      ['files-token', false, false],
      ['gh-token', true, false],
    ]);
    // Even when the secret here was chosen to be overwritten: there is nothing to do it with.
    const result = await next.backup.restore({ backup: file, secrets: { 'gh-token': 'overwrite' } });
    expect(result.secretsStored).toEqual([]);
    expect(result.secretsMissing).toEqual(['files-token']);
    expect(await next.store.get('gh-token')).toBe('mine-stays');
  });

  it('names what looks like a credential typed into an entry, never its value (TR-095)', () => {
    const servers = [
      {
        name: 'github',
        headers: { Authorization: 'Bearer typed-in-1', Accept: 'json' },
        oauth: { clientId: 'x', clientSecret: 'typed-in-2' },
        accounts: [{ name: 'work', headers: { 'X-Api-Key': 'typed-in-3' } }],
      },
      { name: 'files', env: { API_TOKEN: 'secret:t', MY_PASSWORD: 'typed-in-4', HOME: 'x', EMPTY_KEY: '' } },
      { name: 'odd', env: 'not a map', accounts: 'none', args: 'none', url: 'no address' },
      {
        name: 'args',
        args: [
          '-y',
          'x',
          '--api-key',
          'typed-in-5',
          '--token=typed-in-6',
          '-e',
          'DB_PASS=typed-in-7',
          '--header',
        ].concat(
          'Authorization: Bearer typed-in-8',
          'postgres://me:typed-in-9@host/db',
          '--key',
          '--verbose',
          'C:\\files',
          'https://host/plain?page=2',
        ),
        env: { DATABASE_URL: 'postgres://me:typed-in-10@host/db', SITE: 'https://host/x' },
      },
      {
        name: 'address',
        url: 'https://host/mcp?api_key=typed-in-11&page=1',
        headers: { Cookie: 'a=typed-in-12' },
      },
    ];
    const places = typedInCredentials({ servers });
    expect(places).toEqual([
      'github: header Authorization',
      'github: OAuth client secret',
      'github, account work: header X-Api-Key',
      'files: variable MY_PASSWORD',
      'args: argument --api-key',
      'args: argument --token',
      'args: argument DB_PASS',
      'args: argument Authorization',
      'args: an argument, sign-in in its address',
      'args: variable DATABASE_URL',
      'address: address, parameter api_key',
      'address: header Cookie',
    ]);
    expect(places.join()).not.toContain('typed-in');
  });
});

describe('restore', () => {
  async function made() {
    const old = await computer(OLD_HOME, OLD_CONFIG, {
      'files-token': 'ft-123456789',
      'gh-token': 'gh-abcdefgh',
    });
    return old.backup.export({ passphrase: 'correct horse', settings: true });
  }

  it('previews: clashes, secrets here or not, paths moved, commands not found, OAuth', async () => {
    const backup = await made();
    const next = await computer(
      NEW_HOME,
      {
        servers: [{ name: 'github', transport: 'http', url: 'https://other.example/mcp' }],
        profiles: [{ name: 'work', servers: ['github'] }],
      },
      { 'gh-token': 'already-here' },
    );
    await expect(next.backup.preview({ backup })).rejects.toThrow('give its passphrase');
    await expect(next.backup.preview({ backup, passphrase: 'nope nope' })).rejects.toThrow(
      'passphrase is not right',
    );
    const preview = await next.backup.preview({ backup, passphrase: 'correct horse' });
    expect(preview.home).toEqual({ from: OLD_HOME, to: NEW_HOME });
    const byName = Object.fromEntries(preview.servers.map((server) => [server.name, server]));
    expect(byName.github).toMatchObject({ exists: true, renameTo: 'github-2', secrets: ['gh-token'] });
    expect(byName.files).toMatchObject({ exists: false, secrets: ['files-token'], oauth: false });
    expect(byName.files!.paths).toEqual([
      { field: 'args[0]', from: 'C:\\Users\\alice\\mcp\\files.js', to: 'D:\\Profiles\\bob\\mcp\\files.js' },
      { field: 'args[1]', from: '--root=C:/Users/alice/Documents', to: '--root=D:\\Profiles\\bob/Documents' },
      { field: 'env.HOME_DIR', from: 'C:\\Users\\alice', to: 'D:\\Profiles\\bob' },
      {
        field: 'accounts[0].env.HOME_DIR',
        from: 'C:\\Users\\alice\\work',
        to: 'D:\\Profiles\\bob\\work',
      },
    ]);
    expect(byName.files!.summary).toContain('D:\\Profiles\\bob\\mcp\\files.js');
    expect(byName.tool).toMatchObject({ commandMissing: 'D:\\Profiles\\bob\\bin\\tool.exe' });
    expect(byName.files!.commandMissing).toBeUndefined();
    expect(byName.linear).toMatchObject({ oauth: true });
    expect(preview.secrets).toEqual([
      { name: 'files-token', exists: false, included: true, usedBy: ['files'] },
      { name: 'gh-token', exists: true, included: true, usedBy: ['github'] },
    ]);
    expect(preview.profiles).toEqual([
      { name: 'work', exists: true, servers: ['github', 'linear'] },
      { name: 'local', exists: false, servers: ['files'] },
    ]);
    expect(preview.settings).toBe(true);
    expect(preview.settingsPaths).toEqual([
      { field: 'settings.extraPath[0]', from: 'C:\\Users\\alice\\tools', to: 'D:\\Profiles\\bob\\tools' },
    ]);
  });

  it('restores with a choice per server and per secret; profiles merge; settings without the port', async () => {
    const backup = await made();
    const next = await computer(
      NEW_HOME,
      {
        settings: { port: 48000 },
        servers: [
          { name: 'github', transport: 'http', url: 'https://other.example/mcp' },
          { name: 'tool', transport: 'stdio', command: 'npx', args: ['tool'], env: {} },
          {
            name: 'uses-gh',
            transport: 'http',
            url: 'https://uses.example/mcp',
            headers: { Authorization: 'Bearer secret:gh-token' },
          },
        ],
        profiles: [{ name: 'work', servers: ['github'] }],
      },
      { 'gh-token': 'already-here', 'files-token': 'old-files' },
    );
    const result = await next.backup.restore({
      backup,
      passphrase: 'correct horse',
      servers: { github: 'rename', tool: 'replace', linear: 'skip' },
      secrets: { 'gh-token': 'overwrite' },
      settings: true,
    });
    expect(result).toEqual({
      added: ['files'],
      replaced: ['tool'],
      renamed: [{ from: 'github', to: 'github-2' }],
      skipped: ['linear'],
      secretsStored: ['gh-token'],
      secretsKept: ['files-token'],
      secretsMissing: [],
      profilesCreated: ['local'],
      profilesUpdated: ['work'],
      settings: true,
      signIn: [],
      restarted: ['uses-gh'],
    });
    const config = next.config.config;
    expect(config.servers.map((server) => server.name)).toEqual([
      'github',
      'tool',
      'uses-gh',
      'files',
      'github-2',
    ]);
    expect(config.servers.find((server) => server.name === 'github')).toMatchObject({
      url: 'https://other.example/mcp',
    });
    expect(config.servers.find((server) => server.name === 'github-2')).toMatchObject({
      url: 'https://api.github.example/mcp',
      headers: { Authorization: 'Bearer secret:gh-token' },
    });
    expect(config.servers.find((server) => server.name === 'files')).toMatchObject({
      args: ['D:\\Profiles\\bob\\mcp\\files.js', '--root=D:\\Profiles\\bob/Documents', 'plain'],
      env: { TOKEN: 'secret:files-token', HOME_DIR: 'D:\\Profiles\\bob' },
    });
    expect(config.servers.find((server) => server.name === 'tool')).toMatchObject({
      command: 'D:\\Profiles\\bob\\bin\\tool.exe',
    });
    // The renamed server joins the profile under its new name; linear was skipped and is not here.
    expect(next.config.profiles).toEqual([
      { name: 'work', servers: ['github', 'github-2'] },
      { name: 'local', servers: ['files'] },
    ]);
    expect(config.settings).toMatchObject({
      port: 48000,
      logRetentionDays: 7,
      extraPath: ['D:\\Profiles\\bob\\tools'],
    });
    expect(await next.store.get('gh-token')).toBe('gh-abcdefgh');
    expect(await next.store.get('files-token')).toBe('old-files');
    expect(next.restarts).toEqual(['gh-token']);
  });

  it('defaults: new servers are added, clashing ones skipped, existing secrets kept, settings left alone', async () => {
    const backup = await made();
    const next = await computer(NEW_HOME, {
      servers: [{ name: 'linear', transport: 'http', url: 'https://keep.example/mcp' }],
    });
    const result = await next.backup.restore({ backup, passphrase: 'correct horse' });
    expect(result.added).toEqual(['files', 'github', 'tool']);
    expect(result.skipped).toEqual(['linear']);
    expect(result.secretsStored).toEqual(['files-token', 'gh-token']);
    expect(result.settings).toBe(false);
    expect(next.config.config.settings.logRetentionDays).toBe(30);
    expect(next.config.config.servers.find((server) => server.name === 'linear')).toMatchObject({
      url: 'https://keep.example/mcp',
    });
  });

  it('a restore whose config cannot be saved leaves the secrets as they were (TR-014)', async () => {
    const backup = await made();
    // Settings this MCPier refuses: the save fails after the secrets were chosen.
    backup.settings = { ...backup.settings, logRetentionDays: 0 };
    const next = await computer(NEW_HOME, {}, { 'gh-token': 'gh-here-old' });
    await expect(
      next.backup.restore({
        backup,
        passphrase: 'correct horse',
        settings: true,
        secrets: { 'gh-token': 'overwrite' },
      }),
    ).rejects.toThrow('config invalid');
    expect(await next.store.get('gh-token')).toBe('gh-here-old');
    expect(await next.store.get('files-token')).toBeUndefined();
    expect(next.config.config.servers).toEqual([]);
  });

  it('an OAuth server restores without its sign-in; a missing secret is reported; a bad choice writes nothing', async () => {
    const old = await computer(OLD_HOME, OLD_CONFIG, {});
    const backup = await old.backup.export({});
    expect(backup.secrets).toBeUndefined();
    const next = await computer(NEW_HOME, {
      servers: [{ name: 'files', transport: 'stdio', command: 'node', args: [], env: {} }],
    });
    await expect(next.backup.restore({ backup, servers: { files: 'add' } })).rejects.toThrow('already here');
    await expect(next.backup.restore({ backup, servers: { nope: 'add' } })).rejects.toThrow(
      'no server named "nope"',
    );
    expect(next.config.config.servers.map((server) => server.name)).toEqual(['files']);
    const result = await next.backup.restore({ backup, servers: { files: 'replace' } });
    expect(result.signIn).toEqual(['linear']);
    expect(result.secretsMissing).toEqual(['files-token', 'gh-token']);
  });

  it('refuses what is not a backup, or one from a newer MCPier', async () => {
    const next = await computer(NEW_HOME, {});
    await expect(next.backup.preview({ backup: { hello: 1 } as unknown as BackupFile })).rejects.toThrow(
      'not an MCPier backup',
    );
    await expect(
      next.backup.preview({
        backup: { format: 'mcpier-backup', version: 9, servers: [], profiles: [] } as unknown as BackupFile,
      }),
    ).rejects.toThrow('newer MCPier');
  });

  it('an entry that is not valid is shown with its problem and cannot be restored', async () => {
    const next = await computer(NEW_HOME, {});
    const backup: BackupFile = {
      format: 'mcpier-backup',
      version: 1,
      createdAt: '2026-12-01T00:00:00Z',
      mcpierVersion: '2.0.0',
      servers: [{ name: 'broken', transport: 'stdio' }],
      profiles: [],
    };
    const preview = await next.backup.preview({ backup });
    expect(preview.servers[0]!.problem).toContain('command');
    await expect(next.backup.restore({ backup })).rejects.toThrow('cannot be restored');
    expect((await next.backup.restore({ backup, servers: { broken: 'skip' } })).skipped).toEqual(['broken']);
  });
});

describe('moving paths', () => {
  it('moves Windows paths without case, either slash, and --flag=<path>; leaves others', () => {
    expect(movePath('c:\\users\\ALICE\\x', OLD_HOME, NEW_HOME)).toBe('D:\\Profiles\\bob\\x');
    expect(movePath('C:/Users/alice/x/y', OLD_HOME, NEW_HOME)).toBe('D:\\Profiles\\bob/x/y');
    expect(movePath('--dir=C:\\Users\\alice', OLD_HOME, NEW_HOME)).toBe('--dir=D:\\Profiles\\bob');
    expect(movePath('C:\\Users\\alicette\\x', OLD_HOME, NEW_HOME)).toBeUndefined();
    expect(movePath('npx', OLD_HOME, NEW_HOME)).toBeUndefined();
    expect(movePath('/home/alice/x', '/home/alice', '/home/bob')).toBe('/home/bob/x');
    expect(movePath('/home/Alice/x', '/home/alice', '/home/bob')).toBeUndefined();
    // From Windows to Linux the rest gets slashes; what does not move stays.
    expect(movePath('--dir=C:\\Users\\alice\\a\\b.js', OLD_HOME, '/home/bob')).toBe('--dir=/home/bob/a/b.js');
    expect(movePath('D:\\data', OLD_HOME, '/home/bob')).toBeUndefined();
  });
});

describe('a restore never weakens approvals or the firewall (TR-015)', () => {
  it("keeps this computer's stricter modes, and takes stricter ones from the backup", () => {
    const here = {
      port: 47800,
      approvals: { mode: 'writes' as const },
      firewall: { mode: 'block' as const },
    };
    expect(
      keepStricter(here as never, { approvals: { mode: 'off' }, firewall: { mode: 'warn' } } as never),
    ).toEqual({
      approvals: { mode: 'writes' },
      firewall: { mode: 'block' },
    });
    expect(
      keepStricter(here as never, { approvals: { mode: 'all' }, firewall: { mode: 'block' } } as never),
    ).toEqual({});
    // No approvals block here means the default; a backup with approvals off keeps that default.
    expect(keepStricter({ port: 1 } as never, { approvals: { mode: 'off' } } as never)).toEqual({});
  });
});

describe("a profile's account limits (change 025, bug 9)", () => {
  it('travel in the backup, follow a renamed server, and join a profile that gains one', async () => {
    const rule = { files: { default: 'work', only: ['work'] } };
    const config: McpierConfigInput = {
      servers: [
        {
          name: 'files',
          transport: 'stdio',
          command: 'node',
          args: [],
          env: { A: '1' },
          accounts: [{ name: 'work', env: { A: '2' } }],
        },
      ],
      profiles: [{ name: 'work', servers: ['files'], accounts: rule }],
    };
    const file = await (await computer(OLD_HOME, config)).backup.export();
    expect(file.profiles).toEqual([{ name: 'work', servers: ['files'], accounts: rule }]);

    const fresh = await computer(NEW_HOME, { servers: [] });
    await fresh.backup.restore({ backup: file });
    expect(fresh.config.profile('work')?.accounts).toEqual(rule);

    const other: McpierConfigInput = {
      servers: [{ name: 'files', transport: 'stdio', command: 'node', args: [], env: {} }],
      profiles: [{ name: 'work', servers: ['files'] }],
    };
    const both = await computer(NEW_HOME, other);
    await both.backup.restore({ backup: file, servers: { files: 'rename' } });
    expect(both.config.profile('work')).toEqual({
      name: 'work',
      servers: ['files', 'files-2'],
      accounts: { 'files-2': rule.files },
    });
  });
});

describe('texts for the model (change 033)', () => {
  const withTexts = (metaDescriptions?: Record<string, string>): McpierConfigInput => ({
    settings: metaDescriptions ? { metaDescriptions } : {},
    servers: [],
  });
  const backupOf = async (texts?: Record<string, string>) =>
    (await computer(OLD_HOME, withTexts(texts))).backup.export({ settings: true });
  const HERE = { search_tools: 'Same.', call_tool: 'Only here.', execute: 'Old.' };

  it('the preview names each that changes, and restoring the settings changes exactly those', async () => {
    const backup = await backupOf({ search_tools: 'Same.', execute: 'New.', instructions: 'Hello.' });
    const next = await computer(NEW_HOME, withTexts(HERE));
    expect((await next.backup.preview({ backup })).metaTexts).toEqual([
      { name: 'instructions', text: 'Hello.' },
      { name: 'call_tool' },
      { name: 'execute', text: 'New.' },
    ]);
    await next.backup.restore({ backup });
    expect(next.config.config.settings.metaDescriptions).toEqual(HERE);
    await next.backup.restore({ backup, settings: true });
    expect(next.config.config.settings.metaDescriptions).toEqual(backup.settings!.metaDescriptions);
    expect((await next.backup.preview({ backup })).metaTexts).toEqual([]);
  });

  it('a backup without them changes none', async () => {
    const backup = await backupOf();
    const next = await computer(NEW_HOME, withTexts(HERE));
    expect((await next.backup.preview({ backup })).metaTexts).toBeUndefined();
    await next.backup.restore({ backup, settings: true });
    expect(next.config.config.settings.metaDescriptions).toEqual(HERE);
  });

  it('a value that is not valid is left out of the preview, and the restore refuses it', async () => {
    const next = await computer(NEW_HOME, withTexts(HERE));
    for (const bad of [null, 7, { execute: 7 }]) {
      const backup = await backupOf();
      backup.settings = { ...backup.settings, metaDescriptions: bad };
      expect((await next.backup.preview({ backup })).metaTexts).toBeUndefined();
      await expect(next.backup.restore({ backup, settings: true })).rejects.toMatchObject({
        problems: [expect.stringContaining('settings.metaDescriptions')],
      });
      expect(next.config.config.settings.metaDescriptions).toEqual(HERE);
    }
    const padded = await backupOf();
    padded.settings = { ...padded.settings, metaDescriptions: { ...HERE, execute: '  Old. ' } };
    expect((await next.backup.preview({ backup: padded })).metaTexts).toEqual([]);
  });
});

describe('a Windows backup on Linux (change 031)', () => {
  const CONFIG: McpierConfigInput = {
    settings: { port: 47900, extraPath: ['C:\\Users\\alice\\tools', 'C:\\Program Files\\Git\\bin'] },
    servers: [
      OLD_CONFIG.servers![0]!,
      {
        name: 'left',
        transport: 'stdio',
        command: 'C:\\Tools\\left.exe',
        args: [
          '--db=D:/data/x.db',
          '\\\\nas\\share',
          '.\\server.js',
          '..\\up.js',
          '%APPDATA%\\left',
          // Not paths of Windows.
          '/etc/hosts',
          './here.js',
          'a:b',
          '50%/x',
          '--filter=^\\d+$',
        ],
        cwd: 'D:\\work',
        env: {},
      } as never,
      { name: 'github', transport: 'http', url: 'https://api.github.example/mcp' },
    ],
  };

  it('moves the user folder with forward slashes, and names what is still a Windows path', async () => {
    const old = await computer(OLD_HOME, CONFIG, { 'files-token': 'ft-123456789' });
    const file = await old.backup.export({ settings: true, passphrase: 'correct horse' });
    const here = await computer('/home/bob', { servers: [] }, {}, 'linux');
    const preview = await here.backup.preview({ backup: file, passphrase: 'correct horse' });
    const byName = Object.fromEntries(preview.servers.map((server) => [server.name, server]));
    expect(byName.files!.paths.map((path) => path.to)).toEqual([
      '/home/bob/mcp/files.js',
      '--root=/home/bob/Documents',
      '/home/bob',
      '/home/bob/work',
    ]);
    expect(byName.files!.foreignPaths).toBeUndefined();
    expect(byName.github!.foreignPaths).toBeUndefined();
    expect(byName.left).toMatchObject({ commandMissing: 'C:\\Tools\\left.exe', paths: [] });
    expect(byName.left!.foreignPaths).toEqual([
      { field: 'command', value: 'C:\\Tools\\left.exe' },
      { field: 'args[0]', value: '--db=D:/data/x.db' },
      { field: 'args[1]', value: '\\\\nas\\share' },
      { field: 'args[2]', value: '.\\server.js' },
      { field: 'args[3]', value: '..\\up.js' },
      { field: 'args[4]', value: '%APPDATA%\\left' },
      { field: 'cwd', value: 'D:\\work' },
    ]);
    expect(preview.settingsPaths.map((path) => path.to)).toEqual(['/home/bob/tools']);
    expect(preview.foreignSettingsPaths).toEqual([
      { field: 'settings.extraPath[1]', value: 'C:\\Program Files\\Git\\bin' },
    ]);

    // They do not stop the restore.
    const done = await here.backup.restore({ backup: file, passphrase: 'correct horse', settings: true });
    expect(done.added).toEqual(['files', 'left', 'github']);
    expect(await here.store.get('files-token')).toBe('ft-123456789');
    const files = here.config.config.servers.find((server) => server.name === 'files');
    expect(files).toMatchObject({ args: ['/home/bob/mcp/files.js', '--root=/home/bob/Documents', 'plain'] });
  });

  it('on Windows nothing is called foreign', async () => {
    const old = await computer(OLD_HOME, CONFIG);
    const file = await old.backup.export({ settings: true });
    const preview = await (await computer(NEW_HOME, { servers: [] })).backup.preview({ backup: file });
    expect(JSON.stringify(preview)).not.toContain('foreign');
  });
});

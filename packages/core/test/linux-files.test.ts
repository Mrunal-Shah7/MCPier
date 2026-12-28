// File modes and replacing files on Linux, and the rules for paths, folders and commands there. The
// rules read nothing of the running system, so they are checked on Windows too.
import {
  chmodSync,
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
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataPaths, ensureDataDir, FakePlatform, FORBIDDEN_HOME_ENV, getPlatform } from '../src/index.js';
import { linuxFileSecurity, replaceFile } from '../src/platform/linux/files.js';
import { linuxDefaultDataDir } from '../src/platform/linux/folders.js';
import { linuxRules } from '../src/platform/linux/rules.js';
import { hasBrowser } from '../src/platform/linux/browser.js';

describe('Linux rules', () => {
  it('the data directory: MCPIER_HOME, else ~/.local/share/mcpier', () => {
    expect(linuxDefaultDataDir({ HOME: '/home/ann' })).toBe('/home/ann/.local/share/mcpier');
    expect(linuxDefaultDataDir({ HOME: '/home/ann', MCPIER_HOME: '/srv/m/../mcpier/' })).toBe('/srv/mcpier');
  });

  it('paths and variables that differ in case are different', () => {
    expect(linuxRules.samePath('/a/B', '/a/b')).toBe(false);
    expect(linuxRules.isInside('/a/b/../b/c', '/a/b')).toBe(true);
    expect(linuxRules.isInside('/a/bc', '/a/b')).toBe(false);
    expect(linuxRules.isInside('/a/B/c', '/a/b')).toBe(false);
    expect(linuxRules.childEnv({ PATH: '/bin', path: 'x' }, ['/opt/a'], { Path: 'y' })).toEqual({
      PATH: '/opt/a:/bin',
      path: 'x',
      Path: 'y',
    });
  });

  it('client files: the home and config folders, and no Claude Desktop', () => {
    const files = (env: NodeJS.ProcessEnv) =>
      Object.fromEntries(
        linuxRules.clientLocations(linuxRules.clientFolders(env)!).map((l) => [l.client, l.file]),
      );
    expect(files({ HOME: '/home/ann' })).toEqual({
      cursor: '/home/ann/.cursor/mcp.json',
      vscode: '/home/ann/.config/Code/User/mcp.json',
      copilot: '/home/ann/.copilot/mcp-config.json',
      codex: '/home/ann/.codex/config.toml',
      'claude-code': '/home/ann/.claude.json',
      devin: '/home/ann/.config/devin/mcp_config.json',
      cline: '/home/ann/.cline/data/settings/cline_mcp_settings.json',
      // The last of its two.
      opencode: '/home/ann/.config/opencode/opencode.jsonc',
    });
    expect(files({ HOME: '/home/ann', XDG_CONFIG_HOME: '/cfg' }).vscode).toBe('/cfg/Code/User/mcp.json');
    // The stand-in counts only under the guard, and then XDG_CONFIG_HOME does not.
    const standIn = { HOME: '/home/ann', MCPIER_TEST_CLIENT_ROOT: '/tmp/r', XDG_CONFIG_HOME: '/cfg' };
    expect(files(standIn)['claude-code']).toBe('/home/ann/.claude.json');
    expect(files({ ...standIn, [FORBIDDEN_HOME_ENV]: '/home/ann/.local/share/mcpier' }).vscode).toBe(
      '/tmp/r/.config/Code/User/mcp.json',
    );
  });

  it('the real folders the test guard forbids, with and without XDG_CONFIG_HOME', () => {
    const env = { [FORBIDDEN_HOME_ENV]: '/home/ann/.local/share/mcpier' };
    expect(linuxRules.realClientFolders({})).toEqual([]);
    expect(linuxRules.realClientFolders(env).map((f) => [f.profile, f.appData])).toEqual([
      ['/home/ann', '/home/ann/.config'],
    ]);
    expect(linuxRules.realClientFolders({ ...env, XDG_CONFIG_HOME: '/cfg' }).map((f) => f.appData)).toEqual([
      '/home/ann/.config',
      '/cfg',
    ]);
  });

  it('what the service runs: the variables that are set, and a PATH that lasts', () => {
    const launch = { nodePath: '/opt/node/bin/node', cliEntry: '/opt/a b/mcpier.js' };
    const PATH = '/run/user/1/fnm/bin:/usr/bin:bin::/opt/node/bin:/usr/bin:/tmp/x';
    const plain = linuxRules.autostartAction({ ...launch, env: { HOME: '/home/ann', PATH } });
    expect(plain).toEqual({
      command: '/opt/node/bin/node',
      arguments: "'/opt/a b/mcpier.js' run-gateway",
      args: ['/opt/a b/mcpier.js', 'run-gateway'],
      env: { PATH: '/opt/node/bin:/usr/bin' },
      workingDirectory: '/home/ann/.local/share/mcpier',
    });
    const set = { HOME: '/h', PATH: '', MCPIER_HOME: '/srv/m', MCPIER_PORT: '5000', XDG_CONFIG_HOME: '/cfg' };
    const full = linuxRules.autostartAction({ ...launch, env: set });
    expect(full.env).toEqual({
      PATH: '/opt/node/bin',
      MCPIER_HOME: '/srv/m',
      MCPIER_PORT: '5000',
      XDG_CONFIG_HOME: '/cfg',
    });
    expect(full.workingDirectory).toBe('/srv/m');
    expect(linuxRules.describeAutostart(full).paths).toEqual([
      { role: 'node', path: '/opt/node/bin/node', exists: false },
      { role: 'cli', path: '/opt/a b/mcpier.js', exists: false },
    ]);
  });

  it('no browser without a screen, over SSH, or without xdg-open', () => {
    expect(hasBrowser({ PATH: '' })).toBe(false);
    expect(hasBrowser({ DISPLAY: ':0', PATH: '' })).toBe(false);
    expect(hasBrowser({ MCPIER_TEST_OPEN_LOG: '/x' })).toBe(false);
    // Under the test guard the log takes the browser's place.
    expect(hasBrowser({ MCPIER_TEST_OPEN_LOG: '/x', [FORBIDDEN_HOME_ENV]: '/real' })).toBe(true);
  });
});

describe('the data directory is restricted again at every start (Linux)', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'mcpier-files-'));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const platformWith = (restricted: boolean) => {
    const platform = new FakePlatform();
    vi.spyOn(platform.files, 'describeAccess').mockResolvedValue({
      restricted,
      others: restricted ? [] : ['every user'],
      protectedFromInheritance: true,
    });
    Object.assign(platform.files, { checkEveryStart: true });
    return platform;
  };

  it('an open one is closed; one that cannot be is refused and never deleted', async () => {
    const dir = join(root, 'home');
    mkdirSync(dir);
    writeFileSync(join(dir, 'mine.txt'), 'kept');
    const open = platformWith(false);
    await ensureDataDir(dir, open);
    expect(open.files.restricted[0]).toEqual({ path: dir, kind: 'directory' });

    const stuck = platformWith(false);
    stuck.files.failWith = new Error('its mode stays 777');
    await expect(ensureDataDir(dir, stuck)).rejects.toThrow('its mode stays 777');
    expect(readFileSync(join(dir, 'mine.txt'), 'utf8')).toBe('kept');

    const closed = platformWith(true);
    await ensureDataDir(dir, closed);
    expect(closed.files.restricted).toEqual([]);
  });
});

describe.runIf(process.platform === 'linux')('Linux platform: files', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'mcpier-files-'));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const mode = (path: string) => (statSync(path).mode & 0o777).toString(8);

  it('a new data directory is 700 and its keys 600; an open one is closed at the next start', async () => {
    const dir = join(root, 'home');
    await ensureDataDir(dir, getPlatform());
    const paths = dataPaths(dir);
    expect([mode(dir), mode(paths.adminToken), mode(paths.stateKey)]).toEqual(['700', '600', '600']);
    chmodSync(dir, 0o755);
    expect(await linuxFileSecurity.describeAccess(dir)).toEqual({
      restricted: false,
      others: ['its group', 'every user'],
      protectedFromInheritance: true,
    });
    await ensureDataDir(dir, getPlatform());
    expect(mode(dir)).toBe('700');
    expect((await linuxFileSecurity.describeAccess(dir)).restricted).toBe(true);
  });

  it('says so when a file cannot be restricted', async () => {
    await expect(linuxFileSecurity.restrictToCurrentUser(join(root, 'gone'), 'file')).rejects.toThrow(
      /Could not restrict access to .*gone/,
    );
  });

  it('replacing a file keeps its mode, and a new one is private', () => {
    const file = join(root, 'client.json');
    replaceFile(file, Buffer.from('new'));
    expect(mode(file)).toBe('600');
    chmodSync(file, 0o644);
    replaceFile(file, Buffer.from('newer'));
    expect([mode(file), readFileSync(file, 'utf8')]).toEqual(['644', 'newer']);
    expect(readdirSync(root)).toEqual(['client.json']);
  });

  it('replacing a link replaces what it points at; a link to nothing is refused by name', () => {
    const dotfiles = join(root, 'dotfiles');
    mkdirSync(dotfiles);
    writeFileSync(join(dotfiles, 'claude.json'), 'old', { mode: 0o600 });
    const link = join(root, '.claude.json');
    symlinkSync('dotfiles/claude.json', link);
    replaceFile(link, Buffer.from('new'));
    expect(readlinkSync(link)).toBe('dotfiles/claude.json');
    expect(readFileSync(join(dotfiles, 'claude.json'), 'utf8')).toBe('new');
    expect(mode(join(dotfiles, 'claude.json'))).toBe('600');

    const dangling = join(root, 'dangling');
    symlinkSync('nowhere', dangling);
    expect(() => replaceFile(dangling, Buffer.from('x'))).toThrow(
      `${dangling} is a link to nowhere, which does not exist.`,
    );
    expect(existsSync(join(root, 'nowhere'))).toBe(false);
  });

  it('finds a command that can be run, once for folders that are the same', () => {
    const bin = join(root, 'usr', 'bin');
    mkdirSync(bin, { recursive: true });
    symlinkSync(bin, join(root, 'bin'));
    writeFileSync(join(bin, 'mcpier'), '', { mode: 0o755 });
    writeFileSync(join(bin, 'notes'), '', { mode: 0o644 });
    const env = { PATH: `${join(root, 'none')}:${join(root, 'bin')}:${bin}` };
    expect(linuxRules.findAllCommands('mcpier', env)).toEqual([join(root, 'bin', 'mcpier')]);
    expect(linuxRules.findCommand('mcpier', env, '/')).toBe(join(root, 'bin', 'mcpier'));
    expect(linuxRules.findCommand('notes', env, '/')).toBeUndefined();
    expect(linuxRules.findCommand('MCPIER', env, '/')).toBeUndefined();
    expect(linuxRules.findCommand('./bin/mcpier', {}, root)).toBe(join(root, 'bin', 'mcpier'));
  });
});

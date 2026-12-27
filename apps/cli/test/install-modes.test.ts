// Sprint 8, Phase 4: install modes (decision record D-090). Detection from injected paths, the
// command forms MCPier writes for other programs in each mode (snippets, autostart), autostart
// refused under npx, and the doctor's new checks, passing and failing.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  autostartAction,
  detectInstallMode,
  ensureDataDir,
  FakeAutostart,
  FakePlatform,
  installInfo,
  packageRoot,
  splitWindowsArgs,
  type InstallProbe,
} from '@mcpier/core';
import {
  AUTOSTART_TEST_TASK_PREFIX,
  connectSnippet,
  mcpierCommand,
  npxPackageSpec,
  updateCommand,
  type DoctorReport,
  type InstallInfo,
} from '@mcpier/shared';
import { autostartEnable, type AutostartDeps } from '../src/commands/autostart.js';
import { runDoctor, type DoctorDeps } from '../src/doctor/checks.js';
import { findAllCommands } from '../src/doctor/find-command.js';
import { CliError } from '../src/errors.js';
import { CLI_ENTRY } from '../../../test/helpers/cli.js';
import { createTempHome, type TempHome } from '../../../test/helpers/temp-home.js';

const onWindows = process.platform === 'win32';
const AUTOSTART = onWindows ? 'autostart' : 'service';
const scratch: string[] = [];
const homes: TempHome[] = [];
afterAll(async () => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
  for (const home of homes) await home.cleanup();
});
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'mcpier-install-'));
  scratch.push(dir);
  return dir;
};

/** A probe over a fixed set of files and links (lower-case keys). */
function probe(files: string[], links: Record<string, string> = {}): InstallProbe {
  const known = new Set(files.map((file) => file.toLowerCase()));
  return { exists: (path) => known.has(path.toLowerCase()), realpath: (path) => links[path] ?? path };
}

describe('install mode detection', () => {
  it('repo: the workspace root (it has pnpm-workspace.yaml), also through a global link', () => {
    const root = resolve('code', 'MCPier');
    const entry = join(root, 'apps', 'cli', 'dist', 'mcpier.js');
    const workspace = join(root, 'pnpm-workspace.yaml');
    expect(detectInstallMode(root, entry, probe([workspace]))).toBe('repo');
    const link = resolve('pnpm', 'global', '5', 'node_modules', '@mcpier', 'cli', 'dist', 'mcpier.js');
    expect(detectInstallMode(root, link, probe([workspace], { [link]: entry }))).toBe('repo');
  });

  it('global: an installed package', () => {
    const root = 'C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\mcpier-gateway';
    expect(detectInstallMode(root, `${root}\\lib\\mcpier.js`, probe([]))).toBe('global');
  });

  it("npx: npm's temporary cache", () => {
    const root =
      'C:\\Users\\me\\AppData\\Local\\npm-cache\\_npx\\9833c18b2d85bc59\\node_modules\\mcpier-gateway';
    expect(detectInstallMode(root, `${root}\\lib\\mcpier.js`, probe([]))).toBe('npx');
    expect(
      detectInstallMode(root.replace(/\\/g, '/'), `${root.replace(/\\/g, '/')}/lib/mcpier.js`, probe([])),
    ).toBe('npx');
  });

  it('this checkout runs in repo mode, with its own root and version', () => {
    const info = installInfo(CLI_ENTRY);
    expect(info.mode).toBe('repo');
    expect(info.root.toLowerCase()).toBe(packageRoot().toLowerCase());
    expect(info.nodePath).toBe(process.execPath);
  });
});

const INSTALL = (mode: InstallInfo['mode']): InstallInfo => ({
  mode,
  root:
    mode === 'repo'
      ? 'C:\\code\\MCPier'
      : 'C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\mcpier-gateway',
  entry:
    mode === 'repo'
      ? 'C:\\code\\MCPier\\apps\\cli\\dist\\mcpier.js'
      : 'C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\mcpier-gateway\\lib\\mcpier.js',
  nodePath: 'C:\\Program Files\\nodejs\\node.exe',
  version: '1.2.0',
});

describe('command forms per mode', () => {
  it('repo and global: node.exe and the entry script; npx: npx -y mcpier-gateway@<major>', () => {
    for (const mode of ['repo', 'global'] as const) {
      expect(mcpierCommand(INSTALL(mode))).toEqual({
        command: INSTALL(mode).nodePath,
        args: [INSTALL(mode).entry],
      });
    }
    expect(mcpierCommand(INSTALL('npx'))).toEqual({ command: 'npx', args: ['-y', 'mcpier-gateway@1'] });
    expect(npxPackageSpec('12.3.4')).toBe('mcpier-gateway@12');
  });

  it('bridge snippets follow the mode; HTTP snippets do not change', () => {
    const base = { nodePath: INSTALL('global').nodePath, cliEntry: INSTALL('global').entry, port: 47800 };
    expect(JSON.parse(connectSnippet('claude-desktop', base).snippet).mcpServers.mcpier).toEqual({
      command: base.nodePath,
      args: [base.cliEntry, 'stdio'],
    });
    const npx = { ...base, launcher: mcpierCommand(INSTALL('npx')) };
    expect(JSON.parse(connectSnippet('claude-desktop', npx).snippet).mcpServers.mcpier).toEqual({
      command: 'npx',
      args: ['-y', 'mcpier-gateway@1', 'stdio'],
    });
    expect(connectSnippet('codex', { ...npx, profile: 'work' }).snippet).toContain(
      "args = ['-y', 'mcpier-gateway@1', 'stdio', '--profile', 'work']",
    );
    expect(connectSnippet('generic', npx).snippet).toContain('npx -y mcpier-gateway@1 stdio');
    expect(connectSnippet('cursor', npx).snippet).toBe(connectSnippet('cursor', base).snippet);
  });

  it('the update command per mode', () => {
    expect(updateCommand('global')).toBe('npm install -g mcpier-gateway@latest');
    expect(updateCommand('npx')).toBe('npx -y mcpier-gateway@latest');
    expect(updateCommand('repo')).toMatch(/^Pull the latest changes .* pnpm install && pnpm build$/);
  });
});

function autostartDeps(mode: InstallInfo['mode']) {
  const lines: string[] = [];
  const control = new FakeAutostart();
  const deps: AutostartDeps = {
    control,
    taskName: `${AUTOSTART_TEST_TASK_PREFIX}install`,
    nodePath: process.execPath,
    env: { SystemRoot: 'C:\\Windows' },
    out: (line) => lines.push(line),
    install: () => INSTALL(mode),
  };
  return { deps, control, lines };
}

describe('autostart per mode', () => {
  it.runIf(onWindows).each(['repo', 'global'] as const)(
    '%s: the task runs node.exe with the entry script',
    async (mode) => {
      const run = autostartDeps(mode);
      expect(await autostartEnable({ cliEntry: 'ignored' }, run.deps)).toBe(0);
      const task = run.control.tasks.get(run.deps.taskName)!;
      expect(splitWindowsArgs(task.arguments)).toEqual([
        '--headless',
        process.execPath,
        INSTALL(mode).entry,
        'start',
        '--no-open',
      ]);
    },
  );

  it('npx: refused, saying to install globally first; no task is created', async () => {
    const run = autostartDeps('npx');
    const error = await autostartEnable({ cliEntry: 'ignored' }, run.deps).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CliError);
    expect((error as CliError).message).toMatch(/running through npx, whose cache is temporary/);
    expect((error as CliError).options.hint).toBe(
      'Install it globally first (npm install -g mcpier-gateway), then run: mcpier autostart enable',
    );
    expect(run.control.tasks.size).toBe(0);
  });
});

describe.runIf(process.platform === 'win32')('finding every mcpier on PATH', () => {
  it('lists each folder once, in PATH order', () => {
    const first = tempDir();
    const second = tempDir();
    const empty = tempDir();
    writeFileSync(join(first, 'mcpier.cmd'), '');
    writeFileSync(join(second, 'mcpier.CMD'), '');
    writeFileSync(join(second, 'mcpier'), ''); // a shell script Windows cannot run
    const env = { PATH: [first, empty, second, first].join(';'), PATHEXT: '.EXE;.CMD' };
    // The match is named with PATHEXT's spelling (Windows file names ignore case).
    expect(findAllCommands('mcpier', env)).toEqual([join(first, 'mcpier.CMD'), join(second, 'mcpier.CMD')]);
    expect(findAllCommands('mcpier', { PATH: empty, PATHEXT: '.CMD' })).toEqual([]);
  });
});

describe("doctor's install checks", () => {
  async function doctor(change: Partial<DoctorDeps> & { config?: unknown } = {}): Promise<DoctorReport> {
    const home = createTempHome();
    homes.push(home);
    const platform = new FakePlatform();
    await ensureDataDir(home.dir, platform);
    if (change.config) writeFileSync(home.paths.config, JSON.stringify(change.config));
    const { config: _config, ...rest } = change;
    const deps: DoctorDeps = {
      env: { PATH: tempDir(), PATHEXT: '.EXE;.CMD' },
      paths: home.paths,
      cliVersion: '1.2.0',
      nodeVersion: '24.21.0',
      files: platform.files,
      skipped: 'skipped in this test',
      autostartTaskName: `${AUTOSTART_TEST_TASK_PREFIX}doctor-install`,
      probe: async () => ({ kind: 'none' }),
      adminGet: async () => {
        throw new Error('not running');
      },
      ...rest,
    };
    return runDoctor(deps);
  }
  const check = (report: DoctorReport, id: string) => report.checks.find((entry) => entry.id === id);

  it('the install mode: passes for repo and global, warns under npx with the fix', async () => {
    expect(check(await doctor({ install: INSTALL('global') }), 'install-mode')).toMatchObject({
      status: 'pass',
      message: expect.stringContaining('installed globally with npm (global)'),
    });
    expect(check(await doctor({ install: INSTALL('repo') }), 'install-mode')?.status).toBe('pass');
    expect(check(await doctor({ install: INSTALL('npx') }), 'install-mode')).toMatchObject({
      status: 'warn',
      fix: expect.stringContaining('npm install -g mcpier-gateway'),
    });
    // Without install information (older callers), the check is not made.
    expect(check(await doctor(), 'install-mode')).toBeUndefined();
  });

  it('more than one mcpier on PATH warns and says which runs; one passes; none warns', async () => {
    const two = await doctor({ mcpierOnPath: () => ['C:\\a\\mcpier.cmd', 'C:\\b\\mcpier.cmd'] });
    expect(check(two, 'mcpier-on-path')).toMatchObject({
      status: 'warn',
      message:
        'More than one "mcpier" is on the PATH: C:\\a\\mcpier.cmd, C:\\b\\mcpier.cmd. The first one runs.',
      fix: expect.stringContaining('pnpm remove -g @mcpier/cli'),
    });
    expect(check(await doctor({ mcpierOnPath: () => ['C:\\a\\mcpier.cmd'] }), 'mcpier-on-path')?.status).toBe(
      'pass',
    );
    expect(check(await doctor({ mcpierOnPath: () => [] }), 'mcpier-on-path')?.status).toBe('warn');
  });

  it('autostart pointing at another install warns; at this one passes; at a missing file fails', async () => {
    const control = new FakeAutostart();
    const task = `${AUTOSTART_TEST_TASK_PREFIX}doctor-install`;
    await control.enable(task, autostartAction({ nodePath: process.execPath, cliEntry: CLI_ENTRY }));
    const elsewhere = await doctor({
      autostart: control,
      install: { ...INSTALL('global'), entry: 'C:\\other\\mcpier.js' },
    });
    expect(check(elsewhere, AUTOSTART)).toMatchObject({
      status: 'warn',
      message: expect.stringContaining('starts another MCPier'),
      fix: expect.stringContaining('mcpier autostart enable'),
    });
    const here = await doctor({ autostart: control, install: { ...INSTALL('repo'), entry: CLI_ENTRY } });
    expect(check(here, AUTOSTART)?.status).toBe('pass');
    await control.enable(
      task,
      autostartAction({ nodePath: process.execPath, cliEntry: 'C:\\gone\\mcpier.js' }),
    );
    expect(check(await doctor({ autostart: control, install: INSTALL('global') }), AUTOSTART)?.status).toBe(
      'fail',
    );
  });

  it('profiles naming missing servers warn; valid ones pass', async () => {
    const servers = [{ name: 'alpha', transport: 'stdio', command: 'x' }];
    const bad = await doctor({
      config: { servers, profiles: [{ name: 'work', servers: ['alpha', 'gone'] }] },
    });
    expect(check(bad, 'profiles')).toMatchObject({
      status: 'warn',
      message: expect.stringContaining('profiles[0].servers[1]: there is no server named "gone"'),
    });
    const good = await doctor({ config: { servers, profiles: [{ name: 'work', servers: ['alpha'] }] } });
    expect(check(good, 'profiles')).toMatchObject({
      status: 'pass',
      message: 'Profiles are valid (1): work.',
    });
  });
});

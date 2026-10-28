// Sprint 9, Phase 1: the npm package is `mcpier-gateway`; the command stays `mcpier`. The npx
// form, the update check, the stored update result, doctor's case for an old install of the 1.2.0
// package `mcpier`, and every fix text and hint that names the package.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createGatewayLogger,
  ensureDataDir,
  FakeAutostart,
  FakePlatform,
  readUpdateState,
  UPDATE_REGISTRY_URL,
  UpdateChecker,
} from '@mcpier/core';
import {
  AUTOSTART_TEST_TASK_PREFIX,
  connectSnippet,
  mcpierCommand,
  npxPackageSpec,
  PACKAGE_BIN,
  PACKAGE_NAME,
  updateCommand,
  type DoctorReport,
  type InstallInfo,
} from '@mcpier/shared';
import { autostartEnable } from '../src/commands/autostart.js';
import { CliError } from '../src/errors.js';
import { OLD_PACKAGE_NAME, runDoctor, type DoctorDeps } from '../src/doctor/checks.js';
import { createTempHome, type TempHome } from '../../../test/helpers/temp-home.js';

const homes: TempHome[] = [];
const dirs: string[] = [];
afterAll(async () => {
  for (const home of homes) await home.cleanup();
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'mcpier-rename-'));
  dirs.push(dir);
  return dir;
};

const NPX: InstallInfo = {
  mode: 'npx',
  root: 'C:\\Users\\me\\AppData\\Local\\npm-cache\\_npx\\1\\node_modules\\mcpier-gateway',
  entry: 'C:\\Users\\me\\AppData\\Local\\npm-cache\\_npx\\1\\node_modules\\mcpier-gateway\\lib\\mcpier.js',
  nodePath: 'C:\\Program Files\\nodejs\\node.exe',
  version: '1.3.0',
};

describe('the package name', () => {
  it('is mcpier-gateway, and the command stays mcpier', () => {
    expect(PACKAGE_NAME).toBe('mcpier-gateway');
    expect(PACKAGE_BIN).toBe('mcpier');
    // The workspace root carries the same name, so packageRoot() finds it.
    const root = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
      name: string;
    };
    expect(root.name).toBe(PACKAGE_NAME);
  });

  it('the npx command form runs mcpier-gateway@<major>, whose one bin is mcpier', () => {
    expect(npxPackageSpec('1.3.0')).toBe('mcpier-gateway@1');
    expect(mcpierCommand(NPX)).toEqual({ command: 'npx', args: ['-y', 'mcpier-gateway@1'] });
    const snippet = connectSnippet('claude-desktop', {
      nodePath: NPX.nodePath,
      cliEntry: NPX.entry,
      port: 47800,
      launcher: mcpierCommand(NPX),
    }).snippet;
    expect(snippet).toContain('"command": "npx"');
    expect(snippet).toContain('"-y",\n        "mcpier-gateway@1",\n        "stdio"');
  });

  it('the update check asks the registry for mcpier-gateway', () => {
    expect(UPDATE_REGISTRY_URL).toBe('https://registry.npmjs.org/mcpier-gateway');
    expect(updateCommand('global')).toBe('npm install -g mcpier-gateway@latest');
    expect(updateCommand('npx')).toBe('npx -y mcpier-gateway@latest');
  });
});

describe('the stored update result', () => {
  it('a result stored for "mcpier" (or before the name was recorded) is ignored as a whole', () => {
    const dir = tempDir();
    const file = join(dir, 'update-check.json');
    // What 1.2.0 wrote: the other project's version, and no package field.
    writeFileSync(
      file,
      JSON.stringify({ latest: '2.0.0', checkedAt: new Date().toISOString(), dismissed: '2.0.0' }),
    );
    expect(readUpdateState(file)).toEqual({});
    writeFileSync(file, JSON.stringify({ package: 'mcpier', latest: '2.0.0' }));
    expect(readUpdateState(file)).toEqual({});
    writeFileSync(file, JSON.stringify({ package: PACKAGE_NAME, latest: '2.0.0' }));
    expect(readUpdateState(file)).toEqual({ latest: '2.0.0' });
  });

  it('the checker records the package name it checked for, and ignores a foreign file', async () => {
    const dir = tempDir();
    const file = join(dir, 'update-check.json');
    writeFileSync(file, JSON.stringify({ latest: '9.9.9', checkedAt: new Date().toISOString() }));
    const asked: string[] = [];
    const log = createGatewayLogger({ file: join(dir, 'gateway.log') });
    const checker = new UpdateChecker({
      file,
      version: '1.3.0',
      mode: 'global',
      enabled: () => true,
      logger: log.logger,
      timers: { set: () => undefined, clear: () => {} },
      fetcher: async (url) => {
        asked.push(url);
        return {
          status: 200,
          body: JSON.stringify({ 'dist-tags': { latest: '1.3.0' }, versions: { '1.3.0': {} } }),
        };
      },
    });
    // The other project's 9.9.9 is never shown.
    expect(checker.status()).toMatchObject({ available: false, notice: false });
    expect(checker.status().latest).toBeUndefined();
    await checker.check('manual');
    checker.close();
    log.close();
    expect(asked).toEqual([UPDATE_REGISTRY_URL]);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
      package: 'mcpier-gateway',
      latest: '1.3.0',
    });
  });
});

describe('doctor: an old install of the 1.2.0 package named mcpier', () => {
  async function doctor(change: Partial<DoctorDeps>): Promise<DoctorReport> {
    const home = createTempHome();
    homes.push(home);
    const platform = new FakePlatform();
    await ensureDataDir(home.dir, platform);
    return runDoctor({
      env: { PATH: '' },
      paths: home.paths,
      cliVersion: '1.3.0',
      nodeVersion: '24.21.0',
      files: platform.files,
      skipped: 'skipped in this test',
      autostartTaskName: `${AUTOSTART_TEST_TASK_PREFIX}rename`,
      probe: async () => ({ kind: 'none' }),
      adminGet: async () => {
        throw new Error('not running');
      },
      ...change,
    });
  }
  const check = (report: DoctorReport, id: string) => report.checks.find((entry) => entry.id === id);
  // npm's shims for a global install name the package folder and the bin's script.
  const shim = (pkg: string) =>
    `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n"%_prog%"  "%dp0%\\node_modules\\${pkg}\\lib\\mcpier.js" %*\r\n`;

  it('warns with npm uninstall -g mcpier when a shim on PATH runs the old package', async () => {
    const shims: Record<string, string> = {
      'C:\\npm\\mcpier.cmd': shim('mcpier'),
      'C:\\new\\mcpier.cmd': shim('mcpier-gateway'),
    };
    const report = await doctor({
      mcpierOnPath: () => Object.keys(shims),
      readShim: (path) => shims[path],
    });
    expect(check(report, 'old-package')).toMatchObject({
      status: 'warn',
      message: expect.stringContaining('C:\\npm\\mcpier.cmd'),
      fix: expect.stringContaining(`npm uninstall -g ${OLD_PACKAGE_NAME}`),
    });
    expect(check(report, 'old-package')?.message).not.toContain('C:\\new\\mcpier.cmd');
    // Two on PATH: the general check also names both packages' uninstall commands.
    expect(check(report, 'mcpier-on-path')).toMatchObject({
      status: 'warn',
      fix: expect.stringMatching(
        /npm uninstall -g mcpier-gateway, or npm uninstall -g mcpier for the 1\.2\.0/,
      ),
    });
  });

  it('passes when every shim runs mcpier-gateway (or the repository link)', async () => {
    const report = await doctor({
      mcpierOnPath: () => ['C:\\new\\mcpier.cmd', 'C:\\pnpm\\mcpier.cmd'],
      readShim: (path) =>
        path.startsWith('C:\\new')
          ? shim('mcpier-gateway')
          : '"%dp0%\\global\\5\\node_modules\\@mcpier\\cli\\dist\\mcpier.js" %*',
    });
    expect(check(report, 'old-package')).toMatchObject({ status: 'pass' });
  });

  it('is not made without a way to read shims (older callers)', async () => {
    expect(check(await doctor({ mcpierOnPath: () => [] }), 'old-package')).toBeUndefined();
  });
});

describe('every fix text and hint names mcpier-gateway', () => {
  it('doctor under npx, and with no mcpier on PATH', async () => {
    const home = createTempHome();
    homes.push(home);
    const platform = new FakePlatform();
    await ensureDataDir(home.dir, platform);
    const report = await runDoctor({
      env: { PATH: '' },
      paths: home.paths,
      cliVersion: '1.3.0',
      nodeVersion: '24.21.0',
      files: platform.files,
      skipped: 'skipped in this test',
      autostartTaskName: `${AUTOSTART_TEST_TASK_PREFIX}rename-fix`,
      probe: async () => ({ kind: 'none' }),
      adminGet: async () => {
        throw new Error('not running');
      },
      install: NPX,
      mcpierOnPath: () => [],
    });
    const fixes = report.checks.filter((entry) => entry.fix).map((entry) => entry.fix!);
    expect(fixes.find((fix) => fix.includes('npm install -g'))).toContain('npm install -g mcpier-gateway');
    for (const fix of fixes) expect(fix).not.toMatch(/install -g mcpier(?![-\w])/);
  });

  it('the autostart refusal under npx', async () => {
    const lines: string[] = [];
    const error = await autostartEnable(
      { cliEntry: NPX.entry },
      {
        control: new FakeAutostart(),
        taskName: `${AUTOSTART_TEST_TASK_PREFIX}rename`,
        nodePath: NPX.nodePath,
        env: {},
        out: (line) => lines.push(line),
        install: () => NPX,
      },
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CliError);
    expect((error as CliError).options.hint).toContain('npm install -g mcpier-gateway');
  });
});

// Change 049: MCPier installs a newer version of itself when asked: where that can be done, what npm is
// told, that nothing stops when npm fails, that a version that does not run is taken back, and the route.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { UPDATE_PATHS, type InstallInfo, type UpdateStatus } from '@mcpier/shared';
import {
  createGatewayLogger,
  getPlatform,
  installedVersion,
  npmInstallOf,
  npmProblem,
  putBack,
  removeSetAside,
  SelfUpdate,
  type RunNode,
  type SelfUpdateOptions,
} from '../src/index.js';
import { startTestGateway } from '../../../test/helpers/gateway.js';

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
const windows = process.platform === 'win32';

/** A prefix as npm makes it, with a stand-in for MCPier in it. */
function globalInstall(version = '2.0.0'): { install: InstallInfo; modules: string; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'mcpier-self-update-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const modules = windows ? join(dir, 'node_modules') : join(dir, 'lib', 'node_modules');
  const root = join(modules, 'mcpier-gateway');
  mkdirSync(join(root, 'lib'), { recursive: true });
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'mcpier-gateway', version, bin: { mcpier: 'lib/mcpier.js' } }),
  );
  if (!windows) mkdirSync(join(dir, 'bin'));
  writeFileSync(windows ? join(dir, 'mcpier.cmd') : join(dir, 'bin', 'mcpier'), '');
  const entry = join(root, 'lib', 'mcpier.js');
  writeFileSync(entry, '');
  return { install: { mode: 'global', root, entry, nodePath: process.execPath, version }, modules, dir };
}

const setVersion = (root: string, version: string) =>
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'mcpier-gateway', version, bin: { mcpier: 'lib/mcpier.js' } }),
  );

/** npm and the new version, as they answer in a test. */
function world(answers: { install?: string[]; version?: string } = {}) {
  const { install, dir } = globalInstall();
  const log = createGatewayLogger({ file: join(dir, 'gateway.log') });
  cleanups.push(() => log.close());
  const ran: string[][] = [];
  const problems = [...(answers.install ?? [])];
  const run: RunNode = async (args) => {
    ran.push(args);
    if (args.includes('install')) {
      const problem = problems.shift();
      if (!problem) setVersion(install.root, args.at(-1)!.split('@')[1]!);
      return problem ? { code: 1, stdout: '', stderr: problem } : { code: 0, stdout: '', stderr: '' };
    }
    return { code: 0, stdout: `${answers.version ?? '2.1.0'}\n`, stderr: 'a warning of Node' };
  };
  const helped: string[][] = [];
  const options: SelfUpdateOptions = {
    install,
    resultFile: join(dir, 'update-result.json'),
    logger: log.logger,
    run,
    startHelper: async (command, args) => helped.push([command, ...args]),
  };
  const update = new SelfUpdate(options);
  const states: (string | undefined)[] = [];
  update.on('changed', () => states.push(update.status().install.state));
  const until = async (check: () => boolean) => {
    for (let i = 0; i < 200 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(check()).toBe(true);
  };
  return { update, options, ran, helped, states, install, until };
}

describe('where it can be done (AC-4)', () => {
  it('in a global npm installation only, and says why not elsewhere', () => {
    const { install, modules, dir } = globalInstall();
    expect(npmInstallOf(install)).toMatchObject({ prefix: dir, modules });
    expect(npmInstallOf({ ...install, mode: 'npx' })).toEqual({ reason: expect.stringContaining('npx') });
    expect(npmInstallOf({ ...install, mode: 'repo' })).toEqual({
      reason: expect.stringContaining('repository'),
    });
    // As pnpm and others lay it out: no command of npm's in the prefix.
    rmSync(windows ? join(dir, 'mcpier.cmd') : join(dir, 'bin', 'mcpier'));
    expect(npmInstallOf(install)).toEqual({ reason: expect.stringContaining('npm install -g') });
    const other = globalInstall().install;
    expect(npmInstallOf({ ...other, nodePath: join(dir, 'nowhere', 'node') })).toEqual(
      existsSync('/usr/share/nodejs/npm/bin/npm-cli.js')
        ? expect.anything()
        : { reason: expect.stringContaining('npm was not found') },
    );
  });
});

describe('an update', () => {
  it('installs exactly the version asked for where MCPier is, tries it, and hands over to it', async () => {
    const w = world();
    w.update.start('2.1.0');
    expect(() => w.update.start('2.1.0')).toThrow('being updated to 2.1.0 already');
    await w.until(() => w.helped.length === 1);
    const [npm, version] = w.ran;
    expect(npm!.slice(1, 5)).toEqual([
      'install',
      '--global',
      '--prefix',
      npmInstallOf(w.install) && (npmInstallOf(w.install) as { prefix: string }).prefix,
    ]);
    expect(npm!.at(-1)).toBe('mcpier-gateway@2.1.0');
    expect(version).toEqual([w.install.entry, '--version']);
    expect(w.helped[0]).toEqual([
      process.execPath,
      w.install.entry,
      'finish-update',
      '--from',
      '2.0.0',
      '--to',
      '2.1.0',
    ]);
    expect(w.states).toEqual(['installing', 'restarting']);
  });

  it('npm fails: the reason is kept, nothing is handed over, and it can be tried again (AC-2)', async () => {
    const w = world({
      install: [
        'npm error code ETARGET\nnpm error notarget No matching version found for mcpier-gateway@2.1.0.\nnpm error A complete log of this run can be found in: C:\\x',
      ],
    });
    w.update.start('2.1.0');
    await w.until(() => w.update.status().install.state === undefined);
    expect(w.update.status().last).toMatchObject({
      from: '2.0.0',
      to: '2.1.0',
      ok: false,
      error: 'notarget No matching version found for mcpier-gateway@2.1.0.',
    });
    expect(w.helped).toEqual([]);
    expect(w.ran).toHaveLength(1);
    w.update.start('2.1.0');
    await w.until(() => w.helped.length === 1);
  });

  it('a version that does not run is taken back before anything restarts', async () => {
    const w = world({ version: 'SyntaxError: broken' });
    w.update.start('2.1.0');
    await w.until(() => w.update.status().install.state === undefined);
    expect(w.ran.map((args) => args.at(-1))).toEqual([
      'mcpier-gateway@2.1.0',
      '--version',
      'mcpier-gateway@2.0.0',
    ]);
    expect(w.helped).toEqual([]);
    expect(w.update.status().last?.error).toContain('the new version does not run (SyntaxError: broken)');
  });

  it('npm ended in the middle: what it had moved aside is moved back, without npm', async () => {
    const { install, modules, dir } = globalInstall();
    const bin = windows ? dir : join(dir, 'bin');
    const command = windows ? 'mcpier.cmd' : 'mcpier';
    renameSync(install.root, join(modules, '.mcpier-gateway-Ab12'));
    renameSync(join(bin, command), join(bin, `.${command}-Ab12`));
    mkdirSync(install.root);
    const target = { prefix: dir, modules, npmCli: 'npm' };
    await putBack(target, install.root, '2.0.0', () => Promise.reject(new Error('npm was asked')));
    expect(installedVersion(install.root)).toBe('2.0.0');
    expect(existsSync(join(bin, command))).toBe(true);
  });

  it('a helper that never restarts MCPier: another update can be tried', async () => {
    const w = world();
    const update = new SelfUpdate({ ...w.options, restartTimeoutMs: 20 });
    update.start('2.1.0');
    await w.until(() => update.status().last !== undefined);
    expect(update.status().install.state).toBeUndefined();
    expect(update.status().last?.error).toContain('MCPier was not restarted');
  });

  it('the helper lives on when MCPier is stopped by force with everything it started', async () => {
    const { dir } = globalInstall();
    const file = join(dir, 'pid');
    const helper = `require('node:fs').writeFileSync(${JSON.stringify(file)}, String(process.pid)); setTimeout(() => {}, 60000)`;
    const core = new URL('../dist/index.js', import.meta.url).href;
    const parent = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { getPlatform } from ${JSON.stringify(core)};
         await getPlatform().processes.startHelper({ command: process.execPath, args: ['-e', ${JSON.stringify(helper)}] });
         setTimeout(() => {}, 60000);`,
      ],
      { stdio: 'ignore' },
    );
    const { processes } = getPlatform();
    await expect.poll(() => existsSync(file) && readFileSync(file, 'utf8'), { timeout: 10_000 }).toBeTruthy();
    const pid = Number(readFileSync(file, 'utf8'));
    cleanups.push(() => process.kill(pid));
    // The process between them has ended by then.
    await new Promise((resolve) => setTimeout(resolve, 500));
    await processes.stopTree(parent.pid!);
    expect(processes.isAlive(parent.pid!)).toBe(false);
    expect(processes.isAlive(pid)).toBe(true);
  });

  it("npm's reason: short, without its paperwork or an address's sign-in", () => {
    expect(npmProblem('npm error code E401\nnpm error 401 from https://me:pass@host/x\nnoise')).toBe(
      '401 from https://host/x',
    );
    expect(npmProblem('')).toBe('npm gave no reason');
    expect(npmProblem(`npm error ${'x'.repeat(900)}`).length).toBe(300);
  });

  it('takes away what npm set aside, and nothing else', () => {
    const { modules } = globalInstall();
    for (const name of ['.mcpier-gateway-Ab12', '.other-Ab12', 'mcpier-gateway-tools'])
      mkdirSync(join(modules, name));
    removeSetAside(modules);
    expect(existsSync(join(modules, '.mcpier-gateway-Ab12'))).toBe(false);
    for (const name of ['.other-Ab12', 'mcpier-gateway-tools', 'mcpier-gateway'])
      expect(existsSync(join(modules, name)), name).toBe(true);
  });
});

describe('the route (AC-5)', () => {
  it('takes the version MCPier found, once, and only from somebody signed in', async () => {
    const { install } = globalInstall('2.0.0');
    let release: (() => void) | undefined;
    const ran: string[][] = [];
    const t = await startTestGateway({
      extra: {
        cliEntry: install.entry,
        updates: {
          fetcher: async () => ({ status: 200, body: JSON.stringify({ versions: { '99.0.0': {} } }) }),
        },
        selfUpdate: {
          install,
          run: async (args) => {
            ran.push(args);
            await new Promise<void>((resolve) => (release = resolve));
            return { code: 1, stdout: '', stderr: 'npm error no network' };
          },
        },
      },
    });
    cleanups.push(() => t.cleanup());
    const call = async (method: string, path: string, body?: unknown, token = t.token) => {
      const response = await fetch(`${t.gateway.url}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: response.status, body: (await response.json()) as UpdateStatus };
    };
    await call('POST', UPDATE_PATHS.check);
    expect((await call('GET', UPDATE_PATHS.status)).body).toMatchObject({
      latest: '99.0.0',
      available: true,
      install: { possible: true },
    });
    expect((await call('POST', UPDATE_PATHS.install, { version: '99.0.0' }, 'wrong')).status).toBe(401);
    expect((await call('POST', UPDATE_PATHS.install, {})).status).toBe(400);
    for (const version of ['98.0.0', '99.0.0 --registry http://evil.example', 'latest'])
      expect((await call('POST', UPDATE_PATHS.install, { version })).status, version).toBe(409);
    expect(ran).toEqual([]);
    const begun = await call('POST', UPDATE_PATHS.install, { version: '99.0.0' });
    expect(begun.status).toBe(202);
    expect(begun.body.install).toMatchObject({ state: 'installing', version: '99.0.0' });
    expect((await call('POST', UPDATE_PATHS.install, { version: '99.0.0' })).status).toBe(409);
    release!();
    await expect
      .poll(async () => (await call('GET', UPDATE_PATHS.status)).body.last)
      .toMatchObject({ ok: false, error: 'no network' });
    expect(readFileSync(join(t.home.dir, 'update-result.json'), 'utf8')).toContain('no network');
  });
});

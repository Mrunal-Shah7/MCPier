// Updating MCPier when the user asks for it (change 049): "Update now" in the dashboard and
// `mcpier update`. npm puts the new version in place while this one runs on, so a failed download stops
// nothing (on Windows npm moves files in use aside). Then the new version must say its own number, and a
// helper of it (`mcpier finish-update`), which outlives this process, restarts MCPier and puts the old
// version back when the new one does not come up. Nothing here runs without a click or a command.
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { accessSync, constants, existsSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { basename, delimiter, dirname, join } from 'node:path';
import {
  PACKAGE_BIN,
  PACKAGE_NAME,
  type InstallInfo,
  type UpdateInstall,
  type UpdateResult,
} from '@mcpier/shared';
import { FORBIDDEN_HOME_ENV } from './data-dir.js';
import type { Logger } from './logger.js';
import { ConflictError } from './manager/errors.js';
import { getPlatform } from './platform/index.js';
import { parseVersion } from './update.js';

/** npm gives up long before this (`--fetch-timeout`) and then puts back what it moved; ended by force it cannot. */
const INSTALL_TIMEOUT_MS = 20 * 60_000;
const VERSION_TIMEOUT_MS = 60_000;
/** The helper stops this process within seconds. If it has not, something kept it from running. */
const RESTART_TIMEOUT_MS = 5 * 60_000;
const ERROR_MAX = 300;
/** Kept of what a command wrote. */
const OUTPUT_MAX = 64 * 1024;

/** Under the test guard only: an npm registry of the test's, for the check and for npm. */
export const NPM_REGISTRY_ENV = 'MCPIER_TEST_NPM_REGISTRY';

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}
/** Runs `node <args>` to its end. Tests pass a stand-in. */
export type RunNode = (args: string[], timeoutMs: number) => Promise<RunResult>;

/** Where npm put this MCPier, and npm itself. */
export interface NpmInstall {
  /** What `npm install --global --prefix` takes. */
  prefix: string;
  /** The folder of the global packages. */
  modules: string;
  npmCli: string;
}

const onWindows = process.platform === 'win32';

/** npm's own script beside this Node: no shell and no .cmd file. */
function findNpmCli(nodePath: string): string | undefined {
  const bin = dirname(nodePath);
  return [
    join(bin, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(bin, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    // Debian's own package of npm.
    '/usr/share/nodejs/npm/bin/npm-cli.js',
  ].find((path) => existsSync(path));
}

/** The npm installation MCPier runs from, or why it cannot update itself there. */
export function npmInstallOf(
  install: Pick<InstallInfo, 'mode' | 'root' | 'nodePath'>,
  windows = onWindows,
): NpmInstall | { reason: string } {
  if (install.mode === 'npx')
    return { reason: 'MCPier runs through npx, so there is no installation to update.' };
  if (install.mode === 'repo') return { reason: 'MCPier runs from its repository.' };
  const modules = dirname(install.root);
  // npm's global folder: <prefix>/node_modules on Windows, <prefix>/lib/node_modules elsewhere, with the
  // command it made for MCPier in the prefix. Other installers have other layouts.
  const prefix = windows ? dirname(modules) : dirname(dirname(modules));
  const command = windows ? join(prefix, `${PACKAGE_BIN}.cmd`) : join(prefix, 'bin', PACKAGE_BIN);
  if (
    basename(modules) !== 'node_modules' ||
    basename(install.root) !== PACKAGE_NAME ||
    !existsSync(command)
  ) {
    return { reason: 'MCPier was not installed with "npm install -g".' };
  }
  const npmCli = findNpmCli(install.nodePath);
  if (!npmCli) return { reason: 'npm was not found beside Node.js.' };
  try {
    accessSync(modules, constants.W_OK);
    if (!windows) accessSync(dirname(command), constants.W_OK);
  } catch {
    return { reason: `MCPier may not write into ${modules}: it belongs to another user.` };
  }
  return { prefix, modules, npmCli };
}

/** Runs Node with these arguments, without a window, and outlives this process if that ends first. */
export function nodeRunner(nodePath: string, cwd: string, env: NodeJS.ProcessEnv): RunNode {
  // The scripts of npm packages call `node` by name, which a service's PATH may not have.
  const pathName = Object.keys(env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';
  const withNode = { ...env, [pathName]: [dirname(nodePath), env[pathName]].filter(Boolean).join(delimiter) };
  return (args, timeoutMs) =>
    new Promise((resolve, reject) => {
      const child = spawn(nodePath, args, {
        cwd,
        env: withNode,
        detached: true,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => {
        stdout = (stdout + chunk.toString('utf8')).slice(-OUTPUT_MAX);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr = (stderr + chunk.toString('utf8')).slice(-OUTPUT_MAX);
      });
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error(`no end after ${Math.round(timeoutMs / 60_000)} minutes`));
      }, timeoutMs);
      child.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once('close', (code) => {
        clearTimeout(timer);
        resolve({ code, stdout, stderr });
      });
    });
}

/** The lines of npm's output that say what went wrong, without an address's sign-in. */
export function npmProblem(output: string): string {
  const lines = output
    .split(/\r?\n/)
    .filter((line) => /^npm (error|ERR!)/.test(line))
    .map((line) => line.replace(/^npm (error|ERR!)\s*/, '').trim())
    .filter((line) => line && !/^(A complete log|code |errno |syscall |path |dest )/.test(line));
  const text = [...new Set(lines)]
    .slice(0, 3)
    .join(' ')
    .replace(/\/\/[^/@\s]+@/g, '//');
  return text.length > ERROR_MAX ? `${text.slice(0, ERROR_MAX - 1)}…` : text || 'npm gave no reason';
}

/** Installs one version of MCPier with npm where it is installed now; throws with npm's reason. */
export async function npmInstall(
  target: NpmInstall,
  version: string,
  run: RunNode,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (!parseVersion(version)) throw new Error(`"${version}" is not a version`);
  const registry = env[FORBIDDEN_HOME_ENV] ? env[NPM_REGISTRY_ENV] : undefined;
  freeSetAside(target.modules);
  const { code, stderr } = await run(
    [
      target.npmCli,
      'install',
      '--global',
      '--prefix',
      target.prefix,
      '--no-fund',
      '--no-audit',
      '--loglevel',
      'error',
      '--fetch-timeout',
      '60000',
      ...(registry ? ['--registry', registry] : []),
      `${PACKAGE_NAME}@${version}`,
    ],
    INSTALL_TIMEOUT_MS,
  );
  if (code !== 0) throw new Error(npmProblem(stderr));
}

/** The script that the package installed at `root` runs as its command. */
export function installedEntry(root: string): string {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    bin?: string | Record<string, string>;
  };
  const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.[PACKAGE_BIN];
  if (!bin) throw new Error('the installed package has no command');
  return join(root, bin);
}

/** npm's own folders for what it moved aside, and ours (`freeSetAside`). */
const SET_ASIDE = `.${PACKAGE_NAME}-`;
const KEPT_ASIDE = `${SET_ASIDE}old-`;

function setAside(modules: string): string[] {
  try {
    return readdirSync(modules).filter((name) => name.startsWith(SET_ASIDE));
  } catch {
    return [];
  }
}

/**
 * npm moves the old version aside to a name that is the same every time, and on Windows a running MCPier
 * keeps files there in use. The next installation could then not move anything there: it gets another name.
 */
function freeSetAside(modules: string): void {
  for (const name of setAside(modules)) {
    if (name.startsWith(KEPT_ASIDE)) continue;
    try {
      renameSync(join(modules, name), join(modules, `${KEPT_ASIDE}${randomBytes(4).toString('hex')}`));
    } catch {
      // npm may still manage; if not, it says why.
    }
  }
}

/** The version of the package in this folder; undefined when there is none, or not a whole one. */
export function installedVersion(root: string): string | undefined {
  try {
    const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version?: string };
    return existsSync(installedEntry(root)) ? version : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Makes `version` the installed one again after an update that failed. When npm was ended in the middle, the
 * old version is still beside its place and is moved back; else npm installs it.
 */
export async function putBack(
  target: NpmInstall,
  root: string,
  version: string,
  run: RunNode,
): Promise<void> {
  if (installedVersion(root) === version) return;
  if (installedVersion(root) === undefined) {
    const old = setAside(target.modules).find(
      (name) => installedVersion(join(target.modules, name)) === version,
    );
    if (old) {
      // What npm had written of the new one.
      if (existsSync(root))
        renameSync(root, join(target.modules, `${KEPT_ASIDE}${randomBytes(4).toString('hex')}`));
      renameSync(join(target.modules, old), root);
      // npm moves the commands aside in the same way.
      const bin = onWindows ? target.prefix : join(target.prefix, 'bin');
      const names = readdirSync(bin);
      for (const command of onWindows
        ? [PACKAGE_BIN, `${PACKAGE_BIN}.cmd`, `${PACKAGE_BIN}.ps1`]
        : [PACKAGE_BIN]) {
        const moved = names.find((name) => name.startsWith(`.${command}-`));
        if (moved && !names.includes(command)) renameSync(join(bin, moved), join(bin, command));
      }
      return;
    }
  }
  await npmInstall(target, version, run);
}

/** What npm could not delete while it was in use: old versions, set aside beside MCPier. */
export function removeSetAside(modules: string): void {
  for (const name of setAside(modules)) {
    try {
      rmSync(join(modules, name), { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch {
      // Still in use (a stdio bridge of the old version): the next update takes it.
    }
  }
}

export function readUpdateResult(file: string): UpdateResult | undefined {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as Partial<UpdateResult>;
    return typeof value.from === 'string' &&
      typeof value.to === 'string' &&
      typeof value.at === 'string' &&
      typeof value.ok === 'boolean'
      ? {
          from: value.from,
          to: value.to,
          at: value.at,
          ok: value.ok,
          ...(typeof value.error === 'string' ? { error: value.error } : {}),
        }
      : undefined;
  } catch {
    return undefined;
  }
}

/** Another MCPier may be reading the file at this moment: `replaceFile` tries again then. */
export function writeUpdateResult(file: string, result: UpdateResult): void {
  getPlatform().files.replaceFile(file, Buffer.from(`${JSON.stringify(result, null, 2)}\n`));
}

export interface SelfUpdateOptions {
  install: InstallInfo;
  /** `update-result.json` in the data directory. */
  resultFile: string;
  logger: Logger;
  /** Starts the helper that restarts MCPier: it must outlive this process. */
  startHelper: (command: string, args: string[]) => Promise<unknown>;
  run: RunNode;
  /** Why it cannot be done here at all (a gateway that the mcpier command did not start). */
  unavailable?: string;
  now?: () => number;
  restartTimeoutMs?: number;
}

export class SelfUpdate extends EventEmitter<{ changed: [] }> {
  private running: { state: 'installing' | 'restarting'; version: string } | undefined;
  private readonly target: NpmInstall | { reason: string };

  constructor(private readonly options: SelfUpdateOptions) {
    super();
    this.target = options.unavailable ? { reason: options.unavailable } : npmInstallOf(options.install);
  }

  /** Whether it can be done, how far it is, and how the last one ended. */
  status(): { install: UpdateInstall; last?: UpdateResult } {
    const last = readUpdateResult(this.options.resultFile);
    return {
      install: {
        possible: !('reason' in this.target),
        ...('reason' in this.target ? { reason: this.target.reason } : {}),
        ...this.running,
      },
      ...(last ? { last } : {}),
    };
  }

  /** Begins; resolves when npm has been started. How it goes is in `status`. */
  start(version: string): void {
    const target = this.target;
    if ('reason' in target) throw new ConflictError(target.reason, 'conflict');
    if (this.running) {
      throw new ConflictError(`MCPier is being updated to ${this.running.version} already.`, 'conflict');
    }
    this.set({ state: 'installing', version });
    void this.update(target, version);
  }

  private set(running: SelfUpdate['running']): void {
    this.running = running;
    this.emit('changed');
  }

  private async update(target: NpmInstall, version: string): Promise<void> {
    const { install, logger, run } = this.options;
    const from = install.version;
    logger.info({ from, to: version }, 'Updating MCPier');
    try {
      await npmInstall(target, version, run);
      const entry = installedEntry(install.root);
      const said = await run([entry, '--version'], VERSION_TIMEOUT_MS);
      if (said.code !== 0 || said.stdout.trim() !== version) {
        const text = (said.stdout.trim() || said.stderr.trim()).slice(0, 200);
        throw new Error(`the new version does not run (${text || `exit code ${said.code}`})`);
      }
      this.set({ state: 'restarting', version });
      logger.info({ from, to: version }, 'The new version is in place; restarting');
      await this.options.startHelper(install.nodePath, [
        entry,
        'finish-update',
        '--from',
        from,
        '--to',
        version,
      ]);
      setTimeout(() => {
        this.failed(from, version, 'MCPier was not restarted. The new version runs from its next start.');
      }, this.options.restartTimeoutMs ?? RESTART_TIMEOUT_MS).unref();
    } catch (error) {
      let reason = (error as Error).message;
      try {
        await putBack(target, install.root, from, run);
      } catch (again) {
        reason += `. Version ${from} could not be put back (${(again as Error).message}): MCPier works until it is stopped. Then run: npm install -g ${PACKAGE_NAME}@${from}`;
      }
      this.failed(from, version, reason);
    }
  }

  private failed(from: string, to: string, reason: string): void {
    const { logger, resultFile, now = Date.now } = this.options;
    logger.warn({ from, to, reason }, 'MCPier was not updated');
    try {
      writeUpdateResult(resultFile, {
        from,
        to,
        ok: false,
        error: reason,
        at: new Date(now()).toISOString(),
      });
    } catch (error) {
      logger.warn({ reason: (error as Error).message }, 'Could not record the update');
    }
    this.set(undefined);
  }
}

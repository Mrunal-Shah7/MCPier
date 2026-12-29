// MCPier as a systemd user service: it starts with the machine once the user's services may run
// without a sign-in ("lingering"), and starts again when it fails. Every tool is called with an
// argument list, never a shell.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { posix } from 'node:path';
import { promisify } from 'node:util';
import { AUTOSTART_SERVICE_NAME, AUTOSTART_TEST_TASK_PREFIX } from '@mcpier/shared';
import { ServiceUnavailableError } from '../errors.js';
import { FORBIDDEN_HOME_ENV } from '../test-guard.js';
import type { AutostartAction, AutostartControl, ServiceControl, ServiceStatus } from '../types.js';
import { quoteShellArg } from './autostart-action.js';
import { homeFolder } from './folders.js';
import { buildUnit, parseUnit } from './unit-file.js';

const { join } = posix;
const execFileAsync = promisify(execFile);

/** Under the test guard, the name of the service the CLI and the gateway use. */
export const TEST_SERVICE_ENV = 'MCPIER_TEST_SERVICE';

/** The service the CLI and the gateway use. */
export const serviceName = (env: NodeJS.ProcessEnv): string =>
  (env[FORBIDDEN_HOME_ENV] && env[TEST_SERVICE_ENV]) || AUTOSTART_SERVICE_NAME;

const isTestName = (name: string) => name.startsWith(AUTOSTART_TEST_TASK_PREFIX);

/** Under tests only `MCPierTest-…` names are allowed, so no test can change or read the real service. */
export function checkServiceName(name: string, env: NodeJS.ProcessEnv = process.env): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/.test(name)) throw new Error(`Not a valid service name: ${name}`);
  if (env[FORBIDDEN_HOME_ENV] && !isTestName(name)) {
    throw new Error(
      `Refusing to use the service "${name}" under tests. Use a name starting with ${AUTOSTART_TEST_TASK_PREFIX}.`,
    );
  }
}

/** What the service touches; tests pass their own. */
export interface SystemdHost {
  env: NodeJS.ProcessEnv;
  uid: number;
  user: string;
  /** The folder of this user's units. */
  unitDir: string;
  exists(path: string): boolean;
  /** Who owns a path (undefined: it does not exist). */
  ownerOf(path: string): number | undefined;
  /** Runs a tool and answers with its output; rejects with what it wrote to standard error. */
  run(tool: 'systemctl' | 'loginctl', args: string[], env: NodeJS.ProcessEnv): Promise<string>;
}

/** Some containers run as a user the system has no name for. */
function userName(): string {
  try {
    return userInfo().username;
  } catch {
    return String(process.getuid!());
  }
}

function realHost(): SystemdHost {
  return {
    env: process.env,
    uid: process.getuid!(),
    user: userName(),
    unitDir: join(homeFolder(process.env) || homedir(), '.config', 'systemd', 'user'),
    exists: existsSync,
    ownerOf: (path) => statSync(path, { throwIfNoEntry: false })?.uid,
    async run(tool, args, env) {
      const full = `/usr/bin/${tool}`;
      try {
        const { stdout } = await execFileAsync(existsSync(full) ? full : tool, args, {
          env,
          timeout: 40_000,
        });
        return stdout;
      } catch (error) {
        const { stderr, message } = error as Error & { stderr?: string };
        throw new Error(stderr?.trim() || message, { cause: error });
      }
    },
  };
}

/** `Name=value` lines, as `show` prints them. */
const properties = (text: string): Record<string, string> =>
  Object.fromEntries(
    text
      .split('\n')
      .filter((line) => line.includes('='))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );

const STATES: Record<string, ServiceStatus['state']> = {
  active: 'active',
  reloading: 'active',
  // It still runs until it has ended.
  deactivating: 'active',
  activating: 'activating',
  failed: 'failed',
};

export class SystemdService implements AutostartControl, ServiceControl {
  private known: SystemdHost | undefined;

  constructor(host?: SystemdHost) {
    this.known = host;
  }

  private get host(): SystemdHost {
    return (this.known ??= realHost());
  }

  get defaultName(): string {
    return serviceName(this.host.env);
  }

  private unitFile(name: string): string {
    return join(this.host.unitDir, `${name}.service`);
  }

  /** The environment by which `systemctl --user` finds this user's systemd; throws when there is none. */
  private session(): NodeJS.ProcessEnv {
    const { env, uid, user, exists, ownerOf } = this.host;
    if (!exists('/run/systemd/system')) {
      throw new ServiceUnavailableError(
        'no-systemd',
        'systemd is not running here. Use mcpier start --foreground.',
      );
    }
    const given = env.XDG_RUNTIME_DIR;
    const runtime = given && ownerOf(given) === uid ? given : `/run/user/${uid}`;
    if (!exists(join(runtime, 'systemd', 'private')) && !exists(join(runtime, 'bus'))) {
      throw new ServiceUnavailableError(
        'no-session',
        `You have no session of your own here (after su or sudo -i, for example). Sign in as ${user} over SSH and try again.`,
      );
    }
    return { ...env, XDG_RUNTIME_DIR: runtime };
  }

  private async systemctl(...args: string[]): Promise<string> {
    return this.host.run('systemctl', ['--user', ...args], this.session());
  }

  /** The same, when the question is whether systemd is there at all. */
  private async ask(...args: string[]): Promise<string> {
    try {
      return await this.systemctl(...args);
    } catch (error) {
      if (error instanceof ServiceUnavailableError) throw error;
      throw new ServiceUnavailableError(
        'no-session',
        `systemd does not answer here (${(error as Error).message}). Sign in as ${this.host.user} over SSH and try again.`,
      );
    }
  }

  private readText(name: string): string | undefined {
    try {
      return readFileSync(this.unitFile(name), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }

  private readUnit(name: string) {
    const text = this.readText(name);
    if (text === undefined) return undefined;
    const unit = parseUnit(text);
    if (!unit) throw new Error(`${this.unitFile(name)} was not written by MCPier`);
    return unit;
  }

  /** What makes it start by itself; `systemctl --user disable` removes it and leaves the unit. */
  private link(name: string): string {
    return join(this.host.unitDir, 'default.target.wants', `${name}.service`);
  }

  async prepare(name: string, action: AutostartAction): Promise<{ existed: boolean; undo(): Promise<void> }> {
    checkServiceName(name);
    buildUnit(action);
    // A real question: a socket can be there without anybody behind it.
    await this.ask('show-environment');
    const text = this.readText(name);
    const linked = this.host.exists(this.link(name));
    return {
      existed: text !== undefined,
      undo: async () => {
        if (text === undefined) {
          await this.disable(name);
          return;
        }
        writeFileSync(this.unitFile(name), text);
        await this.systemctl('daemon-reload');
        await this.systemctl(linked ? 'enable' : 'disable', '--quiet', `${name}.service`);
      },
    };
  }

  async enable(name: string, action: AutostartAction): Promise<void> {
    checkServiceName(name);
    const unit = buildUnit(action);
    this.session();
    mkdirSync(this.host.unitDir, { recursive: true });
    writeFileSync(this.unitFile(name), unit);
    await this.systemctl('daemon-reload');
    await this.systemctl('enable', '--quiet', `${name}.service`);
  }

  async disable(name: string): Promise<boolean> {
    checkServiceName(name);
    if (!this.host.exists(this.unitFile(name))) return false;
    const unit = `${name}.service`;
    // The files go whatever systemd says: a unit that stayed would get in the way of every start.
    const attempt = (...args: string[]) => this.systemctl(...args).catch(() => {});
    await attempt('stop', unit);
    await attempt('disable', '--quiet', unit);
    rmSync(this.link(name), { force: true });
    rmSync(this.unitFile(name), { force: true });
    await attempt('daemon-reload');
    // Fails when systemd has already forgotten the unit.
    await attempt('reset-failed', unit);
    return true;
  }

  async query(name: string): Promise<AutostartAction | undefined> {
    checkServiceName(name);
    const unit = this.readUnit(name);
    // Turned off by hand (`systemctl --user disable`): it does not start by itself.
    if (!unit || !this.host.exists(this.link(name))) return undefined;
    return { ...unit, arguments: unit.args.map(quoteShellArg).join(' ') };
  }

  async status(name: string): Promise<ServiceStatus | undefined> {
    // Under the guard the real service does not exist, so a test's `start` never uses it.
    if (this.host.env[FORBIDDEN_HOME_ENV] && !isTestName(name)) return undefined;
    checkServiceName(name);
    const unit = this.readUnit(name);
    if (!unit) return undefined;
    const shown = properties(
      await this.ask('show', `${name}.service`, '-p', 'ActiveState,Result,ExecMainStatus'),
    );
    const state = STATES[shown.ActiveState ?? ''] ?? 'inactive';
    const how = { 'exit-code': 'exit code', signal: 'signal' }[shown.Result ?? ''];
    const port = Number(unit.env.MCPIER_PORT);
    return {
      home: unit.workingDirectory,
      ...(port ? { port } : {}),
      state,
      lingering: await this.lingering(),
      ...(state === 'failed'
        ? { lastFailure: how ? `${how} ${shown.ExecMainStatus}` : (shown.Result ?? 'unknown') }
        : {}),
    };
  }

  async start(name: string): Promise<void> {
    checkServiceName(name);
    const unit = `${name}.service`;
    // After five failures in a minute systemd refuses a start by hand too, until this.
    await this.systemctl('reset-failed', unit).catch(() => {});
    await this.systemctl('start', unit);
  }

  async stop(name: string): Promise<void> {
    checkServiceName(name);
    await this.systemctl('stop', `${name}.service`);
  }

  /** Fails for a user who is neither signed in nor lingering: that is off. */
  private async lingering(): Promise<boolean> {
    const { host } = this;
    const shown = await host
      .run('loginctl', ['show-user', String(host.uid), '-p', 'Linger'], host.env)
      .catch(() => '');
    return properties(shown).Linger === 'yes';
  }

  async linger(): Promise<{ on: true } | { on: false; command: string }> {
    if (await this.lingering()) return { on: true };
    const { host } = this;
    // It lasts beyond any test, so tests never turn it on. Named: without a user it means the one of
    // the calling session, which a program started by a service or another tool does not have.
    if (!host.env[FORBIDDEN_HOME_ENV]) {
      await host
        .run('loginctl', ['--no-ask-password', 'enable-linger', String(host.uid)], host.env)
        .catch(() => {});
      if (await this.lingering()) return { on: true };
    }
    return { on: false, command: `sudo loginctl enable-linger ${host.user}` };
  }
}

// MCPier as a service: `autostart enable`, `start` and `stop` with a stand-in for systemd that starts a
// real gateway, in this process, on both systems. Linux only: the same through a real test service.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FakeAutostart,
  getPlatform,
  ServiceUnavailableError,
  type AutostartAction,
  type ServiceControl,
  type ServiceStatus,
} from '@mcpier/core';
import { AUTOSTART_TEST_TASK_PREFIX } from '@mcpier/shared';
import {
  autostartDisable,
  autostartEnable,
  autostartStatus,
  type AutostartDeps,
} from '../src/commands/autostart.js';
import { ensureGatewayRunning } from '../src/commands/start.js';
import { stopGateway } from '../src/commands/stop.js';
import { CliError } from '../src/errors.js';
import { CLI_ENTRY, runCli } from '../../../test/helpers/cli.js';
import { getFreePort } from '../../../test/helpers/ports.js';
import { createTempHome, type TempHome } from '../../../test/helpers/temp-home.js';

const NAME = `${AUTOSTART_TEST_TASK_PREFIX}service`;
const platform = getPlatform();
const real = { autostart: platform.autostart, service: platform.service };

/** Runs what the unit says as a process of its own, as systemd does. */
class FakeService extends FakeAutostart implements ServiceControl {
  override readonly defaultName = NAME;
  readonly events: string[] = [];
  pid: number | undefined;
  lingering = false;
  /** What the service runs instead: a MCPier that never comes up. */
  broken = false;
  unavailable: Error | undefined;
  undoFails = false;

  private get unit() {
    return this.tasks.get(NAME);
  }
  async prepare() {
    if (this.unavailable) throw this.unavailable;
    const former = this.unit;
    return {
      existed: former !== undefined,
      undo: async () => {
        this.events.push('undo');
        if (this.undoFails) throw new Error('disk full');
        if (former) this.tasks.set(NAME, former);
        else this.tasks.delete(NAME);
      },
    };
  }
  override async enable(name: string, action: AutostartAction): Promise<void> {
    this.events.push('enable');
    await super.enable(name, action);
  }
  override async disable(name: string): Promise<boolean> {
    if (this.unit) await this.stop();
    this.events.push('disable');
    return super.disable(name);
  }
  async status(): Promise<ServiceStatus | undefined> {
    if (!this.unit) return undefined;
    if (this.unavailable) throw this.unavailable;
    const { env = {}, workingDirectory } = this.unit;
    const up = this.pid !== undefined && platform.processes.isAlive(this.pid);
    return {
      home: workingDirectory!,
      ...(env.MCPIER_PORT ? { port: Number(env.MCPIER_PORT) } : {}),
      state: up ? 'active' : this.broken && this.pid ? 'failed' : 'inactive',
      lingering: this.lingering,
      ...(this.broken && this.pid && !up ? { lastFailure: 'exit code 1' } : {}),
    };
  }
  async start(): Promise<void> {
    this.events.push('start');
    const { command, args, env, workingDirectory } = this.unit!;
    const run = this.broken ? ['-e', 'process.exit(1)'] : args!;
    const started = await platform.processes.startDetached({
      command,
      args: run,
      env: { ...process.env, ...env },
      cwd: workingDirectory!,
    });
    this.pid = started.pid;
  }
  async stop(): Promise<void> {
    this.events.push('stop');
    if (this.pid !== undefined) await platform.processes.stopTree(this.pid);
    this.pid = undefined;
  }
  async linger() {
    return this.lingering
      ? ({ on: true } as const)
      : ({ on: false, command: 'sudo loginctl enable-linger ann' } as const);
  }
}

let service: FakeService;
let home: TempHome;
let port: number;
let lines: string[];
const homes: TempHome[] = [];

/** The unit Linux writes, on either system. */
const unit = (...given: [dir?: string, port?: number]): AutostartAction => {
  const [dir = home.dir] = given;
  const unitPort = given.length > 1 ? given[1] : port;
  return {
    command: process.execPath,
    args: [CLI_ENTRY, 'run-gateway'],
    arguments: 'mcpier.js run-gateway',
    env: { MCPIER_HOME: dir, ...(unitPort ? { MCPIER_PORT: String(unitPort) } : {}) },
    workingDirectory: dir,
  };
};
const newHome = () => {
  const made = createTempHome();
  homes.push(made);
  return made;
};
const deps = (): AutostartDeps => ({
  control: service,
  service,
  taskName: NAME,
  nodePath: process.execPath,
  env: { MCPIER_HOME: home.dir, MCPIER_PORT: String(port) },
  out: (line) => lines.push(line),
  system: 'linux',
});
const enable = () => autostartEnable({ cliEntry: CLI_ENTRY }, deps());
const answers = async (at = port) =>
  fetch(`http://127.0.0.1:${at}/healthz`).then(
    (response) => response.ok,
    () => false,
  );

beforeEach(async () => {
  service = new FakeService();
  home = newHome();
  port = await getFreePort();
  lines = [];
  vi.stubEnv('MCPIER_HOME', home.dir);
  vi.stubEnv('MCPIER_PORT', String(port));
  // The action follows this system; the service needs the one of Linux.
  vi.spyOn(platform, 'autostartAction').mockImplementation(() => unit());
  Object.assign(platform, { autostart: service, service });
});
afterEach(async () => {
  await service.stop();
  for (const made of homes.splice(0)) await made.cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  Object.assign(platform, real);
  if (!real.service) delete platform.service;
});

describe('autostart enable with a service', () => {
  it('stops the gateway that runs, and starts MCPier as the service', async () => {
    const before = await ensureGatewayRunning(CLI_ENTRY);
    expect(before.started).toBe(true);
    expect(service.events).toEqual([]);
    expect(await enable()).toBe(0);
    expect(service.events).toEqual(['enable', 'start']);
    expect(await answers()).toBe(true);
    const text = lines.join('\n');
    expect(text).toContain(
      `Autostart is on: the service "${NAME}" runs MCPier and starts it with this machine.`,
    );
    expect(text).toContain(`MCPier started (pid ${service.pid}).`);
    expect(text).toContain('It keeps your MCPIER_HOME.');
    expect(text).toContain('  sudo loginctl enable-linger ann\nMCPier stops when you sign out until then.');

    // Again: the one that runs is stopped first.
    lines.length = 0;
    service.lingering = true;
    const first = service.pid;
    expect(await enable()).toBe(0);
    expect(service.pid).not.toBe(first);
    expect(lines.join('\n')).toContain('It replaces the service that was there.');
    expect(lines.join('\n')).not.toContain('sudo');

    lines.length = 0;
    await autostartStatus({}, deps());
    expect(lines).toEqual(
      expect.arrayContaining([
        `Autostart is on (service "${NAME}").`,
        '  State: running',
        '  Starts with this machine, before anybody signs in.',
      ]),
    );
    lines.length = 0;
    await autostartDisable(deps());
    expect(lines).toEqual([
      `Autostart is off: removed the service "${NAME}".`,
      'MCPier was stopped with it. Start it with: mcpier start',
      'To stop keeping your services after sign-out: loginctl disable-linger',
    ]);
    expect(await answers()).toBe(false);
  });

  it.each(['another port', 'the same port'])(
    'takes over from a service of another data directory on %s',
    async (which) => {
      const other = newHome();
      const otherPort = which === 'the same port' ? port : await getFreePort();
      vi.stubEnv('MCPIER_HOME', other.dir);
      vi.stubEnv('MCPIER_PORT', String(otherPort));
      await service.enable(NAME, unit(other.dir, otherPort));
      expect((await ensureGatewayRunning(CLI_ENTRY)).started).toBe(true);
      vi.stubEnv('MCPIER_HOME', home.dir);
      vi.stubEnv('MCPIER_PORT', String(port));
      expect(await enable()).toBe(0);
      if (otherPort !== port) expect(await answers(otherPort)).toBe(false);
      expect((await ensureGatewayRunning(CLI_ENTRY)).started).toBe(false);
      expect(service.events).toEqual(['enable', 'start', 'stop', 'enable', 'start']);
    },
  );

  it('puts everything back when the service does not come up', async () => {
    const before = await ensureGatewayRunning(CLI_ENTRY);
    expect(before.started).toBe(true);
    service.broken = true;
    const error = await enable().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CliError);
    expect((error as Error).message).toBe('Autostart was not turned on: the service did not start MCPier.');
    expect(service.tasks.size).toBe(0);
    // The gateway that ran before runs again, on its own.
    expect(await answers()).toBe(true);
    expect((await stopGateway()).stopped).toBe(true);

    // With a service before: that one is back.
    service.broken = false;
    await enable();
    const former = service.tasks.get(NAME);
    vi.spyOn(platform, 'autostartAction').mockImplementation(() => ({ ...unit(), args: ['nothing.js'] }));
    await expect(enable()).rejects.toThrow('Autostart was not turned on');
    expect(service.tasks.get(NAME)).toEqual(former);
    await vi.waitFor(async () => expect(await answers()).toBe(true), { timeout: 10_000, interval: 100 });
  }, 60_000);

  it('starts the gateway that ran before again, whatever else fails', async () => {
    await ensureGatewayRunning(CLI_ENTRY);
    vi.spyOn(service, 'enable').mockRejectedValue(new Error('Failed to connect to bus'));
    service.undoFails = true;
    await expect(enable()).rejects.toThrow('Autostart was not turned on: Failed to connect to bus');
    expect(await answers()).toBe(true);
    await stopGateway();
  });

  it('a failed change of the port: the gateway that ran is back on its own port', async () => {
    await ensureGatewayRunning(CLI_ENTRY);
    const former = port;
    port = await getFreePort();
    vi.stubEnv('MCPIER_PORT', String(port));
    service.broken = true;
    await expect(enable()).rejects.toThrow('Autostart was not turned on');
    expect([await answers(former), await answers()]).toEqual([true, false]);
    vi.stubEnv('MCPIER_PORT', String(former));
    await stopGateway();
  });

  it('disable says when systemd does not answer', async () => {
    await service.enable(NAME, unit());
    service.unavailable = new ServiceUnavailableError('no-session', 'systemd does not answer here');
    await autostartDisable(deps());
    expect(lines).toEqual([
      `Autostart is off: removed the service "${NAME}".`,
      'systemd does not answer here, so MCPier may still run. Stop it with: mcpier stop',
    ]);
  });

  it('changes nothing without systemd', async () => {
    await ensureGatewayRunning(CLI_ENTRY);
    service.unavailable = new ServiceUnavailableError('no-systemd', 'systemd is not running here.');
    await expect(enable()).rejects.toThrow('systemd is not running here.');
    expect(service.events).toEqual([]);
    expect(await answers()).toBe(true);
    await stopGateway();
  });
});

describe('start and stop with a service', () => {
  it('start uses the service of this data directory, also for the stdio bridge', async () => {
    await service.enable(NAME, unit());
    const started = await ensureGatewayRunning(CLI_ENTRY);
    expect(started).toMatchObject({ started: true, port });
    expect(started.lines[0]).toBe(`MCPier started (pid ${service.pid}).`);
    expect((await ensureGatewayRunning(CLI_ENTRY)).started).toBe(false);
    expect(await stopGateway()).toEqual({ stopped: true, message: 'MCPier stopped.' });
    // It ended by itself: systemd was not asked to stop it.
    expect(service.events).toEqual(['enable', 'start']);
  });

  it('refuses another port than the service has', async () => {
    await service.enable(NAME, unit());
    const other = await getFreePort();
    vi.stubEnv('MCPIER_PORT', String(other));
    const error = (await ensureGatewayRunning(CLI_ENTRY).catch((caught: unknown) => caught)) as CliError;
    expect(error.message).toBe(`The service "${NAME}" uses port ${port}, not ${other}.`);
    expect(error.options.hint).toBe(`To change it: MCPIER_PORT=${other} mcpier autostart enable`);
    vi.stubEnv('MCPIER_PORT', '');
    expect((await ensureGatewayRunning(CLI_ENTRY)).port).toBe(port);
    // While it runs the answer is that it runs, and how to change the port.
    vi.stubEnv('MCPIER_PORT', String(other));
    const running = await ensureGatewayRunning(CLI_ENTRY);
    expect(running).toMatchObject({ started: false, port });
    expect(running.lines[1]).toBe(
      `The service "${NAME}" uses port ${port}, not ${other}. To change it: MCPIER_PORT=${other} mcpier autostart enable`,
    );
  });

  it('refuses another port than the config has, when the service has none of its own', async () => {
    const configured = await getFreePort();
    await ensureGatewayRunning(CLI_ENTRY);
    await stopGateway();
    const file = home.paths.config;
    const config = JSON.parse(readFileSync(file, 'utf8')) as { settings: object };
    writeFileSync(file, JSON.stringify({ ...config, settings: { ...config.settings, port: configured } }));
    await service.enable(NAME, unit(home.dir, undefined));
    await expect(ensureGatewayRunning(CLI_ENTRY)).rejects.toThrow(
      `The service "${NAME}" uses port ${configured}, not ${port}.`,
    );
    expect(service.events).toEqual(['enable']);
    // As systemd does: the service does not see this terminal's variables.
    vi.stubEnv('MCPIER_PORT', undefined);
    expect(await ensureGatewayRunning(CLI_ENTRY)).toMatchObject({ started: true, port: configured });
  });

  it('a service that fails is stopped, and stays installed', async () => {
    await service.enable(NAME, unit());
    service.broken = true;
    await expect(ensureGatewayRunning(CLI_ENTRY)).rejects.toThrow('The gateway did not start.');
    expect(service.events).toEqual(['enable', 'start', 'stop']);
    expect(service.tasks.has(NAME)).toBe(true);
  });

  it('a service of another data directory is left alone', async () => {
    const other = newHome();
    await service.enable(NAME, unit(other.dir, await getFreePort()));
    expect((await ensureGatewayRunning(CLI_ENTRY)).started).toBe(true);
    expect((await stopGateway()).stopped).toBe(true);
    expect(service.events).toEqual(['enable']);
  });

  it('without systemd, MCPier runs as if there were no service', async () => {
    await service.enable(NAME, unit());
    service.unavailable = new ServiceUnavailableError('no-session', 'no session');
    expect((await ensureGatewayRunning(CLI_ENTRY)).started).toBe(true);
    expect((await stopGateway()).stopped).toBe(true);
    expect(service.events).toEqual(['enable']);
  });

  it('stop ends a service between two attempts to start', async () => {
    await service.enable(NAME, unit());
    vi.spyOn(service, 'status').mockResolvedValue({ home: home.dir, state: 'activating', lingering: true });
    expect(await stopGateway()).toEqual({ stopped: true, message: 'MCPier stopped.' });
    expect(service.events).toEqual(['enable', 'stop']);
  });
});

const systemd =
  process.platform === 'linux' &&
  existsSync('/run/systemd/system') &&
  existsSync(`/run/user/${process.getuid!()}/bus`);

describe.runIf(systemd)('the commands with a real service under a test-only name (Linux)', () => {
  it('enable, status, stop, start, a kill, and disable', async () => {
    const name = `${AUTOSTART_TEST_TASK_PREFIX}cli-${process.pid}`;
    const env = { ...home.env(port), MCPIER_TEST_SERVICE: name };
    const cli = async (...args: string[]) => {
      const result = await runCli(args, env);
      expect(result.code, `${args.join(' ')}: ${result.stderr}`).toBe(0);
      return result.stdout;
    };
    const pid = async () => (JSON.parse(await cli('status', '--json')) as { pid: number }).pid;
    try {
      const own = /pid (\d+)/.exec(await cli('start'))![1];
      expect(await cli('autostart', 'enable')).toContain(`the service "${name}" runs MCPier`);
      const first = await pid();
      expect(first).not.toBe(Number(own));
      expect(await cli('autostart', 'status')).toContain('State: running');
      // Asked to stop, it stays stopped.
      await cli('stop');
      await new Promise((resolve) => setTimeout(resolve, 3000));
      expect(await answers()).toBe(false);
      await cli('start');
      const second = await pid();
      process.kill(second, 'SIGKILL');
      await vi.waitFor(async () => expect(await answers()).toBe(true), { timeout: 15_000, interval: 200 });
      expect(await pid()).not.toBe(second);
      expect(await cli('autostart', 'disable')).toContain('MCPier was stopped with it.');
      expect(await answers()).toBe(false);
    } finally {
      await runCli(['autostart', 'disable'], env);
    }
  }, 90_000);
});

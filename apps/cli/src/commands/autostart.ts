import {
  autostartAction,
  ensureDataDir,
  getPlatform,
  installInfo,
  readAutostartStatus,
  type AutostartAction,
  type AutostartControl,
  ServiceUnavailableError,
  type ServiceControl,
  type ServiceStatus,
} from '@mcpier/core';
import {
  PACKAGE_NAME,
  SYSTEM_WORDS,
  type AutostartStatus,
  type InstallInfo,
  type System,
} from '@mcpier/shared';
import { cliContext, resolvePort, runningPort } from '../context.js';
import { CliError } from '../errors.js';
import { isUp, startedLines, startService } from '../service.js';
import { checkConfig, gatewayFailure, START_TIMEOUT_MS, startInBackground } from './start.js';
import { stopGateway } from './stop.js';

/** What the commands work with; tests pass a fake task layer and a test-only task name. */
export interface AutostartDeps {
  control: AutostartControl;
  /** The control that also runs MCPier as a service (Linux). */
  service?: ServiceControl;
  taskName: string;
  nodePath: string;
  env: NodeJS.ProcessEnv;
  out: (line: string) => void;
  /** How MCPier runs, from the entry script (tests pass one). */
  install?: (cliEntry: string) => Pick<InstallInfo, 'mode' | 'entry'>;
  /** The system whose words are used (tests pass one). */
  system?: System;
}

function defaults(): AutostartDeps {
  const { autostart, service } = getPlatform();
  return {
    control: autostart,
    ...(service ? { service } : {}),
    taskName: autostart.defaultName,
    nodePath: process.execPath,
    env: process.env,
    out: (line) => console.log(line),
  };
}

const wordsOf = (deps: AutostartDeps) => SYSTEM_WORDS[deps.system ?? getPlatform().system];

export async function autostartEnable(
  options: { cliEntry: string },
  deps: AutostartDeps = defaults(),
): Promise<number> {
  const install = (deps.install ?? installInfo)(options.cliEntry);
  if (install.mode === 'npx') {
    // The npx cache is temporary: a task pointing into it would break when the cache is cleared.
    throw new CliError(
      'Autostart needs MCPier installed: it is running through npx, whose cache is temporary.',
      {
        hint: `Install it globally first (npm install -g ${PACKAGE_NAME}), then run: mcpier autostart enable`,
      },
    );
  }
  const action = autostartAction({ nodePath: deps.nodePath, cliEntry: install.entry, env: deps.env });
  if (deps.service) return enableService(deps, deps.service, action, install.entry);
  const existed = (await deps.control.query(deps.taskName)) !== undefined;
  await deps.control.enable(deps.taskName, action);
  deps.out(
    `Autostart is on: the logon task "${deps.taskName}" starts MCPier, hidden, when you sign in to Windows.`,
  );
  if (existed) deps.out('  It replaces the task that was there.');
  deps.out(`  Runs: ${action.command} ${action.arguments}`);
  const home = deps.env.MCPIER_HOME?.trim();
  const port = deps.env.MCPIER_PORT?.trim();
  if (home) deps.out('  It keeps your MCPIER_HOME (passed as --home).');
  if (port) deps.out('  It keeps your MCPIER_PORT (passed as --port).');
  deps.out('If you move this folder or Node.js, run "mcpier autostart enable" again.');
  return 0;
}

/**
 * Linux: MCPier runs as the service from now on. Whatever ran before is stopped first, so two never
 * serve one data directory; when the service does not come up, everything is put back as it was.
 */
async function enableService(
  deps: AutostartDeps,
  service: ServiceControl,
  action: AutostartAction,
  cliEntry: string,
): Promise<number> {
  const { control, taskName: name, out } = deps;
  // Throws before anything is changed.
  const { existed, undo } = await service.prepare(name, action);
  const { platform, paths } = cliContext();
  // systemd starts MCPier in the data directory, so that must exist.
  await ensureDataDir(paths.dir, platform);
  await checkConfig(paths);
  const port = await resolvePort(paths);

  const before = await service.status(name);
  const serviceRan = before !== undefined && isUp(before);
  // Not the port asked for now: the gateway that runs may have another.
  const formerPort = await runningPort(paths);
  let failure = gatewayFailure(paths);
  let gatewayRan = false;
  let pid: number | undefined;
  let problem: Error | undefined;
  try {
    // The service first, whatever its data directory: it may hold the port this one needs.
    if (serviceRan) await service.stop(name);
    gatewayRan = (await stopGateway()).stopped;
    // From here the log is about the service.
    failure = gatewayFailure(paths);
    await control.enable(name, action);
    pid = await startService({ name, control: service }, paths, port, START_TIMEOUT_MS);
  } catch (error) {
    problem = error as Error;
  }
  if (pid === undefined) {
    const { options } = failure();
    // Each step on its own: what ran before runs again whatever else fails.
    await undo().catch(() => {});
    if (serviceRan) await service.start(name).catch(() => {});
    if (gatewayRan) {
      const env = { ...process.env, MCPIER_PORT: String(formerPort) };
      await startInBackground(cliEntry, paths, formerPort, START_TIMEOUT_MS, env).catch(() => {});
    }
    throw new CliError(
      `Autostart was not turned on: ${problem ? problem.message : 'the service did not start MCPier.'}`,
      problem instanceof CliError ? problem.options : options,
    );
  }

  out(`Autostart is on: the service "${name}" runs MCPier and starts it with this machine.`);
  if (existed) out('  It replaces the service that was there.');
  out(`  Runs: ${action.command} ${action.arguments}`);
  if (deps.env.MCPIER_HOME?.trim()) out('  It keeps your MCPIER_HOME.');
  if (deps.env.MCPIER_PORT?.trim()) out('  It keeps your MCPIER_PORT.');
  for (const line of startedLines(pid, port)) out(line);
  const files = platform.secretsFor(paths.dir).files;
  if (files) {
    out(
      platform.isInside(files.key, paths.dir)
        ? `Back up the data directory (${paths.dir}): it holds your secrets and their key.`
        : `Back up the data directory (${paths.dir}) and the key of its secrets (${files.key}): one alone opens nothing.`,
    );
  }
  out('If you move this folder or Node.js, run "mcpier autostart enable" again.');
  const linger = await service.linger();
  if (!linger.on) {
    out('To keep MCPier running when nobody is signed in, run this once:');
    out(`  ${linger.command}`);
    out('MCPier stops when you sign out until then.');
  }
  return 0;
}

export async function autostartDisable(deps: AutostartDeps = defaults()): Promise<number> {
  const words = wordsOf(deps);
  let before: ServiceStatus | undefined;
  let silent = false;
  try {
    before = await deps.service?.status(deps.taskName);
  } catch (error) {
    if (!(error instanceof ServiceUnavailableError)) throw error;
    silent = true;
  }
  const removed = await deps.control.disable(deps.taskName);
  deps.out(
    removed
      ? `Autostart is off: removed the ${words.autostart} "${deps.taskName}".`
      : `Autostart was already off: there is no ${words.autostart} "${deps.taskName}".`,
  );
  if (removed && before && isUp(before)) deps.out('MCPier was stopped with it. Start it with: mcpier start');
  if (removed && silent)
    deps.out('systemd does not answer here, so MCPier may still run. Stop it with: mcpier stop');
  if (before?.lingering) {
    deps.out('To stop keeping your services after sign-out: loginctl disable-linger');
  }
  return 0;
}

export async function autostartStatus(
  options: { json?: boolean },
  deps: AutostartDeps = defaults(),
): Promise<number> {
  const status: AutostartStatus = await readAutostartStatus(deps.control, deps.taskName, deps.service);
  const words = wordsOf(deps);
  if (status.unknown) throw new CliError(status.detail ?? `Could not read the ${words.autostart}.`);
  if (options.json) {
    deps.out(JSON.stringify(status, null, 2));
    return 0;
  }
  if (!status.enabled) {
    deps.out('Autostart is off. Turn it on with: mcpier autostart enable');
    return 0;
  }
  deps.out(`Autostart is on (${words.autostart} "${deps.taskName}").`);
  if (status.service) {
    const { state, lastFailure, lingering } = status.service;
    const names = { active: 'running', activating: 'starting', inactive: 'stopped', failed: 'failed' };
    deps.out(`  State: ${names[state]}${lastFailure ? ` (${lastFailure})` : ''}`);
    deps.out(
      lingering
        ? '  Starts with this machine, before anybody signs in.'
        : '  Runs only while you are signed in. To change that: sudo loginctl enable-linger $USER',
    );
  }
  deps.out(`  Runs: ${status.command} ${status.arguments}`);
  for (const path of status.paths ?? []) {
    deps.out(
      `  ${path.role === 'node' ? words.node : 'MCPier'}: ${path.path} (${path.exists ? 'exists' : 'MISSING'})`,
    );
  }
  if ((status.paths ?? []).some((path) => !path.exists)) {
    const what = deps.service ? 'service' : 'task';
    deps.out(`The ${what} points at a path that no longer exists. Run "mcpier autostart enable" to fix it.`);
  }
  return 0;
}

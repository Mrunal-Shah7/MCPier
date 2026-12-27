import { resolve } from 'node:path';
import {
  AdminAuthError,
  AdminClient,
  ConfigError,
  ensureDataDir,
  gatewayUrl,
  loadConfig,
  probeHealth,
  readAdminToken,
  fileSize,
  readLastLines,
  readPidFile,
  rootWarning,
  runGatewayProcess,
  type DataPaths,
} from '@mcpier/core';
import { CliError } from '../errors.js';
import { cliContext, resolvePort, sleep } from '../context.js';
import { HANDOFF_LINK, handoffUrl, openIfPossible, stdoutIsTerminal } from '../dashboard-link.js';
import { ownService, servingPid, startedLines, startService } from '../service.js';
import { noBrowserLines } from '../tunnel.js';

export const START_TIMEOUT_MS = 10_000;

/** Fails with the config problems if the config file is invalid. */
export async function checkConfig(paths: DataPaths): Promise<void> {
  try {
    await loadConfig(paths.config);
  } catch (error) {
    if (error instanceof ConfigError) throw new CliError(error.message);
    throw error;
  }
}

/** If this data directory's gateway is already up, describes it; throws if the port is taken. */
async function findRunningGateway(
  paths: DataPaths,
  port: number,
  /** The service of this data directory: its port is changed in another way. */
  service?: string,
): Promise<{ port: number; message: string } | undefined> {
  // A gateway from this data directory may run on another port (MCPIER_PORT changed).
  const recorded = readPidFile(paths.pidFile);
  const ports = recorded && recorded.port !== port ? [port, recorded.port] : [port];
  for (const candidate of ports) {
    const probe = await probeHealth(candidate);
    if (probe.kind === 'none') continue;
    if (probe.kind === 'other') {
      if (candidate !== port) continue;
      throw new CliError(`Port ${port} is already in use by another program.`, {
        hint: service
          ? `Close that program, or give the service another port: MCPIER_PORT=<n> mcpier autostart enable`
          : `Change "settings.port" in ${paths.config}, or set the MCPIER_PORT environment variable.`,
      });
    }
    try {
      const status = await new AdminClient(candidate, readAdminToken(paths.adminToken)).status();
      return {
        port: candidate,
        message:
          `MCPier is already running (pid ${status.pid}) at ${gatewayUrl(candidate)}/` +
          (candidate !== port ? `\nTo move it to port ${port}: mcpier stop, then mcpier start.` : ''),
      };
    } catch (error) {
      if (error instanceof AdminAuthError && candidate === port) {
        throw new CliError(
          `Another MCPier gateway, using a different data directory, is already running on port ${port}.`,
          { hint: 'Stop it first, or set MCPIER_PORT to use a different port.' },
        );
      }
    }
  }
  return undefined;
}

/** From now on: why the gateway did not start, with what it has written to its log since. */
export function gatewayFailure(paths: DataPaths): () => CliError {
  const logOffset = fileSize(paths.gatewayLog);
  return () => {
    const lines = readLastLines(paths.gatewayLog, 20, logOffset);
    return new CliError('The gateway did not start.', {
      problems: lines.length > 0 ? [`Last lines of ${paths.gatewayLog}:`, ...lines] : [],
      hint:
        lines.length > 0
          ? undefined
          : `Nothing was written to ${paths.gatewayLog}. Try "mcpier start --foreground" to see the error.`,
    });
  };
}

export interface RunningGatewayInfo {
  port: number;
  /** False when it was already running. */
  started: boolean;
  /** What to tell the user, one line each. */
  lines: string[];
}

/**
 * Makes sure this data directory's gateway is running, starting it in the background if it
 * is not. Prints nothing: callers decide where the lines go (`start` uses stdout, the stdio
 * bridge stderr, since its stdout carries protocol messages only). If the gateway does not
 * come up, throws a CliError whose problems are the last lines of the gateway log.
 */
export async function ensureGatewayRunning(
  cliEntry: string,
  timeoutMs = START_TIMEOUT_MS,
): Promise<RunningGatewayInfo> {
  const { platform, paths } = cliContext();
  // First-run setup happens here too, so setup problems are reported to the caller.
  await ensureDataDir(paths.dir, platform);
  await checkConfig(paths);
  const service = await ownService(platform, paths.dir);
  const wanted = await resolvePort(paths);
  // The service does not see this terminal's MCPIER_PORT: without a port of its own it uses the config's.
  const port = service ? (service.status.port ?? (await resolvePort(paths, {}))) : wanted;

  // The port is part of the service: one asked for here is not used.
  const otherPort =
    service && process.env.MCPIER_PORT && wanted !== port
      ? {
          problem: `The service "${service.name}" uses port ${port}, not ${wanted}.`,
          hint: `To change it: MCPIER_PORT=${wanted} mcpier autostart enable`,
        }
      : undefined;

  const running = await findRunningGateway(paths, port, service?.name);
  if (running) {
    const lines = [running.message, ...(otherPort ? [`${otherPort.problem} ${otherPort.hint}`] : [])];
    return { port: running.port, started: false, lines };
  }

  if (service) {
    if (otherPort) throw new CliError(otherPort.problem, { hint: otherPort.hint });
    const failure = gatewayFailure(paths);
    const pid = await startService(service, paths, port, timeoutMs);
    if (pid === undefined) throw failure();
    return { port, started: true, lines: startedLines(pid, port) };
  }
  return startInBackground(cliEntry, paths, port, timeoutMs);
}

/** Starts the gateway as a process of its own and waits until it answers. */
export async function startInBackground(
  cliEntry: string,
  paths: DataPaths,
  port: number,
  timeoutMs: number,
  env: NodeJS.ProcessEnv = process.env,
): Promise<RunningGatewayInfo> {
  const { platform } = cliContext();
  const failure = gatewayFailure(paths);

  const child = await platform.processes.startDetached({
    command: process.execPath,
    args: [cliEntry, 'run-gateway'],
    // Not the caller's folder: a running process keeps its working folder from being deleted.
    cwd: paths.dir,
    // The resolved folder, so a relative MCPIER_HOME is not resolved again from that new working
    // folder (BUGS B-2: it made the gateway use <home>\<home>).
    env: env.MCPIER_HOME?.trim() ? { ...env, MCPIER_HOME: paths.dir } : env,
  });

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await probeHealth(port, 500)).kind === 'mcpier') {
      // Name the gateway that is actually serving: when two starts race (two bridges, say),
      // the process this call spawned may be the one that refused to start.
      const serving = await servingPid(paths, port);
      const url = gatewayUrl(port);
      if (serving !== undefined && serving !== child.pid) {
        return {
          port,
          started: false,
          lines: [
            `MCPier is running (pid ${serving}) at ${url}/. It was started at the same time by another command.`,
          ],
        };
      }
      return {
        port,
        started: true,
        lines: startedLines(serving ?? child.pid, port),
      };
    }
    if (!platform.processes.isAlive(child.pid)) {
      // Ours exited. If another gateway for this data directory is starting, wait for it.
      const recorded = readPidFile(paths.pidFile);
      if (!recorded || recorded.pid === child.pid || !platform.processes.isAlive(recorded.pid)) break;
    }
    await sleep(100);
  }

  // Did not come up: make sure no half-started process is left behind, then explain.
  if (platform.processes.isAlive(child.pid)) await platform.processes.stopTree(child.pid).catch(() => {});
  throw failure();
}

export interface StartOptions {
  foreground?: boolean;
  cliEntry: string;
  /** `--no-open`: never open the dashboard (the autostart task passes it). */
  open?: boolean;
  json?: boolean;
}

/**
 * `mcpier start`: the gateway in the background, then, when the user typed it in a terminal, the
 * dashboard signed in through the hand-off (also when the gateway was already running). Never a
 * browser with `--no-open`, with `--json`, or when standard output is not a terminal (the
 * autostart task, scripts); the bridge and `run-gateway` never come here. The dashboard URL is
 * printed either way.
 */
export async function startCommand(options: StartOptions): Promise<number> {
  const root = rootWarning();
  if (root) console.error(`Warning: ${root}`);
  if (options.foreground) return runGatewayProcess({ foreground: true, cliEntry: options.cliEntry });
  const info = await ensureGatewayRunning(options.cliEntry);
  const dashboard = `${gatewayUrl(info.port)}/`;
  const open = options.open !== false && !options.json && stdoutIsTerminal();
  let opened = false;
  let link: { url: string; port: number } | undefined;
  if (open) {
    try {
      link = await handoffUrl();
      opened = await openIfPossible(link.url);
    } catch (error) {
      link = undefined;
      // The gateway is up either way; say why no browser opened.
      console.error(`mcpier: could not open the dashboard: ${(error as Error).message}`);
    }
  }
  if (options.json) {
    console.log(
      JSON.stringify({ port: info.port, started: info.started, dashboard, opened: false }, null, 2),
    );
    return 0;
  }
  for (const line of info.lines) console.log(line);
  if (!info.lines.some((line) => line.includes(dashboard))) console.log(`Dashboard: ${dashboard}`);
  if (opened) console.log(`Opened the dashboard, signed in: ${dashboard}`);
  if (link && !opened) {
    for (const line of noBrowserLines({ ...link, ...HANDOFF_LINK })) console.log(line);
  }
  return 0;
}

/**
 * `start --home <dir>` and `start --port <n>`: the same as MCPIER_HOME and MCPIER_PORT, set
 * before anything resolves the data directory or the port (the background gateway inherits
 * them). The autostart task passes them this way, because a task cannot set variables.
 */
export function applyStartOverrides(options: { home?: string; port?: string }): void {
  if (options.home !== undefined) {
    if (!options.home.trim()) throw new CliError('--home needs a folder.');
    process.env.MCPIER_HOME = resolve(options.home.trim());
  }
  if (options.port !== undefined) {
    const port = Number(options.port);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      throw new CliError(`--port must be a whole number between 1024 and 65535 (got "${options.port}").`);
    }
    process.env.MCPIER_PORT = String(port);
  }
}

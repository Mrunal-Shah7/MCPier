import { existsSync } from 'node:fs';
import {
  AdminAuthError,
  AdminClient,
  probeHealth,
  readAdminToken,
  readPidFile,
  removePidFile,
} from '@mcpier/core';
import { CliError } from '../errors.js';
import { cliContext, runningPort, sleep } from '../context.js';
import { isUp, ownService } from '../service.js';

const STOP_TIMEOUT_MS = 10_000;

export interface StopResult {
  /** An MCPier of this data directory was running, and has ended. */
  stopped: boolean;
  message: string;
}

/** Stops this data directory's MCPier, whatever started it. */
export async function stopGateway(): Promise<StopResult> {
  const { platform, paths } = cliContext();
  const port = await runningPort(paths);
  const recorded = readPidFile(paths.pidFile);

  const probe = await probeHealth(port);
  if (probe.kind === 'other') {
    throw new CliError(`Port ${port} is used by another program, not MCPier.`);
  }
  if (probe.kind === 'none') {
    if (recorded && !platform.processes.isAlive(recorded.pid)) removePidFile(paths.pidFile, recorded.pid);
    // Between two attempts of a service that fails to start, nothing answers.
    const service = await ownService(platform, paths.dir);
    if (service && isUp(service.status)) {
      await service.control.stop(service.name);
      return { stopped: true, message: 'MCPier stopped.' };
    }
    return { stopped: false, message: 'MCPier is not running.' };
  }

  if (!existsSync(paths.adminToken)) {
    throw new CliError(`The MCPier gateway on port ${port} uses a different data directory.`);
  }
  const client = new AdminClient(port, readAdminToken(paths.adminToken));
  let pid = recorded?.port === port ? recorded.pid : undefined;
  try {
    pid ??= (await client.status()).pid;
    await client.shutdown();
  } catch (error) {
    if (error instanceof AdminAuthError) {
      throw new CliError(`The MCPier gateway on port ${port} uses a different data directory.`, {
        hint: 'Set MCPIER_HOME to that directory to stop it.',
      });
    }
    // A gateway that does not answer the shutdown request is stopped by force below.
    if (pid === undefined) throw error;
  }

  const deadline = Date.now() + STOP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (!platform.processes.isAlive(pid)) {
      return { stopped: true, message: 'MCPier stopped.' };
    }
    await sleep(100);
  }

  const late = `MCPier did not stop within ${STOP_TIMEOUT_MS / 1000} seconds, so`;
  const service = await ownService(platform, paths.dir);
  if (service && isUp(service.status)) {
    // Ended by force it would count as failed, and the system would start it again.
    await service.control.stop(service.name);
    removePidFile(paths.pidFile, pid);
    return { stopped: true, message: `${late} its service "${service.name}" was stopped.` };
  }
  await platform.processes.stopTree(pid);
  removePidFile(paths.pidFile, pid);
  return { stopped: true, message: `${late} a forced stop was used (process tree ${pid}).` };
}

export async function stopCommand(): Promise<number> {
  console.log((await stopGateway()).message);
  return 0;
}

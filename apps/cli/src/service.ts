// MCPier as a service the system watches (Linux): the one of this data directory, and starting it.
import { realpathSync } from 'node:fs';
import {
  AdminClient,
  gatewayUrl,
  probeHealth,
  readAdminToken,
  ServiceUnavailableError,
  type DataPaths,
  type Platform,
  type ServiceControl,
  type ServiceStatus,
} from '@mcpier/core';
import { sleep } from './context.js';

export interface OwnService {
  name: string;
  control: ServiceControl;
  status: ServiceStatus;
}

const realPath = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

/** The service that runs this data directory's MCPier. Undefined without one, or without systemd. */
export async function ownService(platform: Platform, dir: string): Promise<OwnService | undefined> {
  const control = platform.service;
  if (!control) return undefined;
  const name = platform.autostart.defaultName;
  let status: ServiceStatus | undefined;
  try {
    status = await control.status(name);
  } catch (error) {
    // Installed, but there is no systemd to ask: MCPier then runs as without it.
    if (error instanceof ServiceUnavailableError) return undefined;
    throw error;
  }
  return status && platform.samePath(realPath(status.home), realPath(dir))
    ? { name, control, status }
    : undefined;
}

export const isUp = (status: ServiceStatus) => status.state === 'active' || status.state === 'activating';

/** The pid of this data directory's gateway answering on `port`, from its own status. */
export async function servingPid(paths: DataPaths, port: number): Promise<number | undefined> {
  try {
    return (await new AdminClient(port, readAdminToken(paths.adminToken)).status()).pid;
  } catch {
    return undefined;
  }
}

export const startedLines = (pid: number | undefined, port: number) => [
  `MCPier started (pid ${pid}).`,
  `Dashboard: ${gatewayUrl(port)}/ (sign in with: mcpier open)`,
];

/**
 * Starts the service and waits until its MCPier answers. Undefined when it does not in time: the
 * service is then stopped, or the system would go on starting it.
 */
export async function startService(
  service: Pick<OwnService, 'name' | 'control'>,
  paths: DataPaths,
  port: number,
  timeoutMs: number,
): Promise<number | undefined> {
  const { name, control } = service;
  const deadline = Date.now() + timeoutMs;
  try {
    await control.start(name);
    while (Date.now() < deadline) {
      const pid =
        (await probeHealth(port, 500)).kind === 'mcpier' ? await servingPid(paths, port) : undefined;
      if (pid !== undefined) return pid;
      if ((await control.status(name))?.state === 'failed') break;
      await sleep(200);
    }
  } catch (error) {
    await control.stop(name).catch(() => {});
    throw error;
  }
  await control.stop(name).catch(() => {});
  return undefined;
}

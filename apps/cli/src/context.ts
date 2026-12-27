import { existsSync } from 'node:fs';
import {
  AdminClient,
  ConfigError,
  dataPaths,
  effectivePort,
  getPlatform,
  loadConfig,
  readAdminToken,
  readPidFile,
  resolveDataDir,
  type DataPaths,
  type Platform,
} from '@mcpier/core';
import { defaultConfig, SYSTEM_WORDS } from '@mcpier/shared';

export interface CliContext {
  platform: Platform;
  paths: DataPaths;
}

/** Resolves the data directory exactly as the gateway does (MCPIER_HOME, else %LOCALAPPDATA%\MCPier). */
export function cliContext(): CliContext {
  const platform = getPlatform();
  return { platform, paths: dataPaths(resolveDataDir(platform)) };
}

/**
 * The port the gateway uses: MCPIER_PORT, else the config's port. Before the first run there
 * is no config yet, so the default applies. If the config is invalid, the port recorded in
 * the pid file is used so `status` and `stop` still work; otherwise the config error is shown.
 */
export async function resolvePort(paths: DataPaths, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  if (!existsSync(paths.config)) return effectivePort(defaultConfig(), env);
  try {
    return effectivePort(await loadConfig(paths.config), env);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    // MCPIER_PORT (if set) still applies; effectivePort only reads the config's port without it.
    const fallback = env.MCPIER_PORT ? effectivePort(defaultConfig(), env) : readPidFile(paths.pidFile)?.port;
    if (fallback === undefined) throw error;
    return fallback;
  }
}

/**
 * The port this data directory's gateway answers on now. It is the one in `gateway.pid` when that
 * gateway is still up, which differs from the settings after the port was changed and before MCPier
 * is restarted; otherwise the one MCPier would start on.
 */
export async function runningPort(paths: DataPaths): Promise<number> {
  const port = await resolvePort(paths);
  const recorded = readPidFile(paths.pidFile);
  if (!recorded || recorded.port === port || !existsSync(paths.adminToken)) return port;
  try {
    // Its own status, with this directory's token: never another gateway that took the port since.
    const status = await new AdminClient(recorded.port, readAdminToken(paths.adminToken)).status();
    return status.pid === recorded.pid ? recorded.port : port;
  } catch {
    return port;
  }
}

/** The words that differ between Windows and Linux, for this system. */
export const systemWords = () => SYSTEM_WORDS[getPlatform().system];

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function formatUptime(totalSeconds: number): string {
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.floor(totalSeconds % 60);
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

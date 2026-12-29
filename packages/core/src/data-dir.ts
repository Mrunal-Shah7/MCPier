import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { defaultConfig } from '@mcpier/shared';
import { ensureAdminToken, ensureStateKey } from './admin-token.js';
import { saveConfig } from './config-store.js';
import { getPlatform, type Platform } from './platform/index.js';
import { FORBIDDEN_HOME_ENV } from './platform/test-guard.js';

export { FORBIDDEN_HOME_ENV };

export interface DataPaths {
  dir: string;
  config: string;
  adminToken: string;
  /** HMAC key for signing `requestState` (input_required pass-through). */
  stateKey: string;
  pidFile: string;
  logsDir: string;
  gatewayLog: string;
  /** Encrypted OAuth records, one per server (created on first use). */
  oauthDir: string;
  /** The call and search log and the tool cache (SQLite). */
  db: string;
  /** Cached server icons and their metadata (created on first use; inherits the restriction). */
  iconsDir: string;
  /** The last update check: newest version, when, and a dismissed version (no identifier). */
  updateFile: string;
  /** How the last update from the dashboard or `mcpier update` ended (change 049). */
  updateResultFile: string;
  /** The files of the owner's own skills, and when newer versions were looked for (change 034). */
  skillsDir: string;
  skillsCheckFile: string;
  /** Browser sign-in sessions: hashes only, restricted like the admin token (Sprint 9). */
  sessionsFile: string;
}

export function dataPaths(dir: string): DataPaths {
  const logsDir = join(dir, 'logs');
  return {
    dir,
    config: join(dir, 'config.json'),
    adminToken: join(dir, 'admin-token'),
    stateKey: join(dir, 'state-key'),
    pidFile: join(dir, 'gateway.pid'),
    logsDir,
    gatewayLog: join(logsDir, 'gateway.log'),
    oauthDir: join(dir, 'oauth'),
    db: join(dir, 'mcpier.db'),
    iconsDir: join(dir, 'icons'),
    updateFile: join(dir, 'update-check.json'),
    updateResultFile: join(dir, 'update-result.json'),
    skillsDir: join(dir, 'skills'),
    skillsCheckFile: join(dir, 'skills-check.json'),
    sessionsFile: join(dir, 'sessions.json'),
  };
}

/** Throws if `dir` is the forbidden (real) data directory while running under tests. */
export function assertAllowedDataDir(dir: string, env: NodeJS.ProcessEnv = process.env): void {
  const forbidden = env[FORBIDDEN_HOME_ENV]?.trim();
  if (forbidden && getPlatform().isInside(dir, forbidden)) {
    throw new Error(
      `Refusing to use the real MCPier data directory (${dir}) under tests. ` +
        'Set MCPIER_HOME to a temporary folder.',
    );
  }
}

/** The data directory: `MCPIER_HOME` if set, otherwise the platform default. */
export function resolveDataDir(platform: Platform, env: NodeJS.ProcessEnv = process.env): string {
  const dir = platform.defaultDataDir(env);
  assertAllowedDataDir(dir, env);
  return dir;
}

export interface EnsureDataDirResult {
  paths: DataPaths;
  /** The data directory itself was created by this call. */
  createdDir: boolean;
  createdConfig: boolean;
  createdToken: boolean;
}

/**
 * First-run setup, safe to call on every start: creates the data directory (restricted to
 * the current user), its `logs` folder, a default `config.json` and the admin token, each
 * only if missing. Never touches an existing config file.
 */
export async function ensureDataDir(dir: string, platform: Platform): Promise<EnsureDataDirResult> {
  assertAllowedDataDir(dir);
  const paths = dataPaths(dir);
  const createdDir = !existsSync(dir);
  if (createdDir) {
    mkdirSync(dir, { recursive: true });
    try {
      await platform.files.restrictToCurrentUser(dir, 'directory');
    } catch (error) {
      // Fail closed: do not leave behind a folder other users can write to.
      rmSync(dir, { recursive: true, force: true });
      throw error;
    }
  } else if (platform.files.checkEveryStart && !(await platform.files.describeAccess(dir)).restricted) {
    // It holds secrets. When it cannot be closed to others MCPier does not start; nothing is deleted.
    await platform.files.restrictToCurrentUser(dir, 'directory');
  }
  mkdirSync(paths.logsDir, { recursive: true });

  let createdConfig = false;
  if (!existsSync(paths.config)) {
    await saveConfig(paths.config, defaultConfig());
    createdConfig = true;
  }

  const createdToken = await ensureAdminToken(paths.adminToken, platform);
  await ensureStateKey(paths.stateKey, platform);
  return { paths, createdDir, createdConfig, createdToken };
}

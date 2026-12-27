import { linuxPlatform } from './linux/index.js';
import type { Platform } from './types.js';
import { windowsPlatform } from './windows/index.js';

export type * from './types.js';
export {
  CommandNotFoundError,
  commandNotFoundMessage,
  SecretStoreError,
  ServiceUnavailableError,
} from './errors.js';
export { buildChildEnv } from './env.js';
export {
  buildTaskXml,
  checkTaskName,
  encodeTaskXml,
  quoteWindowsArg,
  splitWindowsArgs,
} from './windows/task-scheduler.js';
export { accessFromSddl } from './windows/index.js';
export { headlessHost } from './windows/autostart-action.js';
export { CLAUDE_STORE_PACKAGE } from './windows/client-folders.js';
export { pathOf } from './windows/commands.js';
export {
  checkInternalAccount,
  checkSecretName,
  checkSecretValue,
  SecretInputError,
} from './secret-checks.js';

const PLATFORMS: Partial<Record<NodeJS.Platform, Platform>> = {
  win32: windowsPlatform,
  linux: linuxPlatform,
};

/** The platform implementation for this machine: the one place that names them. */
export function getPlatform(): Platform {
  const platform = PLATFORMS[process.platform];
  if (!platform) throw new Error(`MCPier runs on Windows and Linux only, not on ${process.platform}.`);
  return platform;
}

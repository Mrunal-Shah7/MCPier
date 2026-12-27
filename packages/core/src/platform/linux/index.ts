import type { Platform } from '../types.js';
import { hasBrowser, linuxOpenUrl } from './browser.js';
import { linuxFileSecurity } from './files.js';
import { linuxDefaultDataDir } from './folders.js';
import { linuxProcesses } from './processes.js';
import { linuxRules } from './rules.js';
import { linuxSecretsFor } from './secret-store.js';
import { SystemdService } from './service.js';

const systemd = new SystemdService();

export const linuxPlatform: Platform = {
  ...linuxRules,
  processes: linuxProcesses,
  files: linuxFileSecurity,
  secretsFor: (dataDir) => linuxSecretsFor(dataDir),
  autostart: systemd,
  service: systemd,
  defaultDataDir: linuxDefaultDataDir,
  openUrl: linuxOpenUrl,
  hasBrowser,
};

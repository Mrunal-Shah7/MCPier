// Which install MCPier is running from (decision record D-090). Decided from the files alone,
// never by asking npm (`npm root -g` names the user's real global folder, not the install that
// is running): the real path of the entry script, and what sits in MCPier's root folder.
import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import type { InstallInfo, InstallMode } from '@mcpier/shared';
import { packageRoot, projectVersion } from './version.js';

export interface InstallProbe {
  exists: (path: string) => boolean;
  realpath: (path: string) => string;
}

const defaultProbe: InstallProbe = {
  exists: existsSync,
  realpath: (path) => {
    try {
      return realpathSync.native(path);
    } catch {
      return path;
    }
  },
};

/**
 * - inside npm's npx cache (a `_npx` folder): `npx`;
 * - a root that is the workspace (it has `pnpm-workspace.yaml`): `repo`, also when a global
 *   link points into it;
 * - otherwise an installed package: `global`.
 */
export function detectInstallMode(
  root: string,
  entry: string,
  probe: InstallProbe = defaultProbe,
): InstallMode {
  const real = probe.realpath(entry).replace(/\//g, '\\').toLowerCase();
  if (real.includes('\\_npx\\')) return 'npx';
  if (probe.exists(join(root, 'pnpm-workspace.yaml'))) return 'repo';
  return 'global';
}

/** The install MCPier runs from, for the CLI entry script that was started. */
export function installInfo(
  entry: string,
  options: { nodePath?: string; probe?: InstallProbe; root?: string; version?: string } = {},
): InstallInfo {
  const probe = options.probe ?? defaultProbe;
  const realEntry = probe.realpath(entry);
  // An entry outside any MCPier folder (a path given by hand, a test) belongs to the code that runs.
  let root = options.root;
  if (root === undefined) {
    try {
      root = packageRoot(realEntry);
    } catch {
      root = packageRoot();
    }
  }
  return {
    mode: detectInstallMode(root, realEntry, probe),
    root,
    entry: realEntry,
    nodePath: options.nodePath ?? process.execPath,
    version: options.version ?? projectVersion(),
  };
}

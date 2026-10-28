// How MCPier was installed (Sprint 8, decision record D-090), and the commands it writes for other
// programs in each case: client snippets for the stdio bridge, the autostart task, and the
// update command the update notice shows.
import { PACKAGE_NAME } from './package-name.js';

/**
 * - `repo`: running from the cloned repository (including a global link to it);
 * - `global`: installed with `npm install -g` (or any npm install of the package);
 * - `npx`: running from npm's temporary `npx` cache.
 */
export const INSTALL_MODES = ['repo', 'global', 'npx'] as const;
export type InstallMode = (typeof INSTALL_MODES)[number];

export interface InstallInfo {
  mode: InstallMode;
  /** MCPier's root folder: the repository, or the installed package. */
  root: string;
  /** The CLI's entry script, absolute (what `node.exe` runs). */
  entry: string;
  /** The `node.exe` running MCPier, absolute. */
  nodePath: string;
  /** MCPier's version (the npx form pins its major). */
  version: string;
}

/** A program and its arguments, never a shell line. */
export interface LaunchCommand {
  command: string;
  args: string[];
}

/** `mcpier-gateway@<major>`: what the npx form runs, so a client never jumps a major version by itself. */
export function npxPackageSpec(version: string): string {
  return `${PACKAGE_NAME}@${version.split('.')[0]}`;
}

/**
 * The command that runs MCPier's CLI for another program, before the CLI's own arguments:
 * `node.exe` and the entry script for the repository and a global install (no PATH, no .cmd
 * shim; a global install keeps the same path across upgrades), `npx -y mcpier-gateway@<major>` for npx
 * (npx runs the package's one bin, `mcpier`).
 */
export function mcpierCommand(
  install: Pick<InstallInfo, 'mode' | 'entry' | 'nodePath' | 'version'>,
): LaunchCommand {
  return install.mode === 'npx'
    ? { command: 'npx', args: ['-y', npxPackageSpec(install.version)] }
    : { command: install.nodePath, args: [install.entry] };
}

/** How to update MCPier in each mode (the update notice; MCPier never updates itself). */
export function updateCommand(mode: InstallMode): string {
  switch (mode) {
    case 'global':
      return `npm install -g ${PACKAGE_NAME}@latest`;
    case 'npx':
      return `npx -y ${PACKAGE_NAME}@latest`;
    case 'repo':
      return 'Pull the latest changes in the MCPier repository, then run: pnpm install && pnpm build';
  }
}

export const INSTALL_MODE_LABELS: Record<InstallMode, string> = {
  repo: 'from the cloned repository',
  global: 'installed globally with npm',
  npx: 'through npx (temporary)',
};

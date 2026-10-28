import { existsSync } from 'node:fs';
import { loadConfig } from '@mcpier/core';
import { DEFAULT_PROFILE, resolveProfiles, slugProblem } from '@mcpier/shared';
import { cliContext } from './context.js';
import { CliError } from './errors.js';

/** A `--profile` value: undefined for none or `default`; a CLI error for a malformed name. */
export function checkProfileName(profile: string | undefined): string | undefined {
  if (profile === undefined || profile === DEFAULT_PROFILE) return undefined;
  const problem = slugProblem(profile);
  if (problem) throw new CliError(`"${profile}" is not a profile name: it ${problem}.`);
  return profile;
}

/**
 * Refuses a profile the config does not have. Read from config.json itself, so it works whether
 * or not the gateway runs (the gateway reads the same file).
 */
export async function refuseUnknownProfile(profile: string): Promise<void> {
  const { paths } = cliContext();
  if (!existsSync(paths.config)) {
    throw new CliError(`MCPier has no profile named "${profile}".`, {
      hint: 'Create it with: mcpier profile add <name> --server <server>',
    });
  }
  const config = await loadConfig(paths.config);
  const { profiles } = resolveProfiles(
    config.profiles,
    config.servers.map((server) => server.name),
  );
  if (!profiles.some((entry) => entry.name === profile)) {
    throw new CliError(`MCPier has no profile named "${profile}".`, {
      hint:
        profiles.length > 0
          ? `Profiles: ${profiles.map((entry) => entry.name).join(', ')}. Create one with: mcpier profile add <name>`
          : 'Create one with: mcpier profile add <name> --server <server>',
    });
  }
}

// The user's folders on Linux. `posix` rather than the running system's rules, so tests can check
// these on Windows too.
import { homedir } from 'node:os';
import { posix } from 'node:path';

const absolute = (value: string | undefined) => {
  const text = value?.trim();
  return text && posix.isAbsolute(text) ? text : undefined;
};

export function homeFolder(env: NodeJS.ProcessEnv): string {
  return absolute(env.HOME) ?? homedir();
}

/** `XDG_CONFIG_HOME`, else `~/.config`. */
export function configFolder(env: NodeJS.ProcessEnv): string {
  return absolute(env.XDG_CONFIG_HOME) ?? posix.join(homeFolder(env), '.config');
}

/** The data directory when `MCPIER_HOME` is not set. */
export function usualDataDir(env: NodeJS.ProcessEnv): string {
  return posix.join(homeFolder(env), '.local', 'share', 'mcpier');
}

export function linuxDefaultDataDir(env: NodeJS.ProcessEnv): string {
  const override = env.MCPIER_HOME?.trim();
  return override ? posix.resolve(override) : usualDataDir(env);
}

// Where the system would find a command (doctor's checks, and the registry's runtime check for npx and uvx).
import { getPlatform } from './platform/index.js';

/** Where a command would be found, the way this system launches it. Nothing is started. */
export function findCommand(
  command: string,
  env: NodeJS.ProcessEnv,
  cwd = process.cwd(),
): string | undefined {
  return getPlatform().findCommand(command, env, cwd);
}

/** Every place a bare command name is found on PATH, in the order the system looks (the first one runs). */
export function findAllCommands(command: string, env: NodeJS.ProcessEnv): string[] {
  return getPlatform().findAllCommands(command, env);
}

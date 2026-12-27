import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';

function canRun(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

const foldersOf = (env: NodeJS.ProcessEnv) => (env.PATH ?? '').split(delimiter).filter(Boolean);

/** A path is checked as written; a bare name is looked for in each PATH folder. Nothing is started. */
export function findCommand(command: string, env: NodeJS.ProcessEnv, cwd: string): string | undefined {
  if (command.includes('/')) return [resolve(cwd, command)].find(canRun);
  return foldersOf(env)
    .map((dir) => join(dir, command))
    .find(canRun);
}

/** Folders that are links to one another count once, as `/bin` and `/usr/bin` do. */
export function findAllCommands(command: string, env: NodeJS.ProcessEnv): string[] {
  const seen = new Set<string>();
  return foldersOf(env).flatMap((dir) => {
    let real: string;
    try {
      real = realpathSync(dir);
    } catch {
      return [];
    }
    if (seen.has(real)) return [];
    seen.add(real);
    const path = join(dir, command);
    return canRun(path) ? [path] : [];
  });
}

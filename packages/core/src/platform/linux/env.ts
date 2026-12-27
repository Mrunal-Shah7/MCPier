import { posix } from 'node:path';

/** As on Windows, but names that differ in case are different variables. */
export function buildChildEnv(
  base: NodeJS.ProcessEnv,
  extraPath: readonly string[],
  serverEnv: Record<string, string>,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  if (extraPath.length > 0) {
    env.PATH = [...extraPath, ...(env.PATH ? [env.PATH] : [])].join(posix.delimiter);
  }
  return { ...env, ...serverEnv };
}

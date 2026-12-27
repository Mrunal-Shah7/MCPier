import { getPlatform } from './index.js';

/**
 * Environment for a spawned server: the gateway's own environment, then the `extraPath`
 * folders put in front of PATH, then the server's resolved `env` values (which win).
 */
export function buildChildEnv(
  base: NodeJS.ProcessEnv,
  extraPath: readonly string[],
  serverEnv: Record<string, string>,
): NodeJS.ProcessEnv {
  return getPlatform().childEnv(base, extraPath, serverEnv);
}

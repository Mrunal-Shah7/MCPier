import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKAGE_NAME } from '@mcpier/shared';

let cachedRoot: string | undefined;

/**
 * MCPier's own root folder: the nearest folder above this file whose `package.json` is named
 * `mcpier-gateway` (`PACKAGE_NAME`). Running from the cloned repository, that is the repository root;
 * installed from npm (globally or through npx), it is the installed package. The version, the
 * dashboard's files and the install mode are all read from there.
 */
export function packageRoot(from: string = fileURLToPath(import.meta.url)): string {
  if (cachedRoot && from === fileURLToPath(import.meta.url)) return cachedRoot;
  let dir = dirname(from);
  for (;;) {
    const candidate = join(dir, 'package.json');
    if (existsSync(candidate)) {
      const pkg = JSON.parse(readFileSync(candidate, 'utf8')) as { name?: string };
      if (pkg.name === PACKAGE_NAME) {
        if (from === fileURLToPath(import.meta.url)) cachedRoot = dir;
        return dir;
      }
    }
    const parent = dirname(dir);
    if (parent === dir)
      throw new Error(`Cannot find MCPier's own folder (a package.json named "${PACKAGE_NAME}")`);
    dir = parent;
  }
}

/** The repository root (kept for code written before 1.2.0): MCPier's root folder in every mode. */
export const repoRoot = (): string => packageRoot();

let cachedVersion: string | undefined;

/** The version from MCPier's own `package.json`, in every install mode. */
export function projectVersion(): string {
  if (!cachedVersion) {
    const pkg = JSON.parse(readFileSync(join(packageRoot(), 'package.json'), 'utf8')) as { version: string };
    cachedVersion = pkg.version;
  }
  return cachedVersion;
}

/**
 * Where the built dashboard lives: `web/` in the installed package, `apps/web/dist` in the
 * repository.
 */
export function defaultWebRoot(root: string = packageRoot()): string {
  const packaged = join(root, 'web');
  return existsSync(join(packaged, 'index.html')) ? packaged : join(root, 'apps', 'web', 'dist');
}

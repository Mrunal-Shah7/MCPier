/**
 * The npm package name, in one place (`mcpier-gateway` since 1.3.0; `mcpier` on npm is another
 * project). The command stays `mcpier` (`PACKAGE_BIN`). The repository's root `package.json`, the assembled
 * package (`scripts/build-package.mjs` reads this file), the gateway's own package lookup and
 * the update check all use it, so a rename is one edit here plus the root `package.json`.
 */
export const PACKAGE_NAME = 'mcpier-gateway';

/** The command the package installs (`bin`). */
export const PACKAGE_BIN = 'mcpier';

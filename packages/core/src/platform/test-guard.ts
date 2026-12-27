/**
 * Environment variable set by the test setup to the user's real data directory. When it is
 * set, resolving to that directory (or anything inside it) throws, so no test, and no
 * gateway or CLI process a test spawns, can ever touch real data.
 */
export const FORBIDDEN_HOME_ENV = 'MCPIER_TEST_FORBIDDEN_HOME';

/**
 * Test-only: a folder standing in for the user's folders (see `clientFolders` of each platform).
 * Honoured only under the test guard, so tests and manual runs in `.dev-home` never reach a real
 * client file.
 */
export const CLIENT_ROOT_ENV = 'MCPIER_TEST_CLIENT_ROOT';

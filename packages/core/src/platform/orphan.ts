// A process whose parent has ended belongs to nobody's tree: stopping MCPier with everything it started
// (`stopTree`) does not reach it.
import type { StartDetachedOptions } from './types.js';

const LAUNCH = `const { spawn } = require('node:child_process');
const [command, ...args] = process.argv.slice(1);
spawn(command, args, { detached: true, windowsHide: true, stdio: 'ignore' }).unref();`;

/** What to start instead of `options`: a Node that starts it and ends. */
export const asOrphan = (options: StartDetachedOptions): StartDetachedOptions => ({
  ...options,
  command: process.execPath,
  args: ['-e', LAUNCH, '--', options.command, ...(options.args ?? [])],
});

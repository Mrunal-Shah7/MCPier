import { spawn } from 'node:child_process';
import { FORBIDDEN_HOME_ENV } from '../test-guard.js';
import { findCommand } from './commands.js';

/** How long a browser that cannot be opened may take to say so. */
const FAIL_MS = 1000;

/** A server has no screen, and over SSH the screen there is not the one in front of the user. */
export function hasBrowser(env: NodeJS.ProcessEnv): boolean {
  if (env[FORBIDDEN_HOME_ENV] && env.MCPIER_TEST_OPEN_LOG) return true;
  const screen = Boolean(env.DISPLAY || env.WAYLAND_DISPLAY) && !env.SSH_CONNECTION;
  return screen && findCommand('xdg-open', env, '/') !== undefined;
}

/** Hands an http(s) URL to the default browser. It may run as long as the browser does, so it is not waited for. */
export async function linuxOpenUrl(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) throw new Error(`Not a web address: ${url}`);
  const child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
  let timer: NodeJS.Timeout | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      timer = setTimeout(resolve, FAIL_MS);
      child.once('error', reject);
      child.once('exit', (code) =>
        code === 0 ? resolve() : reject(new Error(`xdg-open could not open a browser (exit code ${code})`)),
      );
    });
  } finally {
    clearTimeout(timer);
    child.on('error', () => {});
    child.unref();
  }
}

import { appendFileSync } from 'node:fs';
import { FORBIDDEN_HOME_ENV, gatewayUrl } from '@mcpier/core';
import { DASHBOARD_API_PATHS, type SessionCodeResponse } from '@mcpier/shared';
import { connectApi } from './api.js';
import { cliContext } from './context.js';

// Opening the dashboard signed in, shared by `mcpier open` and `mcpier start` (Sprint 9).
/**
 * Tests only, and only under the test guard: instead of opening a browser, the URL is appended to
 * the file `MCPIER_TEST_OPEN_LOG` names, and `MCPIER_TEST_TTY=1` makes standard output count as a
 * terminal. Without the guard both variables are ignored.
 */
const TEST_OPEN_LOG_ENV = 'MCPIER_TEST_OPEN_LOG';
const TEST_TTY_ENV = 'MCPIER_TEST_TTY';
const underTestGuard = () => Boolean(process.env[FORBIDDEN_HOME_ENV]);

/** How long the hand-off link works, and what makes a new one. */
export const HANDOFF_LINK = { lasts: '60 seconds', again: 'mcpier open' };

/** Opens a URL in the default browser (or, under the test guard, records it for the test). */
export async function openInBrowser(url: string): Promise<void> {
  const log = underTestGuard() ? process.env[TEST_OPEN_LOG_ENV]?.trim() : undefined;
  if (log) {
    appendFileSync(log, `${url}\n`);
    return;
  }
  await cliContext().platform.openUrl(url);
}

/**
 * Opens a URL and says whether that worked. False on Linux without a browser, or with one that
 * cannot be opened: the user then gets the link to open elsewhere. On Windows a failure is an error.
 */
export async function openIfPossible(
  url: string,
  open: (url: string) => Promise<void> = openInBrowser,
): Promise<boolean> {
  const { platform } = cliContext();
  if (!platform.hasBrowser(process.env)) return false;
  try {
    await open(url);
    return true;
  } catch (error) {
    if (platform.system === 'windows') throw error;
    return false;
  }
}

/** Whether standard output is an interactive terminal (a start the user typed). */
export function stdoutIsTerminal(): boolean {
  if (underTestGuard() && process.env[TEST_TTY_ENV] === '1') return true;
  return process.stdout.isTTY === true;
}

/**
 * The one-time hand-off link for the running gateway. The admin token never goes into the URL:
 * the gateway hands out a code (60 seconds, single use), and swaps it for a browser session.
 * Always 127.0.0.1: the cookie belongs to the host name the hand-off used.
 */
export async function handoffUrl(): Promise<{ url: string; port: number }> {
  const api = await connectApi();
  const { path } = await api.request<SessionCodeResponse>('POST', DASHBOARD_API_PATHS.sessionCode);
  return { url: `${gatewayUrl(api.port)}${path}`, port: api.port };
}

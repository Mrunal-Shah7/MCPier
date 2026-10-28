import { gatewayUrl } from '@mcpier/core';
import { handoffUrl, openInBrowser } from '../dashboard-link.js';
import { ensureGatewayRunning } from './start.js';

/** `mcpier open`: signs the browser in and opens the dashboard, starting the gateway if needed. */
export async function openCommand(options: { cliEntry: string; printUrl?: boolean }): Promise<number> {
  const started = await ensureGatewayRunning(options.cliEntry);
  if (started.started) for (const line of started.lines) console.log(line);

  const { url, port } = await handoffUrl();
  if (options.printUrl) {
    console.log(url);
    console.error('This link signs a browser in once, within 60 seconds. Do not share it.');
    return 0;
  }
  await openInBrowser(url);
  console.log(`Opened the dashboard: ${gatewayUrl(port)}/`);
  return 0;
}

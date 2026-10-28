import { gatewayUrl, MCP_PATH } from '@mcpier/core';
import { DEFAULT_PROFILE, profileEndpointPath, slugProblem } from '@mcpier/shared';
import { StdioBridge } from '../bridge.js';
import { cliContext } from '../context.js';
import { CliError } from '../errors.js';
import { ensureGatewayRunning } from './start.js';

/** How long the bridge waits for a gateway it started to answer its health check. */
const BRIDGE_START_TIMEOUT_MS = 15_000;

/** Exit code for a bridge started with a profile MCPier does not have. */
export const UNKNOWN_PROFILE_EXIT_CODE = 2;

/**
 * Whether the gateway answers this profile path with "no profile" (decided by the endpoint
 * itself, without the admin token). The gateway is started first if needed; when it cannot be
 * started, the answer is "not missing" and the bridge reports that failure per request as usual.
 */
async function profileMissing(cliEntry: string, path: string): Promise<boolean> {
  const info = await ensureGatewayRunning(cliEntry, BRIDGE_START_TIMEOUT_MS);
  const response = await fetch(`${gatewayUrl(info.port)}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: '{}',
  });
  if (response.status !== 404) {
    await response.body?.cancel().catch(() => {});
    return false;
  }
  const body = (await response.json().catch(() => ({}))) as { error?: { message?: unknown } };
  return typeof body.error?.message === 'string' && body.error.message.startsWith('MCPier has no profile');
}

/**
 * `mcpier stdio` (also `mcpier bridge`): for clients that can only start a command. Starts the
 * gateway if needed, then relays MCP messages between this process's stdin/stdout and /mcp, or
 * a profile's path with `--profile`. stdout carries protocol messages only; everything else goes
 * to stderr.
 */
export async function stdioCommand(options: { cliEntry: string; profile?: string }): Promise<number> {
  const log = (line: string) => process.stderr.write(`mcpier stdio: ${line}\n`);
  let path = MCP_PATH;
  if (options.profile !== undefined && options.profile !== DEFAULT_PROFILE) {
    // A profile that does not exist ends the bridge at once, with nothing on stdout, so the
    // client reports a failed server instead of an empty one.
    const problem = slugProblem(options.profile);
    if (problem) {
      log(`"${options.profile}" is not a profile name: it ${problem}.`);
      return UNKNOWN_PROFILE_EXIT_CODE;
    }
    path = profileEndpointPath(options.profile);
    if (await profileMissing(options.cliEntry, path).catch(() => false)) {
      log(
        `MCPier has no profile named "${options.profile}". Check the --profile in this client's MCPier entry ` +
          '("mcpier profile list" shows the profiles; the Connect page of the dashboard shows the right snippet).',
      );
      return UNKNOWN_PROFILE_EXIT_CODE;
    }
  }
  const bridge = new StdioBridge({
    input: process.stdin,
    output: process.stdout,
    log,
    connect: async () => {
      try {
        const info = await ensureGatewayRunning(options.cliEntry, BRIDGE_START_TIMEOUT_MS);
        for (const line of info.lines) log(line);
        return new URL(`${gatewayUrl(info.port)}${path}`);
      } catch (error) {
        // Say where to look, in the error each waiting request gets.
        const { paths } = cliContext();
        const problems = error instanceof CliError ? (error.options.problems ?? []) : [];
        throw new CliError(`${(error as Error).message} MCPier's log: ${paths.gatewayLog}`, { problems });
      }
    },
  });
  await bridge.run();
  return 0;
}

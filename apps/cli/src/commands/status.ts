import { existsSync } from 'node:fs';
import {
  AdminAuthError,
  AdminClient,
  gatewayUrl,
  installInfo,
  probeHealth,
  readAdminToken,
} from '@mcpier/core';
import { INSTALL_MODE_LABELS, UPDATE_PATHS, type UpdateStatus } from '@mcpier/shared';
import { updateLine } from '../format.js';
import { CliError } from '../errors.js';
import { cliContext, formatUptime, resolvePort, runningPort } from '../context.js';

/** Exit code for "not running", so scripts can tell it apart from an error. */
export const EXIT_NOT_RUNNING = 3;

export async function statusCommand(options: { json?: boolean; cliEntry?: string }): Promise<number> {
  const { paths } = cliContext();
  const install = options.cliEntry ? installInfo(options.cliEntry) : undefined;
  const installLine = () => {
    if (install)
      console.log(
        `  ${'Install:'.padEnd(16)}${install.mode} (${INSTALL_MODE_LABELS[install.mode]}): ${install.root}`,
      );
  };
  const port = await runningPort(paths);
  const configured = await resolvePort(paths);

  const probe = await probeHealth(port);
  if (probe.kind !== 'mcpier') {
    if (options.json) {
      console.log(JSON.stringify({ running: false, port }, null, 2));
    } else {
      console.log('MCPier is stopped.');
      if (probe.kind === 'other') console.log(`Port ${port} is in use by another program.`);
    }
    return EXIT_NOT_RUNNING;
  }

  const differentHome = new CliError(`The MCPier gateway on port ${port} uses a different data directory.`, {
    hint: 'Set MCPIER_HOME to that directory to see its status.',
  });
  if (!existsSync(paths.adminToken)) throw differentHome;
  let status;
  try {
    status = await new AdminClient(port, readAdminToken(paths.adminToken)).status();
  } catch (error) {
    if (error instanceof AdminAuthError) throw differentHome;
    throw error;
  }

  const url = `${gatewayUrl(port)}/`;
  if (options.json) {
    console.log(JSON.stringify({ running: true, url, ...status }, null, 2));
    return 0;
  }
  console.log('MCPier is running.');
  const rows: [string, string][] = [
    ['Version', status.version],
    ['PID', String(status.pid)],
    ['Uptime', formatUptime(status.uptimeSeconds)],
    ['Port', String(status.port)],
    ['Dashboard', url],
    ['Data directory', status.dataDir],
    ['Servers', serversLine(status.servers)],
  ];
  for (const [label, value] of rows) console.log(`  ${`${label}:`.padEnd(16)}${value}`);
  if (configured !== port) {
    console.log(
      `  The settings say port ${configured}: it applies after "mcpier stop" and "mcpier start"; then update your clients.`,
    );
  }
  installLine();
  const update = await fetch(`${gatewayUrl(port)}${UPDATE_PATHS.status}`, {
    headers: { authorization: `Bearer ${readAdminToken(paths.adminToken)}` },
    signal: AbortSignal.timeout(5000),
  })
    .then((response) => (response.ok ? (response.json() as Promise<UpdateStatus>) : undefined))
    .catch(() => undefined);
  if (update) console.log(`  ${'Update:'.padEnd(16)}${updateLine(update)}`);
  if (status.configProblem) {
    console.log(`Config problem: ${status.configProblem.file} is invalid; running on the last good config:`);
    for (const problem of status.configProblem.problems) console.log(`  - ${problem}`);
  }
  return 0;
}

function serversLine(servers: {
  configured: number;
  enabled: number;
  byStatus: Record<string, number>;
}): string {
  const counts = Object.entries(servers.byStatus)
    .filter(([, count]) => count > 0)
    .map(([state, count]) => `${count} ${state}`)
    .join(', ');
  return `${servers.configured} configured, ${servers.enabled} enabled${counts ? ` (${counts})` : ''}`;
}

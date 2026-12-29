// `mcpier update` (change 049): the same as "Update now" in the dashboard, and the hidden
// `mcpier finish-update`, by which a new version restarts MCPier after npm has put it in place.
import {
  installedEntry,
  installInfo,
  nodeRunner,
  npmInstallOf,
  probeHealth,
  putBack,
  removeSetAside,
  writeUpdateResult,
} from '@mcpier/core';
import { UPDATE_PATHS, type UpdateStatus } from '@mcpier/shared';
import { connectApi } from '../api.js';
import { cliContext, sleep } from '../context.js';
import { CliError } from '../errors.js';
import { updateLine } from '../format.js';
import { isInteractive, terminalPrompter, type Prompter } from '../prompt.js';
import { ensureGatewayRunning } from './start.js';
import { stopGateway } from './stop.js';

/** npm may take twenty minutes; then the restart, and perhaps the old version again. */
const UPDATE_TIMEOUT_MS = 30 * 60_000;
/** How long a new version may take until it answers. */
const NEW_VERSION_START_MS = 60_000;

export async function updateCommand(
  options: { check?: boolean; yes?: boolean },
  prompter?: Prompter,
): Promise<number> {
  const api = await connectApi();
  let status = await api.request<UpdateStatus>('GET', UPDATE_PATHS.status);
  if (status.enabled) status = await api.request<UpdateStatus>('POST', UPDATE_PATHS.check);
  if (!status.available || !status.latest || options.check) {
    console.log(updateLine(status));
    return 0;
  }
  const version = status.latest;
  if (!status.install?.possible) {
    throw new CliError(`MCPier cannot update itself here. ${status.install?.reason ?? ''}`.trim(), {
      hint: `To update to ${version}: ${status.command}`,
    });
  }
  if (!options.yes) {
    if (!prompter && !isInteractive()) {
      throw new CliError('Nothing was changed: confirming needs a terminal.', {
        hint: 'Run it in a terminal, or add --yes to confirm without a question.',
      });
    }
    console.log(
      'It is installed while MCPier keeps working. Then MCPier and its servers restart: calls that are running are cut off, and clients connect again by themselves.',
    );
    if (
      !(await (prompter ?? terminalPrompter()).confirm(
        `Update MCPier ${status.current} to ${version}?`,
        false,
      ))
    ) {
      console.log('Nothing was changed.');
      return 1;
    }
  }
  const before = status.last?.at;
  await api.request('POST', UPDATE_PATHS.install, { version });
  console.log(`Installing ${version}…`);
  const deadline = Date.now() + UPDATE_TIMEOUT_MS;
  let restarting = false;
  while (Date.now() < deadline) {
    await sleep(1000);
    // Asked anew each time: a port changed in the settings applies from this restart.
    const now = await connectApi()
      .then((current) => current.request<UpdateStatus>('GET', UPDATE_PATHS.status))
      .catch(() => undefined);
    if ((!now || now.install?.state === 'restarting') && !restarting) {
      restarting = true;
      console.log('Restarting…');
    }
    if (!now?.last || now.last.at === before) continue;
    if (now.last.ok) {
      console.log(`MCPier updated from ${now.last.from} to ${now.last.to}.`);
      return 0;
    }
    throw new CliError(`MCPier was not updated: ${now.last.error ?? 'no reason was given'}`, {
      hint: `MCPier ${now.current} is running.`,
    });
  }
  throw new CliError('The update did not end in time.', { hint: 'See: mcpier status' });
}

/**
 * Run by the new version, as a process of its own, once npm has put it in place: stops MCPier, whatever
 * runs it, and starts it again. When it does not come up, `from` is installed again and started.
 */
export async function finishUpdate(options: { from: string; to: string; cliEntry: string }): Promise<number> {
  const { paths } = cliContext();
  const install = installInfo(options.cliEntry);
  const target = npmInstallOf(install);
  const { from, to } = options;
  const record = (ok: boolean, error?: string) => {
    try {
      writeUpdateResult(paths.updateResultFile, {
        from,
        to,
        ok,
        ...(error ? { error } : {}),
        at: new Date().toISOString(),
      });
    } catch {
      // Nobody to tell. What runs matters more than what is said about it.
    }
  };
  // The dashboard still hears that it restarts.
  await sleep(1000);
  let why: string;
  try {
    await stopGateway();
    const version = await startAndAsk(options.cliEntry);
    if (version === to) {
      record(true);
      if (!('reason' in target)) removeSetAside(target.modules);
      return 0;
    }
    why = `version ${version} answers instead of ${to}`;
  } catch (error) {
    why = `version ${to} did not start (${(error as Error).message})`;
  }
  try {
    if ('reason' in target) throw new Error(target.reason);
    await stopGateway().catch(() => {});
    await putBack(target, install.root, from, nodeRunner(install.nodePath, paths.dir, process.env));
    let version = await startAndAsk(installedEntry(install.root));
    if (version !== from) {
      // A client's `mcpier stdio` started the new one meanwhile.
      await stopGateway();
      version = await startAndAsk(installedEntry(install.root));
    }
    if (version !== from) throw new Error(`version ${version} answers`);
    record(false, `${why}. ${from} is back.`);
  } catch (error) {
    // Better any version than none.
    const running = await (async () => startAndAsk(installedEntry(install.root)))().catch(() => undefined);
    record(
      false,
      `${why}, and ${from} could not be put back (${(error as Error).message}). ${
        running ? `Version ${running} is running.` : 'MCPier is not running.'
      }`,
    );
  }
  return 1;
}

/** Starts MCPier, unless something else just did, and gives the version that answers. */
async function startAndAsk(cliEntry: string): Promise<string> {
  const { port } = await ensureGatewayRunning(cliEntry, NEW_VERSION_START_MS);
  // While all servers start, an answer can take longer than one question waits.
  for (let attempt = 0; attempt < 10; attempt++) {
    const probe = await probeHealth(port, 3000);
    if (probe.kind === 'mcpier') return probe.health.version;
    await sleep(500);
  }
  throw new Error('it does not answer');
}

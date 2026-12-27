import { getPlatform, installInfo } from '@mcpier/core';
import {
  CLIENT_LABELS,
  clientUnavailable,
  CONNECT_CLIENTS,
  mcpierCommand,
  PACKAGE_NAME,
  connectSnippet,
  connectSnippets,
  isConnectClient,
  mcpEndpointUrl,
  type ClientSnippet,
  type ConnectInputs,
  bridgeOverrides,
  withBridge,
} from '@mcpier/shared';
import { cliContext, resolvePort } from '../context.js';
import { checkProfileName, refuseUnknownProfile } from '../profile-check.js';
import { CliError } from '../errors.js';
import { printJson } from '../format.js';

function printSnippet(snippet: ClientSnippet): void {
  console.log(`${snippet.title} (${snippet.transport === 'stdio' ? 'stdio bridge' : 'HTTP endpoint'})`);
  console.log('');
  if (snippet.configLocations.length > 0) {
    console.log(snippet.configLocations.length === 1 ? 'Config file:' : 'Config file (one of):');
    for (const location of snippet.configLocations) console.log(`  ${location}`);
    console.log('');
  }
  console.log(snippet.format === 'shell' ? 'Run:' : 'Snippet:');
  console.log('');
  for (const line of snippet.snippet.split('\n')) console.log(`  ${line}`);
  console.log('');
  for (const step of snippet.steps) console.log(`- ${step}`);
  console.log('');
  console.log(
    snippet.client in CLIENT_LABELS
      ? `Paste this yourself, or let MCPier write it (it shows the change first and keeps a backup): mcpier apply ${snippet.client}`
      : 'Paste this yourself.',
  );
}

/** `mcpier connect [client]`: setup snippets with this machine's real paths and port. */
export async function connectCommand(
  client: string | undefined,
  options: { json?: boolean; cliEntry: string; profile?: string },
): Promise<number> {
  const { paths } = cliContext();
  const profile = checkProfileName(options.profile);
  // The bridge command depends on how MCPier runs (decision record D-090): node.exe and the
  // entry script, or npx when MCPier runs from npx's temporary cache.
  const install = installInfo(options.cliEntry);
  const port = await resolvePort(paths);
  const { system } = getPlatform();
  const inputs: ConnectInputs = {
    system,
    nodePath: install.nodePath,
    cliEntry: install.entry,
    port,
    ...withBridge(bridgeOverrides(process.env, paths.dir, port)),
    ...(profile ? { profile } : {}),
    ...(install.mode === 'npx' ? { launcher: mcpierCommand(install) } : {}),
  };
  const npxHint = () => {
    if (install.mode !== 'npx') return;
    console.log('');
    console.log(
      `MCPier is running through npx. For a stable command, install it: npm install -g ${PACKAGE_NAME}`,
    );
  };
  // Snippets work without a running gateway; when one runs, an unknown profile is caught here.
  if (profile) await refuseUnknownProfile(profile);

  if (client === undefined) {
    if (options.json) {
      printJson({ url: mcpEndpointUrl(inputs.port, profile), clients: connectSnippets(inputs) });
      return 0;
    }
    console.log('Clients MCPier has setup instructions for:');
    for (const snippet of connectSnippets(inputs)) {
      console.log(`  ${snippet.client.padEnd(16)}${snippet.title}`);
    }
    console.log('');
    console.log(
      `MCPier's endpoint${profile ? ` for the profile "${profile}"` : ''}: ${mcpEndpointUrl(inputs.port, profile)}`,
    );
    console.log(
      `Run "mcpier connect <client>${profile ? ` --profile ${profile}` : ''}" for the snippet, for example: mcpier connect ${system === 'linux' ? 'claude-code' : 'claude-desktop'}${profile ? ` --profile ${profile}` : ''}`,
    );
    npxHint();
    return 0;
  }

  if (!isConnectClient(client)) {
    throw new CliError(`Unknown client "${client}".`, {
      hint: `Use one of: ${CONNECT_CLIENTS.filter((id) => !clientUnavailable(id, system)).join(', ')}.`,
    });
  }
  const unavailable = clientUnavailable(client, system);
  if (unavailable) throw new CliError(unavailable);
  const snippet = connectSnippet(client, inputs);
  if (options.json) printJson(snippet);
  else {
    printSnippet(snippet);
    npxHint();
  }
  return 0;
}

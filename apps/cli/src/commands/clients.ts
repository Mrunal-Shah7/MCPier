// `mcpier clients`, `apply`, `import-client` and the history commands (Sprint 10, decision 18).
// Everything goes through the gateway, the only writer of config.json and of client files. Every
// write shows its preview first and asks in a terminal; without a terminal it needs --yes.
import {
  CLIENT_API_PATHS,
  CLIENT_IDS,
  clientUnavailable,
  isClientId,
  type ClientBackupsResponse,
  type ClientHistoryResponse,
  type ClientPlanPreview,
  type ClientsResponse,
  type ConfirmPlanResponse,
} from '@mcpier/shared';
import { ApiCallError, connectApi, type Api } from '../api.js';
import { CliError } from '../errors.js';
import { printJson, table } from '../format.js';
import { isInteractive, terminalPrompter, type Prompter } from '../prompt.js';
import { getPlatform } from '@mcpier/core';
import { systemWords } from '../context.js';

/** A line after an empty one. */
const gap = (line: string) => console.log(`\n${line}`);

export interface WriteOptions {
  json?: boolean;
  dryRun?: boolean;
  yes?: boolean;
}

function checkClient(client: string): string {
  if (!isClientId(client)) {
    throw new CliError(`Unknown client "${client}".`, {
      hint: `Use one of: ${CLIENT_IDS.filter((id) => !clientUnavailable(id, getPlatform().system)).join(', ')}.`,
    });
  }
  return client;
}

const STATE_LABELS = { set_up: 'set up', outdated: 'outdated', missing: 'missing' } as const;

export async function clientsList(options: { json?: boolean }): Promise<number> {
  const api = await connectApi();
  const response = await api.request<ClientsResponse>('GET', CLIENT_API_PATHS.list);
  if (options.json) {
    printJson(response);
    return 0;
  }
  const rows = response.clients.map((client) => {
    const state = client.unavailable
      ? 'not available on Linux'
      : client.state === 'not_found'
        ? 'not found'
        : client.state === 'unreadable'
          ? `unreadable (line ${client.parseError?.line}, column ${client.parseError?.column})`
          : client.state === 'guarded'
            ? 'not checked (test guard)'
            : client.blocked && client.entries.length === 0
              ? client.blocked
              : client.entries
                  .map(
                    (entry) =>
                      `${entry.name}: ${STATE_LABELS[entry.state]}${entry.reasons.length > 0 ? ` (${entry.reasons.join('; ')})` : ''}`,
                  )
                  .join(', ');
    return [client.client, state, client.file];
  });
  console.log(table(['CLIENT', 'MCPIER ENTRIES', 'FILE'], rows));
  return 0;
}

/** The preview as text: names only, plus MCPier's own entries in full. */
export function formatPreview(preview: ClientPlanPreview): string {
  const lines: string[] = [];
  const verb = { apply: 'Apply to', import: 'Import from', undo: 'Undo in', restore: 'Restore' }[
    preview.kind
  ];
  lines.push(
    `${verb} ${preview.label}: ${preview.file}${preview.createsFile ? ' (the file will be created)' : ''}`,
  );
  if (preview.servers) {
    lines.push('', 'Servers:');
    for (const server of preview.servers) {
      const parts = [
        server.error
          ? `cannot be imported: ${server.error}`
          : server.selected
            ? `into MCPier as "${server.name}"`
            : 'not imported',
        server.transport,
        server.action === 'remove' ? 'removed from the client' : 'kept in the client',
        ...(server.secrets ? [`secrets will be stored in ${systemWords().secrets}`] : []),
        ...(server.oauth ? ['OAuth detected'] : []),
        ...(server.ignored.length > 0 ? [`ignored: ${server.ignored.join(', ')}`] : []),
        ...(server.profiles.length > 0 ? [`profiles: ${server.profiles.join(', ')}`] : []),
        ...(server.workingFolder ? ["depends on the client's working folder"] : []),
      ];
      lines.push(`  ${server.key}: ${parts.join('; ')}`);
      for (const note of server.notes) lines.push(`    ${note}`);
    }
  }
  const list = (label: string, names: string[]) => {
    if (names.length > 0) lines.push(`${label}: ${names.join(', ')}`);
  };
  lines.push('');
  if (preview.nothingToDo) lines.push('Nothing to change: every MCPier entry is already set up.');
  list('Added', preview.added);
  list('Changed', preview.changed);
  list('Removed', preview.removed);
  list('Changed since; will be replaced', preview.replaced);
  const ours = Object.entries(preview.ours);
  if (ours.length > 0) {
    lines.push('', "MCPier's entries:");
    for (const [name, value] of ours) lines.push(`  "${name}": ${JSON.stringify(value)}`);
  }
  for (const note of preview.notes) lines.push('', note);
  lines.push('', `Then: ${preview.restart}`);
  return lines.join('\n');
}

/**
 * Confirms a write: --yes, or a question in a terminal; without a terminal it is refused. Undo
 * with entries changed since and Restore ask a second time.
 */
async function confirmed(
  preview: ClientPlanPreview,
  options: WriteOptions,
  prompter?: Prompter,
): Promise<boolean> {
  if (options.yes) return true;
  if (!prompter && !isInteractive()) {
    throw new CliError('Nothing was changed: confirming needs a terminal.', {
      hint: 'Run it in a terminal, or add --yes to confirm without a question.',
    });
  }
  const ask = prompter ?? terminalPrompter();
  if (!(await ask.confirm(`Write this change to ${preview.file}?`, false))) return false;
  if (preview.needsAcknowledge) {
    const question =
      preview.kind === 'restore'
        ? 'This replaces the whole file with the backup. Really restore it?'
        : `${preview.replaced.join(', ')} changed since and will be replaced. Go ahead?`;
    return ask.confirm(question, false);
  }
  return true;
}

/** Shows a plan, confirms it, and writes it. */
async function runPlan(
  api: Api,
  preview: ClientPlanPreview,
  options: WriteOptions,
  prompter?: Prompter,
): Promise<number> {
  if (options.dryRun || preview.nothingToDo) {
    if (options.json) printJson({ preview, written: false });
    else console.log(formatPreview(preview));
    return 0;
  }
  if (!options.json) console.log(formatPreview(preview), '\n');
  if (!(await confirmed(preview, options, prompter))) {
    if (!options.json) console.log('Nothing was changed.');
    return 1;
  }
  let done: ConfirmPlanResponse;
  try {
    done = await api.request<ConfirmPlanResponse>('POST', CLIENT_API_PATHS.confirm(preview.planId), {
      acknowledge: preview.needsAcknowledge,
    });
  } catch (error) {
    if (error instanceof ApiCallError && error.code === 'file_changed') {
      throw new CliError(error.message, { hint: 'Run the command again to see the new preview.' });
    }
    throw error;
  }
  if (options.json) {
    printJson({ preview, written: true, ...done });
    return 0;
  }
  console.log(`Done (change ${done.change.id}). ${done.restart}`);
  if (done.servers && done.servers.length > 0) console.log(`Added to MCPier: ${done.servers.join(', ')}.`);
  console.log(`To undo: mcpier clients undo ${done.change.id}`);
  return 0;
}

export async function applyCommand(
  client: string,
  options: WriteOptions & { profile?: string[]; entry?: string[] },
  prompter?: Prompter,
): Promise<number> {
  const name = checkClient(client);
  const api = await connectApi();
  const preview = await api.request<ClientPlanPreview>('POST', CLIENT_API_PATHS.applyPlan(name), {
    ...(options.profile?.length ? { profiles: options.profile } : {}),
    ...(options.entry?.length ? { entries: options.entry } : {}),
  });
  return runPlan(api, preview, options, prompter);
}

export async function importClientCommand(
  client: string,
  options: WriteOptions & { server?: string[]; remove?: string[]; removeAll?: boolean; profile?: string[] },
  prompter?: Prompter,
): Promise<number> {
  const name = checkClient(client);
  const api = await connectApi();
  let remove = options.remove ?? [];
  if (options.removeAll) {
    const status = (await api.request<ClientsResponse>('GET', CLIENT_API_PATHS.list)).clients.find(
      (entry) => entry.client === name,
    );
    const servers = options.server?.length ? options.server : (status?.servers ?? []);
    remove = [...new Set([...remove, ...servers])];
  }
  const preview = await api.request<ClientPlanPreview>('POST', CLIENT_API_PATHS.importPlan(name), {
    ...(options.server?.length ? { servers: options.server } : {}),
    ...(remove.length > 0 ? { remove } : {}),
    ...(options.profile?.length ? { profiles: options.profile } : {}),
  });
  return runPlan(api, preview, options, prompter);
}

export async function clientsHistory(
  client: string | undefined,
  options: { json?: boolean },
): Promise<number> {
  if (client !== undefined) checkClient(client);
  const api = await connectApi();
  const history = await api.request<ClientHistoryResponse>(
    'GET',
    client ? `${CLIENT_API_PATHS.history}?${new URLSearchParams({ client })}` : CLIENT_API_PATHS.history,
  );
  let backups: ClientBackupsResponse | undefined;
  if (client) backups = await api.request<ClientBackupsResponse>('GET', CLIENT_API_PATHS.backups(client));
  if (options.json) {
    printJson({ ...history, ...(backups ? { backups: backups.backups } : {}) });
    return 0;
  }
  if (history.changes.length === 0) console.log('MCPier has not changed any client config yet.');
  else {
    console.log(
      table(
        ['ID', 'TIME', 'CLIENT', 'KIND', 'ENTRIES'],
        history.changes.map((change) => [
          change.id,
          new Date(change.at).toLocaleString(),
          change.client,
          change.kind,
          [
            ...change.added.map((entry) => `+${entry}`),
            ...change.changed.map((entry) => `~${entry}`),
            ...change.removed.map((entry) => `-${entry}`),
          ].join(' '),
        ]),
      ),
    );
  }
  if (backups) {
    gap(`Backups of ${client} (newest first):`);
    for (const backup of backups.backups) console.log(`  ${backup.name}  ${backup.size} bytes`);
  }
  return 0;
}

export async function clientsUndo(
  changeId: string,
  options: WriteOptions,
  prompter?: Prompter,
): Promise<number> {
  const api = await connectApi();
  const preview = await api.request<ClientPlanPreview>('POST', CLIENT_API_PATHS.undoPlan(changeId));
  return runPlan(api, preview, options, prompter);
}

export async function clientsRestore(
  client: string,
  backup: string,
  options: WriteOptions,
  prompter?: Prompter,
): Promise<number> {
  const name = checkClient(client);
  const api = await connectApi();
  const preview = await api.request<ClientPlanPreview>('POST', CLIENT_API_PATHS.restorePlan(name, backup));
  return runPlan(api, preview, options, prompter);
}

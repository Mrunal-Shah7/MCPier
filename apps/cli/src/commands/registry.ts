// `mcpier registry search / show / add` and `mcpier server update` (Sprint 10, decision 18). The
// gateway reads the registry; adding goes through POST /api/servers like any server. A secret
// variable takes only `secret:<name>` (a plain value is refused without being echoed).
import {
  API_PATHS,
  REGISTRY_API_PATHS,
  REGISTRY_OPTION_KINDS,
  type RegistryOptionKind,
  type RegistryPrefillResponse,
  type RegistrySearchResponse,
  type RegistryServerResponse,
  type RegistryUpdatePlan,
  type RegistryVersionsResponse,
  type ServerResponse,
} from '@mcpier/shared';
import { connectApi } from '../api.js';
import { CliError } from '../errors.js';
import { printJson, shorten, table } from '../format.js';
import { isInteractive, terminalPrompter, type Prompter } from '../prompt.js';

/** A line after an empty one. */
const gap = (line: string) => console.log(`\n${line}`);

/** `KEY=value` pairs (repeatable `--var`). */
function parseVars(pairs: string[] = []): Record<string, string> {
  const values: Record<string, string> = {};
  for (const pair of pairs) {
    const at = pair.indexOf('=');
    if (at <= 0) throw new CliError(`--var needs KEY=value (got "${pair.split('=')[0]}").`);
    values[pair.slice(0, at)] = pair.slice(at + 1);
  }
  return values;
}

async function confirmed(question: string, yes: boolean | undefined, prompter?: Prompter): Promise<boolean> {
  if (yes) return true;
  if (!prompter && !isInteractive()) {
    throw new CliError('Nothing was changed: confirming needs a terminal.', {
      hint: 'Run it in a terminal, or add --yes to confirm without a question.',
    });
  }
  return (prompter ?? terminalPrompter()).confirm(question, false);
}

export async function registrySearch(
  query: string,
  options: { json?: boolean; cursor?: string; hidden?: boolean },
): Promise<number> {
  const api = await connectApi();
  const params = new URLSearchParams({ q: query, ...(options.cursor ? { cursor: options.cursor } : {}) });
  const answer = await api.request<RegistrySearchResponse>('GET', `${REGISTRY_API_PATHS.search}?${params}`);
  if (options.json) {
    printJson(answer);
    return 0;
  }
  if (answer.results.length === 0) console.log('Nothing in the MCP registry matches (it searches names).');
  else {
    console.log(
      table(
        ['NAME', 'VERSION', 'RUNS AS', 'DESCRIPTION'],
        answer.results.map((result) => [
          `${result.name}${result.official ? ' (official)' : ''}${result.status === 'deprecated' ? ' (deprecated)' : ''}`,
          result.version,
          result.kinds.join(', '),
          shorten(result.description, 50),
        ]),
      ),
    );
  }
  if (answer.hidden.length > 0) {
    if (options.hidden) {
      gap('Hidden (MCPier cannot run these):');
      for (const result of answer.hidden) console.log(`  ${result.name}: ${result.hidden}`);
    } else {
      gap(
        `${answer.hidden.length} more ${answer.hidden.length === 1 ? 'result is' : 'results are'} hidden: MCPier cannot run ${answer.hidden.length === 1 ? 'it' : 'them'} (Docker, NuGet, MCPB or the old SSE transport). --hidden lists them.`,
      );
    }
  }
  if (answer.nextCursor) gap(`More: mcpier registry search "${query}" --cursor ${answer.nextCursor}`);
  return 0;
}

export async function registryShow(
  name: string,
  options: { json?: boolean; version?: string },
): Promise<number> {
  const api = await connectApi();
  const params = new URLSearchParams({ name, ...(options.version ? { version: options.version } : {}) });
  const details = await api.request<RegistryServerResponse>('GET', `${REGISTRY_API_PATHS.server}?${params}`);
  const versions = await api.request<RegistryVersionsResponse>(
    'GET',
    `${REGISTRY_API_PATHS.versions}?${new URLSearchParams({ name })}`,
  );
  if (options.json) {
    printJson({ ...details, versions: versions.versions });
    return 0;
  }
  const server = details.server;
  console.log(
    `${server.title ?? server.name}  ${server.version}${server.status === 'deprecated' ? '  (deprecated)' : ''}`,
  );
  console.log(
    `${server.name}  (published by ${server.publisher}${server.official ? ', the maker of the product' : ''})`,
  );
  if (server.statusMessage) console.log(server.statusMessage);
  if (server.description) gap(server.description);
  if (details.websiteUrl) console.log(`Website:    ${details.websiteUrl}`);
  if (details.repositoryUrl) console.log(`Repository: ${details.repositoryUrl}`);
  for (const option of details.options) {
    gap(`${option.kind}${option.available ? '' : ' (not available here)'}: ${option.preview}`);
    if (option.unavailable) console.log(`  ${option.unavailable}`);
    for (const variable of option.variables) {
      const flags = [
        variable.required ? 'required' : 'optional',
        ...(variable.secret ? ['secret'] : []),
        ...(variable.default ? [`default ${variable.default}`] : []),
      ];
      console.log(
        `  --var ${variable.key}=…  (${variable.location}; ${flags.join(', ')})${variable.description ? `  ${shorten(variable.description, 60)}` : ''}`,
      );
    }
  }
  for (const hidden of details.hiddenOptions) gap(`${hidden.kind}: ${hidden.reason}`);
  gap(`Versions: ${versions.versions.map((entry) => entry.version).join(', ')}`);
  return 0;
}

export async function registryAdd(
  name: string,
  options: {
    version?: string;
    option?: string;
    as?: string;
    var?: string[];
    profile?: string[];
    yes?: boolean;
    json?: boolean;
  },
  prompter?: Prompter,
): Promise<number> {
  if (
    options.option !== undefined &&
    !(REGISTRY_OPTION_KINDS as readonly string[]).includes(options.option)
  ) {
    throw new CliError(`--option must be one of: ${REGISTRY_OPTION_KINDS.join(', ')}.`);
  }
  const api = await connectApi();
  const prefill = await api.request<RegistryPrefillResponse>('POST', REGISTRY_API_PATHS.prefill, {
    name,
    ...(options.version ? { version: options.version } : {}),
    ...(options.option ? { option: options.option as RegistryOptionKind } : {}),
    ...(options.as ? { as: options.as } : {}),
    values: parseVars(options.var),
  });
  if (prefill.missing.length > 0) {
    const keys = prefill.missing.map(
      (id) => prefill.option.variables.find((variable) => variable.id === id)?.key ?? id,
    );
    throw new CliError(
      `Missing required ${keys.length === 1 ? 'variable' : 'variables'}: ${keys.join(', ')}.`,
      {
        hint: `Give ${keys.length === 1 ? 'it' : 'each'} with --var ${keys[0]}=<value> (a secret as --var ${keys[0]}=secret:<name>, after: mcpier secret set <name>).`,
      },
    );
  }
  if (!options.json) console.log(prefill.notice, '\n');
  if (!(await confirmed(`Add "${String(prefill.entry.name)}"?`, options.yes, prompter))) {
    if (!options.json) console.log('Nothing was added.');
    return 1;
  }
  const added = await api.request<ServerResponse>('POST', API_PATHS.servers, {
    ...prefill.entry,
    ...(options.profile?.length ? { profiles: options.profile } : {}),
  });
  if (options.json) printJson({ server: added.server, registry: prefill.registry });
  else
    console.log(`Added ${added.server.name} (${prefill.registry.name} ${prefill.registry.version}, pinned).`);
  return 0;
}

export async function serverUpdate(
  name: string,
  options: { to?: string; var?: string[]; yes?: boolean; json?: boolean },
  prompter?: Prompter,
): Promise<number> {
  const api = await connectApi();
  const plan = await api.request<RegistryUpdatePlan>('POST', REGISTRY_API_PATHS.updatePlan(name), {
    ...(options.to ? { to: options.to } : {}),
  });
  const values = parseVars(options.var);
  if (!options.json) {
    console.log(`Update ${name}: ${plan.from} → ${plan.to}`);
    console.log(`  before: ${plan.before}`);
    console.log(`  after:  ${plan.after}`);
    if (plan.added.length > 0)
      console.log(
        `  new variables: ${plan.added.map((variable) => `${variable.key}${variable.required ? ' (required)' : ''}`).join(', ')}`,
      );
    if (plan.removed.length > 0)
      console.log(`  no longer used: ${plan.removed.map((variable) => variable.key).join(', ')}`);
    console.log('');
  }
  const ids = Object.keys(values).map(
    (key) => plan.inputs.find((variable) => variable.key === key)?.id ?? key,
  );
  const stillMissing = plan.required.filter((id) => !ids.includes(id));
  if (stillMissing.length > 0) {
    const keys = stillMissing.map((id) => plan.inputs.find((variable) => variable.id === id)?.key ?? id);
    throw new CliError(`Version ${plan.to} needs: ${keys.join(', ')}.`, {
      hint: `Give it with --var ${keys[0]}=<value>.`,
    });
  }
  if (!(await confirmed(`Update ${name} to ${plan.to} (it restarts)?`, options.yes, prompter))) {
    if (!options.json) console.log('Nothing was changed.');
    return 1;
  }
  const done = await api.request<ServerResponse>('POST', REGISTRY_API_PATHS.update(name), {
    to: plan.to,
    values: Object.fromEntries(
      Object.entries(values).map(([key, value]) => [
        plan.inputs.find((variable) => variable.key === key)?.id ?? key,
        value,
      ]),
    ),
  });
  if (options.json) printJson({ plan, server: done.server });
  else console.log(`Updated ${name} to ${plan.to}; it is restarting.`);
  return 0;
}

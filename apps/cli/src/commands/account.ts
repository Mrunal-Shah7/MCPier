// `mcpier server account list | add | remove | default` and `mcpier profile accounts`: a server's
// other accounts (its own credentials are the "default" account). An account sets its own values
// for some env variables (stdio) or headers (http); a secret only as `KEY=secret:<name>` (store it
// first with `mcpier secret set <name>`), so a value never lands in the shell's history.
import {
  ACCOUNT_API_PATHS,
  PROFILE_PATHS,
  type AccountListResponse,
  type ProfileAccountRule,
  type ProfileResponse,
} from '@mcpier/shared';
import { connectApi } from '../api.js';
import { CliError } from '../errors.js';
import { printJson, table } from '../format.js';

/** `KEY=value` pairs (repeatable `--env` or `--header`). */
function pairs(list: string[] = [], option: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const pair of list) {
    const at = pair.indexOf('=');
    if (at <= 0) throw new CliError(`${option} needs KEY=value (got "${pair.split('=')[0]}").`);
    values[pair.slice(0, at)] = pair.slice(at + 1);
  }
  return values;
}

function print(answer: AccountListResponse): void {
  console.log(
    table(
      ['ACCOUNT', 'LABEL', 'STATUS', 'SETS'],
      answer.accounts.map((account) => [
        `${account.name}${account.default ? ' (default)' : ''}`,
        account.label ?? '-',
        account.status.state === 'stopped' && account.name !== 'default'
          ? 'starts on first use'
          : account.status.state,
        account.overrides.join(', ') || (account.name === 'default' ? "the server's own" : '-'),
      ]),
    ),
  );
}

export async function accountList(server: string, options: { json?: boolean }): Promise<number> {
  const api = await connectApi();
  const answer = await api.request<AccountListResponse>('GET', ACCOUNT_API_PATHS.list(server));
  if (options.json) printJson(answer);
  else print(answer);
  return 0;
}

export async function accountAdd(
  server: string,
  account: string,
  options: { label?: string; env?: string[]; header?: string[]; json?: boolean },
): Promise<number> {
  const api = await connectApi();
  const env = pairs(options.env, '--env');
  const headers = pairs(options.header, '--header');
  const answer = await api.request<AccountListResponse>('POST', ACCOUNT_API_PATHS.list(server), {
    name: account,
    ...(options.label ? { label: options.label } : {}),
    ...(Object.keys(env).length > 0 ? { env } : {}),
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
  });
  if (options.json) {
    printJson(answer);
    return 0;
  }
  const oauth = answer.accounts.some((entry) => entry.oauth);
  console.log(`Added the account ${account} to ${server}. It connects the first time a call uses it.`);
  if (oauth) console.log(`Sign it in with: mcpier auth login ${server} --account ${account}`);
  console.log(`Clients choose it with "account": "${account}" in call_tool.`);
  return 0;
}

export async function accountRemove(server: string, account: string): Promise<number> {
  const api = await connectApi();
  await api.request<AccountListResponse>('DELETE', ACCOUNT_API_PATHS.account(server, account));
  console.log(`Removed the account ${account} from ${server} (and its sign-in, if it had one).`);
  return 0;
}

export async function accountDefault(server: string, account: string): Promise<number> {
  const api = await connectApi();
  await api.request<AccountListResponse>('PUT', ACCOUNT_API_PATHS.defaultAccount(server), { account });
  console.log(`Calls to ${server} that name no account now use ${account}.`);
  return 0;
}

/** `mcpier profile accounts <profile> <server> [--default <a>] [--only <a>]… [--clear]` */
export async function profileAccounts(
  profile: string,
  server: string,
  options: { default?: string; only?: string[]; clear?: boolean },
): Promise<number> {
  if (!options.clear && options.default === undefined && !options.only?.length) {
    throw new CliError('Give --default <account>, --only <account> (repeatable), or --clear.');
  }
  const api = await connectApi();
  const { profile: current } = await api.request<ProfileResponse>('GET', PROFILE_PATHS.one(profile));
  const accounts: Record<string, ProfileAccountRule> = { ...(current.accounts ?? {}) };
  if (options.clear) delete accounts[server];
  else {
    accounts[server] = {
      ...(options.default !== undefined ? { default: options.default } : {}),
      ...(options.only?.length ? { only: options.only } : {}),
    };
  }
  await api.request<ProfileResponse>('PUT', PROFILE_PATHS.one(profile), {
    ...(current.description ? { description: current.description } : {}),
    servers: current.servers,
    accounts,
  });
  if (options.clear) console.log(`The profile ${profile} uses ${server}'s own default account again.`);
  else {
    const parts = [
      options.default ? `uses ${options.default} by default` : '',
      options.only?.length ? `may use only ${options.only.join(', ')}` : '',
    ].filter(Boolean);
    console.log(`Through the profile ${profile}, ${server} ${parts.join(' and ')}.`);
  }
  return 0;
}

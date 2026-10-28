import {
  DEFAULT_PROFILE,
  PROFILE_PATHS,
  type ProfileInfo,
  type ProfileListResponse,
  type ProfileRemovedResponse,
  type ProfileResponse,
} from '@mcpier/shared';
import { connectApi } from '../api.js';
import { CliError } from '../errors.js';
import { printJson, shorten, table } from '../format.js';

/** A time in local time, to the minute: 2026-10-24 09:41. */
function when(iso: string | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** `mcpier profile list`: the default profile first, then the named ones. */
export async function profileList(options: { json?: boolean }): Promise<number> {
  const api = await connectApi();
  const { profiles } = await api.request<ProfileListResponse>('GET', PROFILE_PATHS.list);
  if (options.json) {
    printJson({ profiles });
    return 0;
  }
  console.log(
    table(
      ['NAME', 'SERVERS', 'TOOLS', 'LAST CALL', 'ENDPOINT', 'DESCRIPTION'],
      profiles.map((profile) => [
        profile.builtIn ? `${profile.name} (built in)` : profile.name,
        profile.builtIn ? 'all' : String(profile.servers.length),
        String(profile.enabledTools),
        when(profile.lastCallAt),
        profile.endpoint,
        shorten(profile.description, 40),
      ]),
    ),
  );
  if (profiles.length === 1) {
    console.log('');
    console.log('No profiles yet. Create one with: mcpier profile add <name> --server <server>');
  }
  return 0;
}

function printProfile(profile: ProfileInfo): void {
  console.log(`${profile.name}${profile.builtIn ? ' (built in: every enabled server)' : ''}`);
  if (profile.description) console.log(`  ${profile.description}`);
  console.log(`  Endpoint:  ${profile.endpoint}`);
  console.log(
    `  Servers:   ${profile.servers.length > 0 ? profile.servers.join(', ') : '(none yet: mcpier profile add-server <profile> <server>)'}`,
  );
  console.log(`  Tools:     ${profile.enabledTools} enabled`);
  if (profile.lastCallAt) console.log(`  Last call: ${when(profile.lastCallAt)}`);
}

/** `mcpier profile show <name>` (also `default`). */
export async function profileShow(name: string, options: { json?: boolean }): Promise<number> {
  const api = await connectApi();
  const { profile } = await api.request<ProfileResponse>('GET', PROFILE_PATHS.one(name));
  if (options.json) printJson({ profile });
  else printProfile(profile);
  return 0;
}

/** `mcpier profile add <name> [--server <s>]… [--description <d>]` */
export async function profileAdd(
  name: string,
  options: { server?: string[]; description?: string; json?: boolean },
): Promise<number> {
  const api = await connectApi();
  const { profile } = await api.request<ProfileResponse>('POST', PROFILE_PATHS.list, {
    name,
    ...(options.description !== undefined ? { description: options.description } : {}),
    servers: options.server ?? [],
  });
  if (options.json) {
    printJson({ profile });
    return 0;
  }
  console.log(`Added profile ${name}.`);
  console.log(`Point a client at ${profile.endpoint}, or run: mcpier connect <client> --profile ${name}`);
  return 0;
}

/** `mcpier profile remove <name>`: clients configured with its URL stop working. */
export async function profileRemove(name: string, options: { json?: boolean }): Promise<number> {
  const api = await connectApi();
  const result = await api.request<ProfileRemovedResponse>('DELETE', PROFILE_PATHS.one(name));
  if (options.json) printJson(result);
  else console.log(`Removed profile ${name}. Clients configured with its URL now get "no profile" errors.`);
  return 0;
}

/** `mcpier profile add-server|remove-server <profile> <server>` */
export async function profileServer(
  action: 'add' | 'remove',
  name: string,
  server: string,
  options: { json?: boolean },
): Promise<number> {
  if (name === DEFAULT_PROFILE) {
    throw new CliError('The default profile is built in (every enabled server) and cannot be changed.', {
      hint: 'Create a profile of your own: mcpier profile add <name> --server <server>',
    });
  }
  const api = await connectApi();
  const current = (await api.request<ProfileResponse>('GET', PROFILE_PATHS.one(name))).profile;
  const servers =
    action === 'add'
      ? [...current.servers.filter((entry) => entry !== server), server]
      : current.servers.filter((entry) => entry !== server);
  const unchanged = action === 'remove' && servers.length === current.servers.length;
  const { profile } = await api.request<ProfileResponse>('PUT', PROFILE_PATHS.one(name), {
    ...(current.description !== undefined ? { description: current.description } : {}),
    servers,
  });
  if (options.json) printJson({ profile });
  else if (unchanged) console.log(`${server} was not in profile ${name}; nothing changed.`);
  else
    console.log(
      `${action === 'add' ? 'Added' : 'Removed'} ${server} ${action === 'add' ? 'to' : 'from'} profile ${name}.`,
    );
  return 0;
}

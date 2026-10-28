// `mcpier sessions` (Sprint 9): the browsers signed in to the dashboard, and signing them out.
import { SESSION_API_PATHS, type SessionListResponse, type SessionRevokeResponse } from '@mcpier/shared';
import { connectApi } from '../api.js';
import { CliError } from '../errors.js';
import { table } from '../format.js';

const when = (iso: string) => iso.replace('T', ' ').replace(/\.\d+Z$/, 'Z');

export async function sessionsList(options: { json?: boolean }): Promise<number> {
  const api = await connectApi();
  const { sessions } = await api.request<SessionListResponse>('GET', SESSION_API_PATHS.list);
  if (options.json) {
    console.log(JSON.stringify({ sessions }, null, 2));
    return 0;
  }
  if (sessions.length === 0) {
    console.log('No browser is signed in. Sign one in with: mcpier open');
    return 0;
  }
  console.log(
    table(
      ['ID', 'BROWSER', 'HOST', 'SIGNED IN', 'LAST USED', 'EXPIRES'],
      sessions.map((session) => [
        session.id,
        session.label,
        session.host,
        when(session.createdAt),
        when(session.lastUsedAt),
        when(session.expiresAt),
      ]),
    ),
  );
  return 0;
}

export async function sessionsRevoke(
  id: string | undefined,
  options: { all?: boolean; json?: boolean },
): Promise<number> {
  if (options.all && id !== undefined) throw new CliError('Give either a session id or --all, not both.');
  if (!options.all && id === undefined) {
    throw new CliError('Give the id of the browser to sign out, or --all.', {
      hint: 'See the ids with: mcpier sessions list',
    });
  }
  const api = await connectApi();
  const { revoked } = options.all
    ? await api.request<SessionRevokeResponse>('POST', SESSION_API_PATHS.revokeOthers)
    : await api.request<SessionRevokeResponse>('DELETE', SESSION_API_PATHS.session(id!));
  if (options.json) {
    console.log(JSON.stringify({ revoked }, null, 2));
    return 0;
  }
  console.log(
    revoked.length === 0
      ? 'No browser was signed in.'
      : `Signed out ${revoked.length === 1 ? '1 browser' : `${revoked.length} browsers`}: ${revoked.join(', ')}.`,
  );
  return 0;
}

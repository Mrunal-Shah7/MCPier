// Query keys, the queries the pages share, and how live events change their data.
import { QueryClient, useQuery, type QueryClient as Client } from '@tanstack/react-query';
import {
  APPROVAL_API_PATHS,
  API_PATHS,
  AUTH_API_PATHS,
  DASHBOARD_API_PATHS,
  type ApprovalListResponse,
  type AuthStatusResponse,
  type ConnectResponse,
  type GatewayEvent,
  type MetaTextsResponse,
  type SecretListResponse,
  type ServerDetailResponse,
  type ServerListResponse,
  type ServerStatusInfo,
  type SettingsResponse,
  type StatusResponse,
  type ToolListResponse,
} from '@mcpier/shared';
import { api, ApiError } from './api';
import { refreshUsageThrottled } from './usage';

export const queryKeys = {
  status: ['status'] as const,
  servers: ['servers'] as const,
  server: (name: string) => ['server', name] as const,
  tools: ['tools'] as const,
  secrets: ['secrets'] as const,
  settings: ['settings'] as const,
  connect: ['connect'] as const,
  profiles: ['profiles'] as const,
  /** A server's own sign-in, or one of its accounts'. */
  auth: (name: string, account?: string) =>
    account ? (['auth', name, account] as const) : (['auth', name] as const),
  sessions: ['sessions'] as const,
  approvals: ['approvals'] as const,
  /** What changed in a server's tools (change 029). */
  changes: (name: string) => ['changes', name] as const,
  skills: (server: string) => ['skills', server] as const,
  /** The owner's own (change 034). */
  ownSkills: ['own-skills'] as const,
  /** With the file's digest: a changed file is another one, and is read again. */
  skillFile: (server: string, skill: string, file: string, digest: string) =>
    ['skill-file', server, skill, file, digest] as const,
  /** What MCPier's own tools tell the model (change 033). */
  metaTexts: ['meta-texts'] as const,
};

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Retry only a dropped connection (twice). An answer from the gateway, a 401 above
        // all, is shown as it is: retrying would not change it.
        retry: (count, error) => error instanceof ApiError && error.code === 'network' && count < 2,
        refetchOnWindowFocus: false,
        // Live events keep the data current; no polling.
        staleTime: 30_000,
      },
      mutations: { retry: false },
    },
  });
}

export const useApprovals = () =>
  useQuery({
    queryKey: queryKeys.approvals,
    queryFn: () => api.get<ApprovalListResponse>(APPROVAL_API_PATHS.list),
  });
export const useStatus = () =>
  useQuery({ queryKey: queryKeys.status, queryFn: () => api.get<StatusResponse>(API_PATHS.status) });
export const useServers = () =>
  useQuery({ queryKey: queryKeys.servers, queryFn: () => api.get<ServerListResponse>(API_PATHS.servers) });
export const useServer = (name: string) =>
  useQuery({
    queryKey: queryKeys.server(name),
    queryFn: () => api.get<ServerDetailResponse>(API_PATHS.server(name)),
  });
export const useTools = () =>
  useQuery({ queryKey: queryKeys.tools, queryFn: () => api.get<ToolListResponse>(API_PATHS.tools) });
export const useSecrets = () =>
  useQuery({ queryKey: queryKeys.secrets, queryFn: () => api.get<SecretListResponse>(API_PATHS.secrets) });
export const useSettings = () =>
  useQuery({
    queryKey: queryKeys.settings,
    queryFn: () => api.get<SettingsResponse>(DASHBOARD_API_PATHS.settings),
  });
export const useMetaTexts = () =>
  useQuery({
    queryKey: queryKeys.metaTexts,
    queryFn: () => api.get<MetaTextsResponse>(DASHBOARD_API_PATHS.metaTexts),
  });
export const useConnect = (profile?: string) =>
  useQuery({
    queryKey: [...queryKeys.connect, profile ?? ''],
    queryFn: () =>
      api.get<ConnectResponse>(
        profile
          ? `${DASHBOARD_API_PATHS.connect}?${new URLSearchParams({ profile })}`
          : DASHBOARD_API_PATHS.connect,
      ),
  });

/** One OAuth server's sign-in (no values). Kept current by `auth_status` events. */
export const useAuthStatus = (name: string, enabled = true) =>
  useQuery({
    queryKey: queryKeys.auth(name),
    queryFn: () => api.get<AuthStatusResponse>(AUTH_API_PATHS.status(name)),
    enabled,
  });

/** How long a server that just told its status has been ready (it became so at `since`). */
const uptimeOf = (status: ServerStatusInfo): number | undefined =>
  status.state === 'ready'
    ? Math.max(0, Math.round((Date.now() - Date.parse(status.since)) / 1000))
    : undefined;

/**
 * Applies one live event to the cached data. Status and tool counts are written in place (no
 * request); structural changes invalidate the queries that depend on them, which refetch
 * only if a page is showing them.
 */
export function applyEvent(client: Client, event: GatewayEvent): void {
  switch (event.type) {
    case 'snapshot': {
      client.setQueryData(queryKeys.status, event.data.status);
      client.setQueryData<ServerListResponse>(queryKeys.servers, { servers: event.data.servers });
      return;
    }
    case 'server_status': {
      const { name, status, protocolVersion } = event.data;
      client.setQueryData<ServerListResponse>(queryKeys.servers, (old) =>
        old
          ? {
              servers: old.servers.map((server) =>
                server.name === name
                  ? {
                      ...server,
                      status,
                      ...(protocolVersion ? { protocolVersion } : {}),
                      uptimeSeconds: uptimeOf(status),
                    }
                  : server,
              ),
            }
          : old,
      );
      client.setQueryData<ServerDetailResponse>(queryKeys.server(name), (old) =>
        old
          ? {
              ...old,
              server: {
                ...old.server,
                status,
                ...(protocolVersion ? { protocolVersion } : {}),
                uptimeSeconds: uptimeOf(status),
              },
            }
          : old,
      );
      // Availability of that server's tools follows its status.
      void client.invalidateQueries({ queryKey: queryKeys.tools });
      void client.invalidateQueries({ queryKey: queryKeys.status });
      return;
    }
    case 'server_tools': {
      const { name, tools } = event.data;
      client.setQueryData<ServerListResponse>(queryKeys.servers, (old) =>
        old
          ? { servers: old.servers.map((server) => (server.name === name ? { ...server, tools } : server)) }
          : old,
      );
      void client.invalidateQueries({ queryKey: queryKeys.server(name) });
      void client.invalidateQueries({ queryKey: queryKeys.tools });
      return;
    }
    case 'server_added':
    case 'server_edited':
    case 'server_removed': {
      void client.invalidateQueries({ queryKey: queryKeys.servers });
      void client.invalidateQueries({ queryKey: queryKeys.server(event.data.name) });
      void client.invalidateQueries({ queryKey: queryKeys.changes(event.data.name) });
      void client.invalidateQueries({ queryKey: queryKeys.skills(event.data.name) });
      // Whether clients have one of the owner's follows its server.
      void client.invalidateQueries({ queryKey: queryKeys.ownSkills });
      void client.invalidateQueries({ queryKey: queryKeys.tools });
      void client.invalidateQueries({ queryKey: queryKeys.secrets });
      void client.invalidateQueries({ queryKey: queryKeys.status });
      // call_tool's text and inputs follow whether a server has several accounts, load_skill the skills.
      void client.invalidateQueries({ queryKey: queryKeys.metaTexts });
      // Enabled tool counts and server lists of the profiles change with the servers.
      void client.invalidateQueries({ queryKey: queryKeys.profiles });
      return;
    }
    case 'settings_changed': {
      void client.invalidateQueries({ queryKey: queryKeys.settings });
      void client.invalidateQueries({ queryKey: queryKeys.metaTexts });
      void client.invalidateQueries({ queryKey: queryKeys.connect });
      // The firewall setting decides which warnings about changed tools show.
      void client.invalidateQueries({ queryKey: queryKeys.servers });
      void client.invalidateQueries({ queryKey: ['server'] });
      void client.invalidateQueries({ queryKey: ['changes'] });
      void client.invalidateQueries({ queryKey: ['skills'] });
      void client.invalidateQueries({ queryKey: queryKeys.ownSkills });
      return;
    }
    case 'own_skills_changed': {
      void client.invalidateQueries({ queryKey: queryKeys.ownSkills });
      void client.invalidateQueries({ queryKey: ['skills'] });
      void client.invalidateQueries({ queryKey: queryKeys.metaTexts });
      return;
    }
    case 'config_problem': {
      const problem = event.data.problem;
      client.setQueryData<StatusResponse>(queryKeys.status, (old) => {
        if (!old) return old;
        const { configProblem: _previous, ...rest } = old;
        return problem ? { ...rest, configProblem: problem } : rest;
      });
      return;
    }
    case 'config_warnings': {
      const warnings = event.data.warnings;
      client.setQueryData<StatusResponse>(queryKeys.status, (old) => {
        if (!old) return old;
        const { configWarnings: _previous, ...rest } = old;
        return warnings ? { ...rest, configWarnings: warnings } : rest;
      });
      return;
    }
    case 'profiles_changed': {
      // Profile cards, the server chips, the pickers and the snippets all follow.
      void client.invalidateQueries({ queryKey: queryKeys.profiles });
      void client.invalidateQueries({ queryKey: queryKeys.servers });
      void client.invalidateQueries({ queryKey: ['server'] });
      void client.invalidateQueries({ queryKey: queryKeys.connect });
      void client.invalidateQueries({ queryKey: queryKeys.ownSkills });
      return;
    }
    case 'update_status': {
      client.setQueryData(['update'], event.data);
      return;
    }
    case 'secrets_changed': {
      void client.invalidateQueries({ queryKey: queryKeys.secrets });
      return;
    }
    case 'auth_status': {
      // An account's sign-in is its own; the server's Accounts panel shows its new state.
      client.setQueryData<AuthStatusResponse>(queryKeys.auth(event.data.server, event.data.account), {
        status: event.data,
      });
      if (event.data.account)
        void client.invalidateQueries({ queryKey: queryKeys.server(event.data.server) });
      return;
    }
    case 'call_recorded': {
      // The Call log page inserts the call itself; the stats and searches it shows refetch (only
      // while shown). A search's follow-up may have changed with this call.
      void client.invalidateQueries({ queryKey: ['call-stats'] });
      void client.invalidateQueries({ queryKey: ['searches'] });
      // Charts and rails that count calls refetch at most once every 5 seconds.
      refreshUsageThrottled(client);
      return;
    }
    case 'clients_changed': {
      // A client's file changed (here, from the CLI, or another tab): every client view refetches.
      void client.invalidateQueries({ queryKey: ['clients'] });
      return;
    }
    case 'registry_updates': {
      void client.invalidateQueries({ queryKey: ['registry', 'updates'] });
      void client.invalidateQueries({ queryKey: queryKeys.servers });
      return;
    }
    case 'approvals_changed': {
      // The pending list (prompts on every page) and Settings → Approvals refetch.
      void client.invalidateQueries({ queryKey: queryKeys.approvals });
      return;
    }
    case 'sessions_changed': {
      // The list on Settings refetches; a page whose own session went is signed out by its stream.
      void client.invalidateQueries({ queryKey: queryKeys.sessions });
      return;
    }
  }
}

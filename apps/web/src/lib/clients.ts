// The Clients page's data (Sprint 10): every client's state, the history and backups, and plans
// (Apply, Import, Undo, Restore) that are previewed, then confirmed. The gateway reads and writes
// the files; the dashboard only shows names, paths and MCPier's own entries.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CLIENT_API_PATHS,
  type ApplyPlanRequest,
  type ClientBackupsResponse,
  type ClientHistoryResponse,
  type ClientPlanPreview,
  type ClientsResponse,
  type ConfirmPlanResponse,
  type ImportPlanRequest,
} from '@mcpier/shared';
import { api, ApiError } from './api';
import { queryKeys } from './queries';

export const clientKeys = {
  list: ['clients'] as const,
  history: ['clients', 'history'] as const,
  backups: (client: string) => ['clients', 'backups', client] as const,
};

export const useClients = () =>
  useQuery({ queryKey: clientKeys.list, queryFn: () => api.get<ClientsResponse>(CLIENT_API_PATHS.list) });

export const useClientHistory = () =>
  useQuery({
    queryKey: clientKeys.history,
    queryFn: () => api.get<ClientHistoryResponse>(CLIENT_API_PATHS.history),
  });

export const useClientBackups = (client: string, enabled = true) =>
  useQuery({
    queryKey: clientKeys.backups(client),
    queryFn: () => api.get<ClientBackupsResponse>(CLIENT_API_PATHS.backups(client)),
    enabled,
  });

export const planApply = (client: string, request: ApplyPlanRequest) =>
  api.post<ClientPlanPreview>(CLIENT_API_PATHS.applyPlan(client), request);
export const planImport = (client: string, request: ImportPlanRequest) =>
  api.post<ClientPlanPreview>(CLIENT_API_PATHS.importPlan(client), request);
export const planUndo = (changeId: string) =>
  api.post<ClientPlanPreview>(CLIENT_API_PATHS.undoPlan(changeId), {});
export const planRestore = (client: string, backup: string) =>
  api.post<ClientPlanPreview>(CLIENT_API_PATHS.restorePlan(client, backup), {});

/** A refused confirm because the file changed carries a fresh preview. */
export class FileChangedError extends Error {
  constructor(
    message: string,
    readonly preview: ClientPlanPreview,
  ) {
    super(message);
    this.name = 'FileChangedError';
  }
}

/** Confirms a plan; a changed file becomes a `FileChangedError` with the new preview. */
export async function confirmPlan(
  preview: ClientPlanPreview,
  acknowledge = false,
): Promise<ConfirmPlanResponse> {
  const response = await fetch(CLIENT_API_PATHS.confirm(preview.planId), {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'x-mcpier-client': 'dashboard' },
    body: JSON.stringify({ acknowledge }),
  });
  const body = (await response.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string };
    preview?: ClientPlanPreview;
  } & Partial<ConfirmPlanResponse>;
  if (response.ok) return body as ConfirmPlanResponse;
  if (body.error?.code === 'file_changed' && body.preview) {
    throw new FileChangedError(body.error.message ?? 'The file changed since the preview.', body.preview);
  }
  throw new ApiError(
    body.error?.message ?? `MCPier answered HTTP ${response.status}.`,
    response.status,
    (body.error?.code as never) ?? 'unknown',
  );
}

/** Confirming a plan, then refreshing every client view. */
export function useConfirmPlan() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ preview, acknowledge }: { preview: ClientPlanPreview; acknowledge?: boolean }) =>
      confirmPlan(preview, acknowledge),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: clientKeys.list });
      void client.invalidateQueries({ queryKey: ['clients', 'history'] });
      void client.invalidateQueries({ queryKey: ['clients', 'backups'] });
      void client.invalidateQueries({ queryKey: queryKeys.servers });
      void client.invalidateQueries({ queryKey: queryKeys.secrets });
      void client.invalidateQueries({ queryKey: queryKeys.profiles });
    },
  });
}

export const ENTRY_STATE_LABELS = { set_up: 'Set up', outdated: 'Outdated', missing: 'Missing' } as const;
export const ENTRY_STATE_TONES = { set_up: 'ok', outdated: 'warn', missing: 'off' } as const;

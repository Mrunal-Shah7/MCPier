// What changed in a server's tools, skills and instructions since the owner last looked (change 029).
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  API_PATHS,
  CHANGES_API_PATHS,
  type MarkSeenResponse,
  type ServerChangesResponse,
  type ServerResponse,
} from '@mcpier/shared';
import { api, describeError } from './api';
import { queryKeys } from './queries';
import { useToast } from '@/components/toaster';

export const useServerChanges = (name: string) =>
  useQuery({
    queryKey: queryKeys.changes(name),
    queryFn: () => api.get<ServerChangesResponse>(CHANGES_API_PATHS.list(name)),
  });

/** The list, the tab's count and the drawer's notice all follow. */
function refetch(client: QueryClient, name: string): void {
  void client.invalidateQueries({ queryKey: queryKeys.changes(name) });
  void client.invalidateQueries({ queryKey: queryKeys.server(name) });
  void client.invalidateQueries({ queryKey: queryKeys.servers });
}

/** Marks the list as it is on screen: a tool that changed again since then stays listed. */
export function useMarkSeen(name: string) {
  const client = useQueryClient();
  const { notify } = useToast();
  return useMutation({
    mutationFn: (revision: number) => api.post<MarkSeenResponse>(CHANGES_API_PATHS.seen(name), { revision }),
    onSuccess: ({ left }) => {
      refetch(client, name);
      if (left > 0)
        notify('info', `${left} ${left === 1 ? 'entry' : 'entries'} changed again while you were looking.`);
    },
    onError: (error) => notify('error', 'Could not mark the changes as seen', describeError(error).message),
  });
}

/** Turns the drawer's notice about a server on or off. Absent from the config means on. */
export function useNotifyChanges(name: string) {
  const client = useQueryClient();
  const { notify } = useToast();
  return useMutation({
    mutationFn: (on: boolean) =>
      api.patch<ServerResponse>(API_PATHS.server(name), { notifyChanges: on ? null : false }),
    onSuccess: () => refetch(client, name),
    onError: (error) => notify('error', 'Could not change the notices', describeError(error).message),
  });
}

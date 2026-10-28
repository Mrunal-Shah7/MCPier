// The update notice in the dashboard (Sprint 8): the gateway checks the registry (the dashboard's
// CSP stays as it is); the page reads the state, asks for a check, and dismisses a version.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UPDATE_PATHS, type UpdateStatus } from '@mcpier/shared';
import { api } from './api';

export const updateKey = ['update'] as const;

export const useUpdateStatus = () =>
  useQuery({ queryKey: updateKey, queryFn: () => api.get<UpdateStatus>(UPDATE_PATHS.status) });

export function useCheckForUpdate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<UpdateStatus>(UPDATE_PATHS.check),
    onSuccess: (status) => client.setQueryData(updateKey, status),
  });
}

export function useDismissUpdate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (version: string) => api.post<UpdateStatus>(UPDATE_PATHS.dismiss, { version }),
    onSuccess: (status) => client.setQueryData(updateKey, status),
  });
}

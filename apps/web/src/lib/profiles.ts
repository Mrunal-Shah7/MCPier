// Profiles in the dashboard (Sprint 8): the queries, the changes, and the picker every page
// with a profile filter shares. A profile is a name, a description and a list of servers; the
// built-in default profile (every enabled server) is listed first and never changed.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type ProfileAccountRule,
  PROFILE_PATHS,
  type ProfileInfo,
  type ProfileListResponse,
  type ProfileRemovedResponse,
  type ProfileResponse,
} from '@mcpier/shared';
import { api } from './api';
import { queryKeys } from './queries';

export const useProfiles = () =>
  useQuery({
    queryKey: queryKeys.profiles,
    queryFn: () => api.get<ProfileListResponse>(PROFILE_PATHS.list),
  });

/** The named profiles only (the default one is built in). */
export function namedProfiles(list: ProfileListResponse | undefined): ProfileInfo[] {
  return list?.profiles.filter((profile) => !profile.builtIn) ?? [];
}

/** Whether any named profile exists: the profile filters only appear then. */
export function useHasNamedProfiles(): boolean {
  return namedProfiles(useProfiles().data).length > 0;
}

export interface ProfileDraft {
  name: string;
  description: string;
  servers: string[];
  /** By server: its default account in this profile, and the only accounts it may use. */
  accounts?: Record<string, ProfileAccountRule>;
}

function refresh(client: ReturnType<typeof useQueryClient>) {
  void client.invalidateQueries({ queryKey: queryKeys.profiles });
  void client.invalidateQueries({ queryKey: queryKeys.servers });
  void client.invalidateQueries({ queryKey: ['server'] });
}

export function useSaveProfile(editing: string | undefined) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (draft: ProfileDraft) => {
      // Rules only for servers the profile lists, and only ones that say something. Sent only when
      // the profile has rules or was given some (left out, the gateway keeps what it has).
      const accounts =
        draft.accounts === undefined
          ? undefined
          : Object.fromEntries(
              Object.entries(draft.accounts).filter(
                ([server, rule]) => draft.servers.includes(server) && (rule.default || rule.only?.length),
              ),
            );
      const body = {
        ...(draft.description.trim() ? { description: draft.description.trim() } : {}),
        servers: draft.servers,
        ...(accounts ? { accounts } : {}),
      };
      return editing
        ? api.put<ProfileResponse>(PROFILE_PATHS.one(editing), body)
        : api.post<ProfileResponse>(PROFILE_PATHS.list, { name: draft.name, ...body });
    },
    onSuccess: () => refresh(client),
  });
}

export function useDeleteProfile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api.delete<ProfileRemovedResponse>(PROFILE_PATHS.one(name)),
    onSuccess: () => refresh(client),
  });
}

/**
 * Adds a server to, or takes it out of, several profiles (the server page's edit action): one
 * replace per profile that changes.
 */
export function useSetServerProfiles(server: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ profiles, wanted }: { profiles: ProfileInfo[]; wanted: string[] }) => {
      for (const profile of profiles) {
        const has = profile.servers.includes(server);
        const want = wanted.includes(profile.name);
        if (has === want) continue;
        await api.put<ProfileResponse>(PROFILE_PATHS.one(profile.name), {
          ...(profile.description ? { description: profile.description } : {}),
          servers: want ? [...profile.servers, server] : profile.servers.filter((name) => name !== server),
        });
      }
    },
    onSettled: () => refresh(client),
  });
}

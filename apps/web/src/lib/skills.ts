// The skills and instructions a server sends (change 028): the list, one file's text, and the switches.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  OWN_SKILLS,
  OWN_SKILLS_API_PATHS,
  SKILLS_API_PATHS,
  type ServerSkillsResponse,
  type SkillFileResponse,
  type SkillSwitchRequest,
} from '@mcpier/shared';
import { api, describeError } from './api';
import { queryKeys } from './queries';
import { useToast } from '@/components/toaster';

export const useServerSkills = (server: string) =>
  useQuery({
    queryKey: queryKeys.skills(server),
    queryFn: () => api.get<ServerSkillsResponse>(SKILLS_API_PATHS.list(server)),
  });

/** One file, read from the server when it is opened. */
export const useSkillFile = (server: string, skill: string, file: string, digest: string) => {
  const client = useQueryClient();
  return useQuery({
    queryKey: queryKeys.skillFile(server, skill, file, digest),
    queryFn: async () => {
      const read = await api.get<SkillFileResponse>(
        server === OWN_SKILLS
          ? OWN_SKILLS_API_PATHS.file(skill, file)
          : SKILLS_API_PATHS.file(server, skill, file),
      );
      // Reading it may have switched the skill off.
      if (read.warning) void client.invalidateQueries({ queryKey: queryKeys.skills(server) });
      return read;
    },
    retry: false,
    // The server may have changed it since: never from an earlier look.
    gcTime: 0,
  });
};

/** Switches one skill, or everything of a server, on or off. */
export function useSkillSwitch(server: string) {
  const client = useQueryClient();
  const { notify } = useToast();
  return useMutation({
    mutationFn: (request: SkillSwitchRequest) =>
      api.patch<ServerSkillsResponse>(SKILLS_API_PATHS.list(server), request),
    onSuccess: (list) => {
      client.setQueryData(queryKeys.skills(server), list);
      void client.invalidateQueries({ queryKey: queryKeys.server(server) });
      void client.invalidateQueries({ queryKey: queryKeys.servers });
      void client.invalidateQueries({ queryKey: queryKeys.changes(server) });
      void client.invalidateQueries({ queryKey: queryKeys.metaTexts });
    },
    onError: (error) => notify('error', 'Could not change the switch', describeError(error).message),
  });
}

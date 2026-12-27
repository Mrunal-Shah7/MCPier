// The owner's own skills (change 034): the list, adding one after a look, and changing one that is there.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  OWN_SKILLS_API_PATHS,
  type OwnSkillInfo,
  type OwnSkillsResponse,
  type SkillChangeRequest,
  type SkillCheckResponse,
  type SkillPreviewRequest,
  type SkillPreviewResponse,
  type SkillSaveRequest,
} from '@mcpier/shared';
import { api, describeError } from './api';
import { queryKeys } from './queries';
import { useToast } from '@/components/toaster';

export const useOwnSkills = () =>
  useQuery({
    queryKey: queryKeys.ownSkills,
    queryFn: () => api.get<OwnSkillsResponse>(OWN_SKILLS_API_PATHS.list),
  });

/** After any change: the list, what a server's tab says of names that are taken, and the texts. */
function useRefresh() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: queryKeys.ownSkills });
    void client.invalidateQueries({ queryKey: ['skills'] });
    void client.invalidateQueries({ queryKey: queryKeys.metaTexts });
  };
}

export const useSkillPreview = () =>
  useMutation({
    mutationFn: (request: SkillPreviewRequest) =>
      api.post<SkillPreviewResponse>(OWN_SKILLS_API_PATHS.preview, request),
  });

export function useSaveSkill() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (request: SkillSaveRequest) => api.post<OwnSkillInfo>(OWN_SKILLS_API_PATHS.list, request),
    onSuccess: refresh,
  });
}

export function useChangeSkill(name: string) {
  const refresh = useRefresh();
  const { notify } = useToast();
  return useMutation({
    mutationFn: (request: SkillChangeRequest) =>
      api.patch<OwnSkillInfo>(OWN_SKILLS_API_PATHS.one(name), request),
    onSuccess: refresh,
    onError: (error) => notify('error', `Could not change ${name}`, describeError(error).message),
  });
}

export function useRemoveSkill() {
  const refresh = useRefresh();
  const { notify } = useToast();
  return useMutation({
    mutationFn: (name: string) => api.delete<{ removed: string }>(OWN_SKILLS_API_PATHS.one(name)),
    onSuccess: ({ removed }) => {
      refresh();
      notify('success', `Removed ${removed}`);
    },
    onError: (error) => notify('error', 'Could not remove the skill', describeError(error).message),
  });
}

export function useCheckSkills() {
  const refresh = useRefresh();
  const { notify } = useToast();
  return useMutation({
    mutationFn: () => api.post<SkillCheckResponse>(OWN_SKILLS_API_PATHS.check, {}),
    onSuccess: ({ skills, problems }) => {
      refresh();
      const newer = skills.filter((skill) => skill.newer).length;
      if (problems.length > 0)
        notify(
          'error',
          'Not every skill could be looked up',
          problems.map(({ name, reason }) => `${name}: ${reason}`).join(' '),
        );
      else
        notify(
          'success',
          newer === 0
            ? 'Your skills from GitHub are up to date'
            : `${newer} ${newer === 1 ? 'skill has' : 'skills have'} a newer version`,
        );
    },
    onError: (error) => notify('error', 'Could not look for newer versions', describeError(error).message),
  });
}

/** What a file picker gives, as the API takes it. A folder's files keep their path in it. */
export const readFiles = (list: readonly File[]): Promise<{ path: string; data: string }[]> =>
  Promise.all(
    list.map(
      (file) =>
        new Promise<{ path: string; data: string }>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () =>
            // `data:text/markdown;base64,…`; an empty file has nothing after the comma.
            resolve({
              path: file.webkitRelativePath || file.name,
              data: String(reader.result).split(',')[1] ?? '',
            });
          reader.onerror = () => reject(new Error(`${file.name} could not be read.`));
          reader.readAsDataURL(file);
        }),
    ),
  );

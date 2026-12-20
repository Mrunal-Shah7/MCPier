// The Servers page as a table or a grid (`settings.serversView`), stored by the gateway like the
// theme so it holds across visits and browsers. The pick shows at once; saving happens after.
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DASHBOARD_API_PATHS, type ServersView, type SettingsUpdateResponse } from '@mcpier/shared';
import { api } from '@/lib/api';
import { queryKeys, useSettings } from '@/lib/queries';
import { useToast } from '@/components/toaster';

export function useServersView(): [ServersView, (next: ServersView) => void] {
  const saved = useSettings().data?.settings.serversView;
  const [picked, setPicked] = useState<ServersView | undefined>();
  const client = useQueryClient();
  const { notify } = useToast();
  const save = useMutation({
    mutationFn: (serversView: ServersView) =>
      api.patch<SettingsUpdateResponse>(DASHBOARD_API_PATHS.settings, { serversView }),
    onSuccess: () => void client.invalidateQueries({ queryKey: queryKeys.settings }),
    onError: () =>
      notify('error', 'Could not save the view', 'It applies in this tab until the page reloads.'),
  });
  const view = picked ?? saved ?? 'list';
  return [
    view,
    (next) => {
      if (next === view) return;
      setPicked(next);
      save.mutate(next);
    },
  ];
}

// The header's Refresh (change 013): refetches every list and number the dashboard is showing,
// for when the live stream has dropped or the user wants to be sure.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCwIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/toaster';

export function RefreshButton() {
  const client = useQueryClient();
  const { notify } = useToast();
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    setBusy(true);
    try {
      await client.refetchQueries({ type: 'active' });
      const failed = client
        .getQueryCache()
        .findAll({ type: 'active' })
        .some((query) => query.state.status === 'error');
      if (failed) notify('error', 'Some data could not be refreshed');
      else notify('success', 'Data refreshed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label="Refresh data"
      title="Refresh data"
      disabled={busy}
      onClick={() => void refresh()}
    >
      <RefreshCwIcon aria-hidden="true" className={cn('size-[18px]', busy && 'animate-spin')} />
    </Button>
  );
}

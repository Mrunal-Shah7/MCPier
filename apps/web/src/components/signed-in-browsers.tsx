import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SESSION_API_PATHS, type SessionListResponse, type SessionRevokeResponse } from '@mcpier/shared';
import { api, describeError } from '@/lib/api';
import { queryKeys } from '@/lib/queries';
import { formatRelative, formatTime, LoadingRows } from '@/components/common';
import { InfoTip, Panel, PanelBody, PanelHeader } from '@/components/kit';
import { ToneBadge } from '@/components/status-badge';
import { SignInLinkDialog } from '@/components/sign-in-link-dialog';
import { useToast } from '@/components/toaster';
import { Button } from '@/components/ui/button';

/**
 * Settings → Signed-in browsers (Sprint 9): each browser signed in through `mcpier open`,
 * `mcpier start` or Sign in another browser (change 023), with its own Sign out, and "Sign out all
 * other browsers". Signing out this
 * browser shows the signed-out page (the gateway answers 401 from then on).
 */
export function SignedInBrowsers() {
  const client = useQueryClient();
  const { notify } = useToast();
  const list = useQuery({
    queryKey: queryKeys.sessions,
    queryFn: () => api.get<SessionListResponse>(SESSION_API_PATHS.list),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.delete<SessionRevokeResponse>(SESSION_API_PATHS.session(id)),
    onSuccess: (_answer, id) => {
      if (list.data?.sessions.find((session) => session.id === id)?.current) window.location.assign('/');
      else void client.invalidateQueries({ queryKey: queryKeys.sessions });
    },
    onError: (error) => notify('error', describeError(error).message),
  });
  const others = useMutation({
    mutationFn: () => api.post<SessionRevokeResponse>(SESSION_API_PATHS.revokeOthers),
    onSuccess: (answer) => {
      notify(
        'success',
        answer.revoked.length === 0
          ? 'No other browser was signed in.'
          : `Signed out ${answer.revoked.length === 1 ? '1 browser' : `${answer.revoked.length} browsers`}.`,
      );
      void client.invalidateQueries({ queryKey: queryKeys.sessions });
    },
    onError: (error) => notify('error', describeError(error).message),
  });
  const sessions = list.data?.sessions ?? [];
  const otherCount = sessions.filter((session) => !session.current).length;
  return (
    <Panel aria-label="Signed-in browsers">
      <PanelHeader
        title="Signed-in browsers"
        actions={
          <InfoTip label="About signed-in browsers">
            Each browser stays signed in for 30 days after it was last used. To sign in another browser or a
            private window, use Sign in another browser below, or run: mcpier open
          </InfoTip>
        }
      />
      <PanelBody className="space-y-3 text-sm">
        {list.isPending ? <LoadingRows rows={2} label="Loading the signed-in browsers" /> : null}
        {list.error ? (
          <p className="text-muted-foreground m-0">
            The signed-in browsers cannot be listed here. In a terminal:{' '}
            <code className="font-mono">mcpier sessions list</code>
          </p>
        ) : null}
        {list.data && sessions.length === 0 ? (
          <p className="text-muted-foreground m-0">No browser is signed in.</p>
        ) : null}
        <ul className="m-0 list-none space-y-2 p-0">
          {sessions.map((session) => (
            <li
              key={session.id}
              data-session={session.id}
              className="flex flex-wrap items-start gap-x-3 gap-y-1 rounded-lg border px-3 py-2"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{session.label}</span>
                  {session.current ? <ToneBadge tone="ok">This browser</ToneBadge> : null}
                </div>
                <div className="text-muted-foreground text-xs wrap-anywhere">
                  <span className="font-mono">{session.host}</span> · signed in{' '}
                  {formatTime(session.createdAt)} · last used {formatRelative(session.lastUsedAt)} · expires{' '}
                  {formatTime(session.expiresAt)}
                </div>
              </div>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                aria-label={`Sign out ${session.label}${session.current ? ' (this browser)' : ''}`}
                disabled={revoke.isPending}
                onClick={() => revoke.mutate(session.id)}
              >
                Sign out
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <SignInLinkDialog />
          {otherCount > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={others.isPending}
              onClick={() => others.mutate()}
            >
              Sign out all other browsers
            </Button>
          ) : null}
        </div>
      </PanelBody>
    </Panel>
  );
}

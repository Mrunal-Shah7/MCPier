// Calls waiting for the user's OK, on every page: from clients that cannot ask in the chat, and
// from scripts. Each card names the client, the tool and its arguments (redacted by the gateway),
// with Deny, Always approve and Approve. Colour is kept for status: only "destructive" has a tone.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { APPROVAL_API_PATHS, type ApprovalDecision, type PendingApproval } from '@mcpier/shared';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { queryKeys, useApprovals } from '@/lib/queries';
import { ToneBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { ErrorMessage } from '@/components/common';

export function ApprovalCard({ approval, className }: { approval: PendingApproval; className?: string }) {
  const client = useQueryClient();
  const decide = useMutation({
    mutationFn: (decision: ApprovalDecision) =>
      api.post(APPROVAL_API_PATHS.decide(approval.id), { decision }),
    onSettled: () => void client.invalidateQueries({ queryKey: queryKeys.approvals }),
  });
  const toolName = approval.tool.slice(approval.server.length + 2) || approval.tool;
  const who = approval.client.name ?? 'A client';
  // Named when the server has more than one; the line then wraps, so it is never cut off.
  const account = approval.account ? ` (account ${approval.account})` : '';
  return (
    <section
      aria-label={`Approve ${approval.server} / ${toolName}${account}`}
      className={cn(
        'motion-enter bg-panel w-[min(26rem,calc(100vw-2rem))] rounded-xl border p-4 shadow-lg',
        className,
      )}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-faint m-0 text-xs">
            {who}
            {approval.profile ? ` · profile ${approval.profile}` : ''} wants to run
          </p>
          <p
            className={cn(
              'm-0 mt-0.5 font-mono text-[13px] font-semibold',
              account ? 'wrap-anywhere' : 'truncate',
            )}
          >
            {approval.server} / {toolName}
            {account}
          </p>
        </div>
        {approval.destructive ? <ToneBadge tone="warn">Destructive</ToneBadge> : null}
      </div>
      {approval.description ? (
        <p className="text-muted-foreground m-0 mt-2 text-xs">{approval.description}</p>
      ) : null}
      {approval.arguments !== '{}' ? (
        <pre
          aria-label="Arguments"
          className="bg-panel-2 mt-2 max-h-40 overflow-auto rounded-md p-2 font-mono text-[11.5px] leading-snug"
        >
          {approval.arguments}
        </pre>
      ) : null}
      {decide.error ? <ErrorMessage error={decide.error} title="Could not answer" /> : null}
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={decide.isPending}
          onClick={() => decide.mutate('deny')}
        >
          Deny
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={decide.isPending}
          onClick={() => decide.mutate('always')}
        >
          Always approve
        </Button>
        <Button type="button" size="sm" disabled={decide.isPending} onClick={() => decide.mutate('approve')}>
          Approve
        </Button>
      </div>
    </section>
  );
}

/** The pending approvals, oldest at the bottom, fixed to the corner of every page. */
export function ApprovalPrompts() {
  const approvals = useApprovals();
  const pending = approvals.data?.pending ?? [];
  if (pending.length === 0) return null;
  return (
    <div
      role="region"
      aria-label="Approvals needed"
      aria-live="polite"
      className="fixed right-4 bottom-4 z-50 flex max-h-[calc(100vh-2rem)] flex-col-reverse gap-2 overflow-y-auto"
    >
      {pending.map((approval) => (
        <ApprovalCard key={approval.id} approval={approval} />
      ))}
    </div>
  );
}

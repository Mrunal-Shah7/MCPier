// The header's bell and its drawer (change 013): everything waiting for the user in one place —
// tool approvals, sign-ins, servers that are not running, changed tools, config problems, an available
// update — and the gateway's state. It replaces the header's pills; the page banners and the floating
// approval cards stay. Everything here reads the same live queries as the rest of the dashboard.
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Dialog as DialogPrimitive } from '@animate-ui/react/primitives/radix-ui';
import { BellIcon, XIcon } from 'lucide-react';
import { changesNotice, type ServerSummary, type StatusResponse } from '@mcpier/shared';
import { useApprovals, useServers } from '@/lib/queries';
import { useDismissUpdate, useUpdateStatus } from '@/lib/update';
import { useStreamState } from '@/lib/live';
import { cn } from '@/lib/utils';
import { ApprovalCard } from '@/components/approval-prompts';
import { ServerTile } from '@/components/server-tile';
import { UpdateButton, useUpdatedNotice } from '@/components/update';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="border-b px-5 py-4 last:border-b-0">
      <h3 className="text-faint m-0 mb-3 text-xs font-semibold tracking-[0.2px] uppercase">{title}</h3>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}

function ServerLine({ server, note, close }: { server: ServerSummary; note: string; close: () => void }) {
  return (
    <div className="flex items-center gap-3">
      <ServerTile name={server.name} icon={server.icon} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="m-0 flex items-center gap-2 truncate text-[13px] font-[590]">
          {server.name}
          <StatusBadge state={server.status.state} />
        </p>
        <p className="text-faint m-0 truncate text-xs" title={note}>
          {note}
        </p>
      </div>
      <Button asChild variant="outline" size="sm">
        <Link to={`/servers/${encodeURIComponent(server.name)}`} onClick={close}>
          Open server
        </Link>
      </Button>
    </div>
  );
}

/** What a server changed: the whole sentence, which wraps. */
function ChangesLine({ server, close }: { server: ServerSummary; close: () => void }) {
  return (
    <div className="flex items-center gap-3">
      <ServerTile name={server.name} icon={server.icon} size="sm" />
      <p className="wrap-anywhere m-0 min-w-0 flex-1 text-[13px]">
        {changesNotice(server.name, server.changes!)}
      </p>
      <Button asChild variant="outline" size="sm">
        <Link
          to={`/servers/${encodeURIComponent(server.name)}?tab=changes`}
          aria-label={`See changes of ${server.name}`}
          onClick={close}
        >
          See changes
        </Link>
      </Button>
    </div>
  );
}

/** What the drawer lists, and how many items wait (sections 1 to 5 of the spec). */
function useNotifications(status: StatusResponse) {
  const approvals = useApprovals().data?.pending ?? [];
  const servers = useServers().data?.servers ?? [];
  const update = useUpdateStatus().data;
  const signIn = servers.filter((server) => server.status.state === 'needs_auth');
  const failing = servers.filter((server) => ['crashed', 'error'].includes(server.status.state));
  const changed = servers.filter((server) => server.changes && !server.changes.silenced);
  const config = [status.configProblem, status.configWarnings].filter((item) => item !== undefined);
  const showUpdate = Boolean(update?.notice && update.latest);
  const waiting =
    approvals.length + signIn.length + failing.length + changed.length + config.length + (showUpdate ? 1 : 0);
  return { approvals, signIn, failing, changed, update: showUpdate ? update : undefined, waiting };
}

export function Notifications({ status }: { status: StatusResponse }) {
  const [open, setOpen] = useState(false);
  const { approvals, signIn, failing, changed, update, waiting } = useNotifications(status);
  const dismiss = useDismissUpdate();
  useUpdatedNotice();
  const stream = useStreamState();
  const close = () => setOpen(false);
  const ready = status.servers.byStatus.ready ?? 0;
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="relative"
          aria-label={waiting > 0 ? `Notifications, ${waiting} waiting` : 'Notifications'}
          title="Notifications"
        >
          <BellIcon aria-hidden="true" className="size-[18px]" />
          {waiting > 0 ? (
            <span
              aria-hidden="true"
              data-testid="notifications-dot"
              className="bg-tone-bad ring-background absolute top-1 right-1 size-2 rounded-full ring-2"
            />
          ) : null}
        </Button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay data-slot="sheet-overlay" className="fixed inset-0 z-50 bg-[#14162f]/30" />
        <DialogPrimitive.Content
          data-slot="sheet-content"
          data-side="right"
          aria-describedby={undefined}
          className="bg-background fixed inset-y-0 right-0 z-50 flex w-[420px] max-w-full flex-col border-l shadow-xl max-sm:w-full"
        >
          <div className="flex h-[60px] shrink-0 items-center justify-between border-b px-5">
            <DialogPrimitive.Title className="m-0 text-base font-semibold">
              Notifications
            </DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Close notifications">
                <XIcon aria-hidden="true" className="size-4" />
              </Button>
            </DialogPrimitive.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {waiting === 0 ? (
              <p className="text-muted-foreground m-0 border-b px-5 py-6 text-sm">
                Nothing needs your attention.
              </p>
            ) : null}
            {approvals.length > 0 ? (
              <Section title="Approvals">
                {approvals.map((approval) => (
                  <ApprovalCard key={approval.id} approval={approval} className="w-full shadow-none" />
                ))}
              </Section>
            ) : null}
            {signIn.length > 0 ? (
              <Section title="Need sign-in">
                {signIn.map((server) => (
                  <ServerLine key={server.name} server={server} note="Sign-in needed" close={close} />
                ))}
              </Section>
            ) : null}
            {failing.length > 0 ? (
              <Section title="Not running">
                {failing.map((server) => (
                  <ServerLine
                    key={server.name}
                    server={server}
                    note={server.status.detailMessage ?? server.status.detail ?? 'Not running'}
                    close={close}
                  />
                ))}
              </Section>
            ) : null}
            {changed.length > 0 ? (
              <Section title="Changes">
                {changed.map((server) => (
                  <ChangesLine key={server.name} server={server} close={close} />
                ))}
              </Section>
            ) : null}
            {status.configProblem || status.configWarnings ? (
              <Section title="Configuration">
                {status.configProblem ? (
                  <ConfigLine
                    title="config.json has problems"
                    lines={status.configProblem.problems}
                    close={close}
                  />
                ) : null}
                {status.configWarnings ? (
                  <ConfigLine
                    title="config.json has parts MCPier ignores"
                    lines={status.configWarnings.problems}
                    close={close}
                  />
                ) : null}
              </Section>
            ) : null}
            {update?.latest ? (
              <Section title="Update">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="m-0 text-[13px] font-[590]">MCPier {update.latest} is available</p>
                    {update.install?.possible ? null : (
                      <code className="text-muted-foreground mt-1 block font-mono text-xs break-all">
                        {update.command}
                      </code>
                    )}
                  </div>
                  <UpdateButton update={update} />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={dismiss.isPending}
                    aria-label={`Dismiss the notice for ${update.latest}`}
                    onClick={() => dismiss.mutate(update.latest!)}
                  >
                    Dismiss
                  </Button>
                </div>
              </Section>
            ) : null}
            <Section title="Gateway">
              <p className="m-0 flex items-center justify-between text-[13px]">
                <span>
                  {ready} of {status.servers.configured} servers ready
                </span>
                <span
                  className={cn(
                    'text-xs font-medium',
                    stream === 'open' ? 'text-tone-ok-text' : 'text-tone-warn-text',
                  )}
                >
                  {stream === 'open' ? 'Live' : stream === 'reconnecting' ? 'Reconnecting' : 'Offline'}
                </span>
              </p>
            </Section>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function ConfigLine({ title, lines, close }: { title: string; lines: string[]; close: () => void }) {
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <p className="m-0 text-[13px] font-[590]">{title}</p>
        <ul className="text-muted-foreground mt-1 list-none p-0 font-mono text-xs wrap-anywhere">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
      <Button asChild variant="outline" size="sm">
        <Link to="/settings" onClick={close}>
          Open settings
        </Link>
      </Button>
    </div>
  );
}

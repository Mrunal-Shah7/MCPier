// One server in the Servers page's grid: tile, name, status, description, transport, tools
// enabled and the 7-day calls, with the same actions menu as the table's rows.
import { Link } from 'react-router';
import { GlobeIcon, TerminalIcon } from 'lucide-react';
import type { ServerSummary } from '@mcpier/shared';
import { cn } from '@/lib/utils';
import { Sparkline } from '@/components/charts';
import { ServerActionsMenu } from '@/components/server-actions-menu';
import { ServerTile } from '@/components/server-tile';
import { StatusBadge } from '@/components/status-badge';

export function ServerCard({
  server,
  weekly,
  flash,
}: {
  server: ServerSummary;
  /** Calls per day over the last 7 days. */
  weekly: number[];
  /** True once, when the server was just added. */
  flash?: boolean;
}) {
  const total = weekly.reduce((sum, value) => sum + value, 0);
  return (
    <article
      data-server={server.name}
      aria-label={server.name}
      className={cn(
        'bg-card shadow-card flex min-w-0 flex-col gap-3 rounded-[13px] border p-5',
        flash && 'motion-flash',
      )}
    >
      <div className="flex items-start gap-3">
        <ServerTile name={server.name} icon={server.icon} size="lg" />
        <div className="min-w-0 flex-1">
          <Link
            to={`/servers/${encodeURIComponent(server.name)}`}
            className="text-foreground hover:text-brand-text block truncate text-[15px] font-[600] tracking-[-0.3px]"
          >
            {server.name}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <StatusBadge state={server.status.state} />
            {!server.enabled ? <span className="text-faint text-xs">disabled</span> : null}
          </div>
        </div>
        <ServerActionsMenu server={server} />
      </div>
      <p
        className={cn('m-0 line-clamp-2 min-h-[2lh] text-[13px]', !server.description && 'text-faint')}
        title={server.description}
      >
        {server.description ?? 'No description'}
      </p>
      <div className="text-muted-foreground flex items-center gap-3 border-t pt-3 text-xs">
        <span className="flex items-center gap-1.5 uppercase">
          {server.transport === 'stdio' ? (
            <TerminalIcon aria-hidden="true" className="text-faint size-[15px]" />
          ) : (
            <GlobeIcon aria-hidden="true" className="text-faint size-[15px]" />
          )}
          {server.transport}
        </span>
        <span className="tabular-nums">
          {server.tools.total > 0
            ? `${server.tools.enabled} of ${server.tools.total} tools enabled`
            : 'No tools yet'}
        </span>
        <span className="ml-auto flex items-center gap-2">
          <Sparkline
            values={weekly}
            label={`${server.name} calls per day, last 7 days`}
            tone={server.status.state === 'ready' ? undefined : 'off'}
            width={64}
            height={20}
          />
          <span className="tabular-nums" title="Calls in the last 7 days">
            {total.toLocaleString()}
          </span>
        </span>
      </div>
    </article>
  );
}

import { Link, useSearchParams } from 'react-router';
import { PlusIcon } from 'lucide-react';
import { type ServerSummary } from '@mcpier/shared';
import { useServers } from '@/lib/queries';
import { useSignIn } from '@/lib/oauth';
import { useServerAction, commandNotFound } from '@/lib/server-actions';
import { STATUS_TONE, TONE_EDGE } from '@/lib/palette';
import { formatDurationMs, formatTokens, useRecentCalls, useUsage } from '@/lib/usage';
import { cn } from '@/lib/utils';
import { useNewKeys } from '@/lib/motion';
import { EmptyState, ErrorMessage, formatDuration, LoadingRows } from '@/components/common';
import { Sparkline } from '@/components/charts';
import {
  EmptyLine,
  PageTitle,
  Panel,
  PanelHeader,
  PanelBody,
  RailGrid,
  Segmented,
  Stack,
} from '@/components/kit';
import { ServerActionsMenu } from '@/components/server-actions-menu';
import { ServerTile } from '@/components/server-tile';
import { CardChip, OutcomeBadge, StatusBadge, TransportChip } from '@/components/status-badge';
import { UpdateBadge } from '@/components/registry';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToolName } from '@/components/tool-name';

type Filter = 'all' | 'ready' | 'attention' | 'stopped';

/** A server the user should look at: signed out, failing, or enabled but stopped. */
export function needsAttention(server: ServerSummary): boolean {
  const state = server.status.state;
  return (
    state === 'needs_auth' ||
    state === 'error' ||
    state === 'crashed' ||
    (server.enabled && state === 'stopped')
  );
}

const readable = (server: ServerSummary) => server.status.detailMessage ?? server.status.detail;

/** What went wrong, as a short phrase, so the row reads "notion needs you to sign in". */
function problemOf(server: ServerSummary): string {
  switch (server.status.state) {
    case 'needs_auth':
      return 'needs you to sign in before its tools appear';
    case 'crashed':
      return 'crashed and stopped';
    case 'error':
      return commandNotFound(server.status.detail ?? '')
        ? 'could not start: its command was not found'
        : 'could not start';
    default:
      return 'is enabled but stopped';
  }
}

/** One problem with its fix beside it: sign in, start, or edit and restart. */
function AttentionRow({ server, fresh }: { server: ServerSummary; fresh: boolean }) {
  const signIn = useSignIn(server.name, undefined);
  const action = useServerAction();
  const state = server.status.state;
  const detail = readable(server);
  const href = `/servers/${encodeURIComponent(server.name)}`;
  return (
    <li
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-3 last:border-b-0',
        fresh && 'motion-enter',
      )}
    >
      <ServerTile name={server.name} icon={server.icon} size="sm" />
      <div className="min-w-0 flex-1 basis-60">
        <div className="text-sm">
          <Link to={href} className="font-semibold hover:underline">
            {server.name}
          </Link>{' '}
          <span className="text-muted-foreground">{problemOf(server)}</span>
        </div>
        {detail ? (
          <div className="text-faint truncate text-xs" title={detail}>
            {detail}
          </div>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {state === 'needs_auth' ? (
          <Button size="sm" onClick={signIn.begin}>
            Sign in to {server.name}
          </Button>
        ) : state === 'stopped' ? (
          <Button
            size="sm"
            variant="outline"
            aria-label={`Start ${server.name}`}
            onClick={() => action.mutate({ name: server.name, action: 'start' })}
          >
            Start
          </Button>
        ) : (
          <>
            <Button size="sm" variant="outline" asChild>
              <Link to={`${href}/edit`} aria-label={`Edit ${server.name}`}>
                Edit
              </Link>
            </Button>
            {state === 'error' && commandNotFound(server.status.detail ?? '') ? null : (
              <Button
                size="sm"
                variant="outline"
                aria-label={`Restart ${server.name}`}
                onClick={() => action.mutate({ name: server.name, action: 'restart' })}
              >
                Restart
              </Button>
            )}
          </>
        )}
      </div>
    </li>
  );
}

/** Problems first, above the list, each with its fix. Hidden when nothing is wrong. */
function AttentionPanel({ servers }: { servers: ServerSummary[] }) {
  const fresh = useNewKeys(servers.map((server) => server.name));
  if (servers.length === 0) return null;
  return (
    <Panel aria-labelledby="attention-title" className="border-tone-warn/40 mb-4">
      <PanelHeader
        id="attention-title"
        title={`${servers.length} ${servers.length === 1 ? 'server needs' : 'servers need'} your attention`}
      />
      <ul className="m-0 list-none p-0">
        {servers.map((server) => (
          <AttentionRow key={server.name} server={server} fresh={fresh.has(server.name)} />
        ))}
      </ul>
    </Panel>
  );
}

function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div>
      <div className="text-faint text-xs">{label}</div>
      <div className={cn('text-xl font-semibold tabular-nums', className)}>{value}</div>
    </div>
  );
}

function Rail({ servers }: { servers: ServerSummary[] }) {
  const day = useUsage({ range: '24h' });
  const recent = useRecentCalls();
  const newCalls = useNewKeys(recent.data?.calls.map((call) => call.id) ?? []);
  const byName = new Map(servers.map((server) => [server.name, server]));
  return (
    <Stack>
      <Panel aria-labelledby="day-title">
        <PanelHeader
          id="day-title"
          title="Last 24 hours"
          actions={
            <Link to="/usage" className="text-faint text-xs hover:underline">
              Usage →
            </Link>
          }
        />
        <PanelBody className="grid grid-cols-2 gap-3">
          <Stat label="Calls" value={day.data ? day.data.totals.calls.toLocaleString() : '—'} />
          <Stat
            label="Errors"
            value={day.data ? day.data.totals.errors.toLocaleString() : '—'}
            className={day.data && day.data.totals.errors > 0 ? 'text-tone-bad-text' : undefined}
          />
          <Stat label="Median" value={formatDurationMs(day.data?.totals.p50Ms)} />
          <Stat label="Est. tokens" value={formatTokens(day.data?.totals.tokens)} />
        </PanelBody>
      </Panel>
      <Panel aria-labelledby="recent-title">
        <PanelHeader
          id="recent-title"
          title="Recent calls"
          actions={
            <Link to="/calls" className="text-faint text-xs hover:underline">
              All →
            </Link>
          }
        />
        {recent.data && recent.data.calls.length > 0 ? (
          <ul className="m-0 list-none p-0">
            {recent.data.calls.map((call) => (
              <li
                key={call.id}
                className={cn(
                  'flex items-center gap-2.5 border-b px-3.5 py-2 last:border-b-0',
                  newCalls.has(call.id) && 'motion-flash',
                )}
              >
                {call.server ? (
                  <ServerTile name={call.server} icon={byName.get(call.server)?.icon} size="sm" />
                ) : null}
                <Link to={`/calls?call=${call.id}`} className="min-w-0 flex-1">
                  <ToolName fullName={call.tool} className="block text-xs" />
                  <div className="text-faint truncate text-xs">
                    {call.client.name ?? 'unknown client'} · {new Date(call.at).toLocaleTimeString()}
                  </div>
                </Link>
                <OutcomeBadge outcome={call.outcome} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground px-3.5 py-3 text-sm">No calls yet.</p>
        )}
      </Panel>
    </Stack>
  );
}

export function ServersPage() {
  const servers = useServers();
  const [search, setSearch] = useSearchParams();
  const filter: Filter =
    (['ready', 'attention', 'stopped'] as const).find((value) => value === search.get('filter')) ?? 'all';
  const week = useUsage({ range: '7d' });
  const addButton = (
    <Button asChild>
      <Link to="/servers/new">
        <PlusIcon aria-hidden="true" />
        Add server
      </Link>
    </Button>
  );
  const all = servers.data?.servers ?? [];
  const matches = (server: ServerSummary, kind: Filter) =>
    kind === 'ready'
      ? server.status.state === 'ready'
      : kind === 'attention'
        ? needsAttention(server)
        : kind === 'stopped'
          ? server.status.state === 'stopped'
          : true;
  const shown = all.filter((server) => matches(server, filter));
  // A server that was just added (or came back) glows once in the list.
  const newServers = useNewKeys(all.map((server) => server.name));
  const count = (kind: Filter) => all.filter((server) => matches(server, kind)).length;
  const attention = all.filter(needsAttention);
  const ready = count('ready');
  const filterLabel = (text: string, kind: Filter) => (
    <>
      {text} <span className="text-faint ml-0.5 tabular-nums">{count(kind)}</span>
    </>
  );
  const weekly = new Map(week.data?.byServer.map((row) => [row.server, row.series]));

  return (
    <>
      <PageTitle
        title="Servers"
        info={
          servers.data && all.length > 0
            ? `Everything MCPier runs for your clients. ${ready} of ${all.length} ${all.length === 1 ? 'is' : 'are'} ready${attention.length > 0 ? `; ${attention.length} ${attention.length === 1 ? 'needs' : 'need'} you` : ''}. Statuses update live.`
            : 'Everything MCPier runs for your clients. Statuses update live.'
        }
        // With no servers, the empty state below has the one Add server button (TR-037).
        actions={servers.data && all.length === 0 ? undefined : addButton}
      />
      {servers.isPending ? (
        <LoadingRows label="Loading servers" />
      ) : servers.error ? (
        <ErrorMessage error={servers.error} title="Cannot load the servers" />
      ) : all.length === 0 ? (
        <EmptyState title="No servers yet" action={addButton}>
          Add an MCP server here, or in a terminal with <code className="font-mono">mcpier server add</code>{' '}
          or <code className="font-mono">mcpier server import</code>.
        </EmptyState>
      ) : (
        <>
          <AttentionPanel servers={attention} />
          <RailGrid>
            <Panel className="self-start overflow-hidden">
              <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5">
                <Segmented<Filter>
                  label="Filter servers"
                  value={filter}
                  options={[
                    { value: 'all', label: filterLabel('All', 'all') },
                    { value: 'ready', label: filterLabel('Ready', 'ready') },
                    { value: 'attention', label: filterLabel('Attention', 'attention') },
                    { value: 'stopped', label: filterLabel('Stopped', 'stopped') },
                  ]}
                  onChange={(value) => setSearch(value === 'all' ? {} : { filter: value }, { replace: true })}
                />
              </div>
              {shown.length === 0 ? (
                <EmptyLine>No servers match this filter.</EmptyLine>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Server</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="hidden 2xl:table-cell">Transport</TableHead>
                      <TableHead className="hidden 2xl:table-cell">Protocol</TableHead>
                      <TableHead className="hidden whitespace-nowrap md:table-cell">Tools on</TableHead>
                      <TableHead className="hidden whitespace-nowrap lg:table-cell">Calls, 7 days</TableHead>
                      <TableHead className="hidden 2xl:table-cell">Uptime</TableHead>
                      <TableHead className="w-10">
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shown.map((server) => (
                      <TableRow
                        key={server.name}
                        data-server={server.name}
                        className={cn(
                          TONE_EDGE[server.enabled ? STATUS_TONE[server.status.state] : 'off'],
                          newServers.has(server.name) && 'motion-flash',
                        )}
                      >
                        <TableCell className="max-w-72">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <ServerTile name={server.name} icon={server.icon} />
                            <span className="min-w-0">
                              <Link
                                to={`/servers/${encodeURIComponent(server.name)}`}
                                className="block font-semibold hover:underline"
                              >
                                {server.name}
                              </Link>
                              {server.description ? (
                                <span
                                  className="text-faint hidden truncate text-xs sm:block"
                                  title={server.description}
                                >
                                  {server.description}
                                </span>
                              ) : null}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <StatusBadge state={server.status.state} />
                            {!server.enabled ? <span className="text-faint text-xs">disabled</span> : null}
                            <UpdateBadge server={server.name} />
                            {server.cards ? (
                              <CardChip
                                label="Cards"
                                title={`${server.cards} ${server.cards === 1 ? 'tool sends' : 'tools send'} interactive cards, shown in clients that support them`}
                              />
                            ) : null}
                          </div>
                          {server.status.state !== 'ready' && readable(server) ? (
                            <p className="text-faint mt-1 max-w-40 truncate text-xs" title={readable(server)}>
                              {readable(server)}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell className="hidden 2xl:table-cell">
                          <TransportChip transport={server.transport} />
                        </TableCell>
                        <TableCell className="text-muted-foreground hidden font-mono text-xs 2xl:table-cell">
                          {server.protocolVersion ?? '—'}
                        </TableCell>
                        <TableCell className="hidden whitespace-nowrap tabular-nums md:table-cell">
                          {server.tools.total > 0 ? (
                            <>
                              {server.tools.enabled}
                              <span className="text-faint"> of {server.tools.total}</span>
                            </>
                          ) : (
                            <span className="text-faint">—</span>
                          )}
                        </TableCell>
                        <TableCell className="hidden lg:table-cell">
                          <div className="flex items-center gap-2.5">
                            <Sparkline
                              values={weekly.get(server.name) ?? []}
                              label={`${server.name} calls per day, last 7 days`}
                              tone={server.status.state === 'ready' ? undefined : 'off'}
                              width={72}
                              height={22}
                            />
                            <span className="text-muted-foreground w-8 text-right text-xs tabular-nums">
                              {(weekly.get(server.name) ?? [])
                                .reduce((sum, value) => sum + value, 0)
                                .toLocaleString()}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground hidden tabular-nums 2xl:table-cell">
                          {server.status.state === 'ready' ? formatDuration(server.uptimeSeconds) : '—'}
                        </TableCell>
                        <TableCell className="text-right">
                          <ServerActionsMenu server={server} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Panel>
            <Rail servers={all} />
          </RailGrid>
        </>
      )}
    </>
  );
}

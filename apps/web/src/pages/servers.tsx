import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  ActivityIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  Clock3Icon,
  CoinsIcon,
  GlobeIcon,
  LayoutGridIcon,
  ListIcon,
  PlusIcon,
  SearchIcon,
  TerminalIcon,
  TimerIcon,
  UploadIcon,
} from 'lucide-react';
import { type ServerSummary } from '@mcpier/shared';
import { useServers } from '@/lib/queries';
import { useSignIn } from '@/lib/oauth';
import { useServerAction, commandNotFound } from '@/lib/server-actions';
import { formatDurationMs, formatTokens, useRecentCalls, useUsage } from '@/lib/usage';
import { cn } from '@/lib/utils';
import { useNewKeys } from '@/lib/motion';
import { useServersView } from '@/lib/servers-view';
import { EmptyState, ErrorMessage, formatDuration, LoadingRows } from '@/components/common';
import { Sparkline } from '@/components/charts';
import { Delta, EmptyLine, KpiCard, PageTitle, Panel, PanelHeader, Segmented } from '@/components/kit';
import { ServerActionsMenu } from '@/components/server-actions-menu';
import { ServerCard } from '@/components/server-card';
import { ServerTile } from '@/components/server-tile';
import { CardChip, OutcomeBadge, StatusBadge } from '@/components/status-badge';
import { UpdateBadge } from '@/components/registry';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
      // Its tools may work already, through its default account.
      return server.toolsFrom
        ? 'needs you to sign in to use its own account'
        : 'needs you to sign in before its tools appear';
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
        'flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-5 py-3.5 last:border-b-0 max-md:px-4',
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
    <Panel aria-labelledby="attention-title" className="border-tone-warn/40 mb-6">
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

/** The gateway's last 24 hours in four tiles, each against the 24 hours before (Usage's numbers). */
function Overview() {
  const day = useUsage({ range: '24h' });
  const report = day.data;
  const series = report?.series ?? [];
  const formatRate = (rate: number | null | undefined) =>
    rate === null || rate === undefined ? '—' : `${(rate * 100).toFixed(rate < 0.1 ? 2 : 1)}%`;
  return (
    <section aria-labelledby="overview-title" className="mb-[27px] max-md:mb-[18px]">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="overview-title" className="text-base font-semibold tracking-[-0.4px]">
          Gateway overview
        </h2>
        <Link
          to="/usage"
          className="text-muted-foreground hover:text-brand-text flex items-center gap-1.5 text-xs"
        >
          <Clock3Icon aria-hidden="true" className="size-3.5" />
          Last 24 hours
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-[15px] max-xl:gap-2.5 lg:grid-cols-4">
        <KpiCard
          label={
            <>
              <ActivityIcon aria-hidden="true" />
              Total calls
            </>
          }
          value={report ? report.totals.calls.toLocaleString() : '—'}
          delta={
            report ? <Delta current={report.totals.calls} previous={report.previous.calls} /> : undefined
          }
          chart={
            <Sparkline
              values={series.map((point) => point.calls)}
              label="Calls per hour"
              strokeClass="stroke-chart-1"
              fillClass="fill-chart-1"
              width={110}
              height={40}
            />
          }
        />
        <KpiCard
          label={
            <>
              <CircleAlertIcon aria-hidden="true" />
              Error rate
            </>
          }
          value={formatRate(report?.totals.errorRate)}
          valueClassName={report && report.totals.errors > 0 ? 'text-tone-bad-text' : undefined}
          delta={
            report ? (
              <Delta
                current={report.totals.errorRate}
                previous={report.previous.errorRate}
                goodWhen="down"
                points
              />
            ) : undefined
          }
          chart={
            <Sparkline
              values={series.map((point) => point.errors)}
              label="Errors per hour"
              strokeClass="stroke-chart-2"
              fillClass="fill-chart-2"
              width={110}
              height={40}
            />
          }
        />
        <KpiCard
          label={
            <>
              <TimerIcon aria-hidden="true" />
              Median latency
            </>
          }
          value={formatDurationMs(report?.totals.p50Ms)}
          delta={
            report ? (
              <Delta current={report.totals.p50Ms} previous={report.previous.p50Ms} goodWhen="down" />
            ) : undefined
          }
          chart={
            <Sparkline
              values={series.map((point) => point.p50Ms ?? 0)}
              label="Median latency per hour, in milliseconds"
              strokeClass="stroke-chart-3"
              fillClass="fill-chart-3"
              width={110}
              height={40}
            />
          }
        />
        <KpiCard
          label={
            <>
              <CoinsIcon aria-hidden="true" />
              Est. tokens
            </>
          }
          value={formatTokens(report?.totals.tokens)}
          delta={
            report ? (
              <Delta current={report.totals.tokens} previous={report.previous.tokens} goodWhen="down" />
            ) : undefined
          }
          chart={
            <Sparkline
              values={series.map((point) => point.tokens)}
              label="Estimated tokens per hour"
              strokeClass="stroke-chart-4"
              fillClass="fill-chart-4"
              width={110}
              height={40}
            />
          }
        />
      </div>
    </section>
  );
}

/** The latest calls, under the list. */
function RecentCalls({ servers }: { servers: ServerSummary[] }) {
  const recent = useRecentCalls();
  const newCalls = useNewKeys(recent.data?.calls.map((call) => call.id) ?? []);
  const byName = new Map(servers.map((server) => [server.name, server]));
  return (
    <Panel aria-labelledby="recent-title" className="mt-5">
      <PanelHeader
        id="recent-title"
        title="Recent calls"
        actions={
          <Link to="/calls" className="text-brand-text text-[13px] font-[550] hover:underline">
            View all →
          </Link>
        }
      />
      {recent.data && recent.data.calls.length > 0 ? (
        <ul className="m-0 list-none p-0">
          {recent.data.calls.map((call) => (
            <li
              key={call.id}
              className={cn(
                'hover:bg-hover flex items-center gap-2.5 border-b px-[18px] py-3 text-[13px] last:border-b-0 max-md:px-3',
                newCalls.has(call.id) && 'motion-flash',
              )}
            >
              {call.server ? (
                <ServerTile name={call.server} icon={byName.get(call.server)?.icon} size="sm" />
              ) : null}
              <Link to={`/calls?call=${call.id}`} className="min-w-0 flex-1">
                <ToolName fullName={call.tool} className="block truncate text-xs" />
              </Link>
              <span className="text-muted-foreground hidden text-xs md:inline">
                {call.client.name ?? 'unknown client'}
              </span>
              <OutcomeBadge outcome={call.outcome} />
              <span className="text-muted-foreground text-xs tabular-nums">
                {new Date(call.at).toLocaleTimeString()}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground px-5 py-4 text-sm">No calls yet.</p>
      )}
    </Panel>
  );
}

/** The Servers search: name, description or transport contains the text, ignoring case. */
export function matchesSearch(server: ServerSummary, text: string): boolean {
  const needle = text.trim().toLowerCase();
  if (!needle) return true;
  return [server.name, server.description ?? '', server.transport].some((field) =>
    field.toLowerCase().includes(needle),
  );
}

export function ServersPage() {
  const servers = useServers();
  const [view, setView] = useServersView();
  const [query, setQuery] = useState('');
  const [search, setSearch] = useSearchParams();
  const filter: Filter =
    (['ready', 'attention', 'stopped'] as const).find((value) => value === search.get('filter')) ?? 'all';
  const week = useUsage({ range: '7d' });
  const addButton = (
    <Button asChild>
      <Link to="/servers/+new">
        <PlusIcon aria-hidden="true" />
        Add server
      </Link>
    </Button>
  );
  const importButton = (
    <Button variant="outline" asChild>
      <Link to="/servers/+new?tab=paste" aria-label="Import JSON">
        <UploadIcon aria-hidden="true" />
        <span className="max-md:hidden">Import JSON</span>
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
  const shown = all.filter((server) => matches(server, filter) && matchesSearch(server, query));
  // A server that was just added (or came back) glows once in the list.
  const newServers = useNewKeys(all.map((server) => server.name));
  const count = (kind: Filter) => all.filter((server) => matches(server, kind)).length;
  const attention = all.filter(needsAttention);
  const ready = count('ready');
  const filterLabel = (text: string, kind: Filter) => (
    <>
      {text}{' '}
      <span className={cn('ml-0.5 tabular-nums', filter === kind ? 'text-brand-text' : 'text-faint')}>
        {count(kind)}
      </span>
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
        actions={
          servers.data && all.length === 0 ? undefined : (
            <>
              {importButton}
              {addButton}
            </>
          )
        }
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
          <Overview />
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
            <Segmented<Filter>
              label="Filter servers"
              value={filter}
              className="max-md:w-full max-md:overflow-x-auto"
              options={[
                { value: 'all', label: filterLabel('All', 'all') },
                { value: 'ready', label: filterLabel('Ready', 'ready') },
                { value: 'attention', label: filterLabel('Attention', 'attention') },
                { value: 'stopped', label: filterLabel('Stopped', 'stopped') },
              ]}
              onChange={(value) => setSearch(value === 'all' ? {} : { filter: value }, { replace: true })}
            />
            <div className="flex items-center gap-2.5 max-md:w-full">
              <div className="relative max-md:flex-1">
                <SearchIcon
                  aria-hidden="true"
                  className="text-faint pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
                />
                <Input
                  type="search"
                  aria-label="Search servers"
                  placeholder="Search servers…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="h-9 pl-8 md:w-60"
                />
              </div>
              <Segmented<'list' | 'grid'>
                label="Show servers as"
                value={view}
                options={[
                  {
                    value: 'list',
                    title: 'List',
                    label: (
                      <>
                        <ListIcon aria-hidden="true" className="size-4" />
                        <span className="sr-only">List</span>
                      </>
                    ),
                  },
                  {
                    value: 'grid',
                    title: 'Grid',
                    label: (
                      <>
                        <LayoutGridIcon aria-hidden="true" className="size-4" />
                        <span className="sr-only">Grid</span>
                      </>
                    ),
                  },
                ]}
                onChange={setView}
              />
            </div>
          </div>
          {shown.length === 0 && query.trim() ? (
            <Panel>
              <div className="flex flex-col items-center gap-3 px-5 py-10 text-center">
                <p className="text-muted-foreground m-0 text-sm">No servers match "{query.trim()}".</p>
                <Button type="button" variant="outline" size="sm" onClick={() => setQuery('')}>
                  Clear search
                </Button>
              </div>
            </Panel>
          ) : view === 'grid' ? (
            shown.length === 0 ? (
              <Panel>
                <EmptyLine>No servers match this filter.</EmptyLine>
              </Panel>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {shown.map((server) => (
                  <ServerCard
                    key={server.name}
                    server={server}
                    weekly={weekly.get(server.name) ?? []}
                    flash={newServers.has(server.name)}
                  />
                ))}
              </div>
            )
          ) : null}
          {view === 'list' && !(shown.length === 0 && query.trim()) ? (
            <Panel className="overflow-hidden">
              {shown.length === 0 ? (
                <EmptyLine>No servers match this filter.</EmptyLine>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Server</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="hidden md:table-cell">Transport</TableHead>
                      <TableHead className="hidden xl:table-cell">Protocol</TableHead>
                      <TableHead className="hidden whitespace-nowrap sm:table-cell">Tools</TableHead>
                      <TableHead className="hidden whitespace-nowrap md:table-cell">Calls · 7d</TableHead>
                      <TableHead className="hidden lg:table-cell">Uptime</TableHead>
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
                        className={cn(newServers.has(server.name) && 'motion-flash')}
                      >
                        <TableCell className="max-w-72">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <ServerTile name={server.name} icon={server.icon} />
                            <span className="min-w-0">
                              <Link
                                to={`/servers/${encodeURIComponent(server.name)}`}
                                className="text-foreground hover:text-brand-text block truncate text-sm font-[590] tracking-[-0.25px]"
                                title={server.description}
                              >
                                {server.name}
                              </Link>
                              {server.description ? (
                                <span
                                  className="text-faint hidden truncate text-xs xl:block"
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
                            <p className="text-faint mt-1 max-w-48 truncate text-xs" title={readable(server)}>
                              {readable(server)}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell className="hidden md:table-cell">
                          <span className="text-muted-foreground flex items-center gap-1.5 text-xs uppercase">
                            {server.transport === 'stdio' ? (
                              <TerminalIcon aria-hidden="true" className="text-faint size-[15px]" />
                            ) : (
                              <GlobeIcon aria-hidden="true" className="text-faint size-[15px]" />
                            )}
                            {server.transport}
                          </span>
                        </TableCell>
                        <TableCell className="text-muted-foreground hidden font-mono text-xs xl:table-cell">
                          {server.protocolVersion ?? '—'}
                        </TableCell>
                        <TableCell className="hidden whitespace-nowrap tabular-nums sm:table-cell">
                          {server.tools.total > 0 ? (
                            <>
                              {server.tools.enabled}
                              <span className="text-faint"> of {server.tools.total}</span>
                            </>
                          ) : (
                            <span className="text-faint">—</span>
                          )}
                        </TableCell>
                        <TableCell className="hidden md:table-cell">
                          <div className="flex items-center gap-2.5">
                            <Sparkline
                              values={weekly.get(server.name) ?? []}
                              label={`${server.name} calls per day, last 7 days`}
                              tone={server.status.state === 'ready' ? undefined : 'off'}
                              width={80}
                              height={22}
                              className="max-lg:hidden"
                            />
                            <span className="min-w-10 text-right tabular-nums">
                              {(weekly.get(server.name) ?? [])
                                .reduce((sum, value) => sum + value, 0)
                                .toLocaleString()}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground hidden tabular-nums lg:table-cell">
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
              <div className="text-muted-foreground flex items-center justify-between gap-3 border-t px-5 py-[13px] text-xs">
                <span>
                  Showing {shown.length} of {all.length} {all.length === 1 ? 'server' : 'servers'}
                </span>
                <Link
                  to="/usage"
                  className="text-brand-text flex items-center gap-1 text-[13px] font-[550] hover:underline"
                >
                  View usage
                  <ChevronRightIcon aria-hidden="true" className="size-3.5" />
                </Link>
              </div>
            </Panel>
          ) : null}
          <RecentCalls servers={all} />
        </>
      )}
    </>
  );
}

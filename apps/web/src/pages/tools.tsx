import { Fragment, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangleIcon, SearchIcon } from 'lucide-react';
import {
  API_PATHS,
  CALL_LOG_PATHS,
  type CallStatsResponse,
  type ServerSummary,
  type ToolInfo,
  type ToolSearchResponse,
} from '@mcpier/shared';
import { api } from '@/lib/api';
import { formatRate } from '@/lib/call-log';
import { useServers, useTools } from '@/lib/queries';
import { useToolToggle } from '@/lib/tool-toggle';
import { useUsage } from '@/lib/usage';
import { EmptyState, ErrorMessage, LoadingRows } from '@/components/common';
import { EmptyLine, PageTitle, Panel, PanelBody, PanelHeader, RailGrid, Segmented } from '@/components/kit';
import { ServerTile } from '@/components/server-tile';
import { CardChip, StatusBadge, ToneBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TryTool } from '@/pages/tester';

const ALL = '__all';

function ServerFilter({
  value,
  onChange,
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  id: string;
}) {
  const servers = useServers();
  return (
    <Select
      id={id}
      wrapperClassName="w-full sm:w-44"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value={ALL}>All servers</option>
      {servers.data?.servers.map((server) => (
        <option key={server.name} value={server.name}>
          {server.name}
        </option>
      ))}
    </Select>
  );
}

const toolLink = (server: string, tool: string) =>
  `/servers/${encodeURIComponent(server)}?tab=tools&tool=${encodeURIComponent(tool)}`;

function Hints({ tool }: { tool: Pick<ToolInfo, 'readOnlyHint' | 'destructiveHint' | 'ui'> }) {
  if (!tool.readOnlyHint && !tool.destructiveHint && !tool.ui?.resourceUri)
    return <span className="text-faint">—</span>;
  return (
    <span className="flex gap-1.5">
      {tool.readOnlyHint ? (
        <ToneBadge tone="info" dot={false}>
          read-only
        </ToneBadge>
      ) : null}
      {tool.destructiveHint ? (
        <ToneBadge tone="bad" dot={false}>
          destructive
        </ToneBadge>
      ) : null}
      {tool.ui?.resourceUri ? (
        <CardChip title={`Sends an interactive card (${tool.ui.resourceUri})`} />
      ) : null}
    </span>
  );
}

/** The search hit rate over 7 days, as a share bar. */
function HitRate() {
  const from = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const stats = useQuery({
    queryKey: ['call-stats', 'tools-hit-rate'],
    queryFn: () => api.get<CallStatsResponse>(`${CALL_LOG_PATHS.stats}?from=${encodeURIComponent(from)}`),
  });
  const rate = stats.data?.searches.hitRate ?? null;
  return (
    <div>
      <div className="flex items-center gap-2 text-sm">
        <span>Hit rate · 7 d</span>
        <span className="text-brand-text ml-auto text-base font-bold">{formatRate(rate)}</span>
      </div>
      <svg
        aria-hidden="true"
        viewBox="0 0 100 8"
        preserveAspectRatio="none"
        className="mt-2 block h-2 w-full"
      >
        <rect x={0} y={0} width={100} height={8} rx={4} className="fill-panel-3" />
        {rate ? (
          <rect x={0} y={0} width={Math.max(rate * 100, 1)} height={8} rx={4} className="fill-brand" />
        ) : null}
      </svg>
    </div>
  );
}

/** One tool in a list: its server's logo, its name (to its page), description, hints and availability. */
function ToolRow({
  index,
  server,
  name,
  fullName,
  description,
  hints,
  available,
  serverStatus,
  icon,
}: {
  index?: number;
  server: string;
  name: string;
  fullName: string;
  description?: string | undefined;
  hints: Pick<ToolInfo, 'readOnlyHint' | 'destructiveHint' | 'ui'>;
  available: boolean;
  serverStatus?: ServerSummary['status']['state'] | undefined;
  icon: ServerSummary['icon'] | undefined;
}) {
  return (
    <li className="flex items-center gap-2.5 border-b px-3.5 py-2.5 last:border-b-0">
      {index !== undefined ? (
        <span className="text-faint w-5 shrink-0 text-right tabular-nums">{index}</span>
      ) : null}
      <ServerTile name={server} icon={icon} size="sm" />
      <div className="min-w-0 flex-1">
        <Link to={toolLink(server, name)} className="font-mono text-[13px] hover:underline">
          {fullName}
        </Link>
        {description ? (
          <p className="text-faint m-0 truncate text-xs" title={description}>
            {description}
          </p>
        ) : null}
      </div>
      <Hints tool={hints} />
      {available ? (
        <span className="sr-only">available</span>
      ) : (
        <>
          <span className="sr-only">unavailable:</span>
          {serverStatus ? (
            <StatusBadge state={serverStatus} />
          ) : (
            <ToneBadge tone="off">Unavailable</ToneBadge>
          )}
        </>
      )}
    </li>
  );
}

/**
 * Exactly what the meta-tool search_tools returns for the same query, limit and server. Before a
 * search (or with the box cleared), every tool is listed, narrowed by the server filter.
 */
function Search() {
  const servers = useServers();
  const tools = useTools();
  const [text, setText] = useState('');
  const [limit, setLimit] = useState('5');
  const [server, setServer] = useState(ALL);
  const [submitted, setSubmitted] = useState<{ q: string; limit: string } | undefined>();
  const searching = submitted !== undefined && submitted.q.trim() !== '';
  const search = useQuery({
    queryKey: ['search', submitted, server],
    enabled: searching,
    queryFn: () => {
      const params = new URLSearchParams({ q: submitted!.q, limit: submitted!.limit });
      if (server !== ALL) params.set('server', server);
      return api.get<ToolSearchResponse>(`${API_PATHS.toolSearch}?${params}`);
    },
  });
  const summaries = new Map(servers.data?.servers.map((item) => [item.name, item]));
  const everyTool = (tools.data?.tools ?? []).filter((tool) => server === ALL || tool.server === server);

  return (
    <RailGrid>
      <div className="min-w-0 space-y-4">
        <form
          className="flex flex-wrap items-center gap-2.5"
          onSubmit={(event) => {
            event.preventDefault();
            setSubmitted({ q: text, limit });
          }}
        >
          <div className="bg-panel-2 border-input focus-within:border-ring focus-within:ring-ring/50 flex h-10 min-w-48 flex-1 items-center gap-2 rounded-md border px-3 focus-within:ring-[3px]">
            <SearchIcon aria-hidden="true" className="text-muted-foreground size-4" />
            <Label htmlFor="tool-search" className="sr-only">
              What do you want to do?
            </Label>
            <input
              id="tool-search"
              type="search"
              placeholder="What do you want to do?"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                // A cleared box goes back to every tool.
                if (event.target.value.trim() === '') setSubmitted(undefined);
              }}
            />
          </div>
          <Label htmlFor="tool-search-server" className="sr-only">
            Server
          </Label>
          <ServerFilter id="tool-search-server" value={server} onChange={setServer} />
          <Label htmlFor="tool-search-limit" className="sr-only">
            Limit
          </Label>
          <Select
            id="tool-search-limit"
            wrapperClassName="w-20"
            value={limit}
            onChange={(event) => setLimit(event.target.value)}
          >
            {[1, 3, 5, 10, 20].map((n) => (
              <option key={n} value={String(n)}>
                {n}
              </option>
            ))}
          </Select>
          <Button type="submit">Search</Button>
        </form>
        {!searching ? (
          tools.isPending ? (
            <LoadingRows label="Loading tools" />
          ) : tools.error ? (
            <ErrorMessage error={tools.error} title="Cannot load the tools" />
          ) : (
            <Panel>
              <div className="text-faint border-b px-3.5 py-2 text-xs">
                {everyTool.length} {everyTool.length === 1 ? 'tool' : 'tools'}
                {server === ALL ? '' : ` on ${server}`}. Search to see how search_tools ranks them.
              </div>
              {everyTool.length === 0 ? (
                <EmptyLine>
                  {server === ALL
                    ? 'No tools yet: they appear once a server is ready.'
                    : `${server} has no tools.`}
                </EmptyLine>
              ) : (
                <ul className="m-0 list-none p-0" aria-label="All tools">
                  {everyTool.map((tool) => (
                    <ToolRow
                      key={tool.fullName}
                      server={tool.server}
                      name={tool.name}
                      fullName={tool.fullName}
                      description={tool.description}
                      hints={tool}
                      available={tool.available}
                      serverStatus={summaries.get(tool.server)?.status.state}
                      icon={summaries.get(tool.server)?.icon}
                    />
                  ))}
                </ul>
              )}
            </Panel>
          )
        ) : null}
        {searching && search.isFetching && !search.data ? <LoadingRows label="Searching" /> : null}
        {searching && search.error ? <ErrorMessage error={search.error} title="Search failed" /> : null}
        {searching && search.data ? (
          <Panel>
            {search.data.results.length === 0 ? (
              <EmptyLine>No tools match "{search.data.query}".</EmptyLine>
            ) : (
              <ol className="m-0 list-none p-0" aria-label="Search results">
                {search.data.results.map((match, index) => (
                  <ToolRow
                    key={match.name}
                    index={index + 1}
                    server={match.server}
                    name={match.name.slice(match.server.length + 2)}
                    fullName={match.name}
                    description={match.description}
                    hints={match}
                    available={match.available}
                    serverStatus={match.serverStatus}
                    icon={summaries.get(match.server)?.icon}
                  />
                ))}
              </ol>
            )}
          </Panel>
        ) : null}
      </div>
      <Panel aria-label="How the model sees it">
        <PanelHeader title="How the model sees it" />
        <PanelBody className="text-muted-foreground space-y-3 text-sm">
          <p className="m-0 flex gap-2">
            <SearchIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>
              <b className="text-foreground font-mono">search_tools</b> returns this exact ranking.
            </span>
          </p>
          <p className="m-0 flex gap-2">
            <AlertTriangleIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            Unavailable tools rank last, with the reason.
          </p>
          <div className="border-t pt-3">
            <HitRate />
          </div>
        </PanelBody>
      </Panel>
    </RailGrid>
  );
}

function ToolToggle({ fullName, enabled }: { fullName: string; enabled: boolean }) {
  const toggle = useToolToggle();
  return (
    <Switch
      aria-label={`${enabled ? 'Disable' : 'Enable'} ${fullName}`}
      checked={enabled}
      disabled={toggle.isPending}
      onCheckedChange={(enable) => toggle.mutate({ fullName, enable })}
    />
  );
}

function Catalog() {
  const tools = useTools();
  const servers = useServers();
  const week = useUsage({ range: '7d', allTools: true });
  const [server, setServer] = useState(ALL);
  const [enabled, setEnabled] = useState<'all' | 'true' | 'false'>('all');
  const [available, setAvailable] = useState<'all' | 'true' | 'false'>('all');
  const [name, setName] = useState('');
  if (tools.isPending) return <LoadingRows label="Loading tools" />;
  if (tools.error) return <ErrorMessage error={tools.error} title="Cannot load the tools" />;
  const query = name.trim().toLowerCase();
  const shown = tools.data.tools.filter(
    (tool) =>
      (server === ALL || tool.server === server) &&
      (enabled === 'all' || String(tool.enabled) === enabled) &&
      (available === 'all' || String(tool.available) === available) &&
      (!query || tool.fullName.toLowerCase().includes(query)),
  );
  const calls = new Map(week.data?.heaviestTools.map((row) => [row.tool, row.callSeries]));
  const summaries = new Map(servers.data?.servers.map((item) => [item.name, item]));
  const grouped = new Map<string, ToolInfo[]>();
  for (const tool of shown) grouped.set(tool.server, [...(grouped.get(tool.server) ?? []), tool]);
  const groups = [...grouped.entries()];
  // Columns that would say the same thing on every row are left out.
  const showHints = shown.some((tool) => tool.readOnlyHint || tool.destructiveHint || tool.ui?.resourceUri);
  const showAvailability = shown.some((tool) => !tool.available);
  const columns = 3 + (showHints ? 1 : 0) + (showAvailability ? 1 : 0);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <Label htmlFor="catalog-server" className="sr-only">
          Server
        </Label>
        <ServerFilter id="catalog-server" value={server} onChange={setServer} />
        <Segmented
          label="Enabled"
          value={enabled}
          options={[
            { value: 'all', label: 'All' },
            { value: 'true', label: 'Enabled' },
            { value: 'false', label: 'Disabled' },
          ]}
          onChange={setEnabled}
        />
        <Segmented
          label="Available"
          value={available}
          options={[
            { value: 'all', label: 'Any' },
            { value: 'true', label: 'Available' },
            { value: 'false', label: 'Unavailable' },
          ]}
          onChange={setAvailable}
        />
        <span className="flex-1" />
        <Label htmlFor="catalog-name" className="sr-only">
          Filter by name
        </Label>
        <Input
          id="catalog-name"
          className="h-8 w-full sm:w-56"
          placeholder="Filter by name"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      {tools.data.tools.length === 0 ? (
        <EmptyState title="No tools yet">They appear once a server is ready.</EmptyState>
      ) : (
        <Panel className="overflow-hidden">
          {shown.length === 0 ? (
            <EmptyLine>No tools match these filters.</EmptyLine>
          ) : (
            <Table aria-label="Catalog">
              <TableHeader>
                <TableRow>
                  <TableHead>Tool</TableHead>
                  {showHints ? <TableHead className="hidden lg:table-cell">Hints</TableHead> : null}
                  {showAvailability ? <TableHead>Availability</TableHead> : null}
                  <TableHead className="hidden text-right lg:table-cell">Calls, 7 days</TableHead>
                  <TableHead className="text-right">Enabled</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {groups.map(([group, members]) => {
                  const status = summaries.get(group)?.status.state;
                  const on = members.filter((tool) => tool.enabled).length;
                  return (
                    <Fragment key={group}>
                      {/* Grouped by server, so the server name isn't repeated on every row. */}
                      <TableRow data-group={group} className="bg-panel-2/60 hover:bg-panel-2/60">
                        <TableCell colSpan={columns} className="py-2">
                          <span className="flex items-center gap-2 text-sm">
                            <ServerTile name={group} icon={summaries.get(group)?.icon} size="sm" />
                            <Link
                              to={`/servers/${encodeURIComponent(group)}`}
                              className="font-semibold hover:underline"
                            >
                              {group}
                            </Link>
                            <span className="text-faint text-xs">
                              {members.length} {members.length === 1 ? 'tool' : 'tools'} ·{' '}
                              {on === members.length ? 'all on' : `${on} on`}
                            </span>
                            {status && status !== 'ready' ? <StatusBadge state={status} /> : null}
                          </span>
                        </TableCell>
                      </TableRow>
                      {members.map((tool) => {
                        const weekly = (calls.get(tool.fullName) ?? []).reduce(
                          (sum, value) => sum + value,
                          0,
                        );
                        return (
                          <TableRow key={tool.fullName} data-tool={tool.fullName}>
                            <TableCell className="max-w-96 pl-4">
                              <Link
                                to={toolLink(tool.server, tool.name)}
                                className="block truncate font-mono text-xs hover:underline"
                              >
                                <span className="sr-only">{tool.fullName}</span>
                                <span aria-hidden="true">{tool.name}</span>
                              </Link>
                              {tool.description ? (
                                <span
                                  className="text-faint block max-w-96 truncate text-xs"
                                  title={tool.description}
                                >
                                  {tool.description}
                                </span>
                              ) : null}
                            </TableCell>
                            {showHints ? (
                              <TableCell className="hidden lg:table-cell">
                                <Hints tool={tool} />
                              </TableCell>
                            ) : null}
                            {showAvailability ? (
                              <TableCell>
                                {tool.available ? (
                                  <ToneBadge tone="ok">Available</ToneBadge>
                                ) : status ? (
                                  <StatusBadge state={status} />
                                ) : (
                                  <ToneBadge tone="off">Unavailable</ToneBadge>
                                )}
                              </TableCell>
                            ) : null}
                            <TableCell className="text-muted-foreground hidden text-right text-xs tabular-nums lg:table-cell">
                              {weekly === 0 ? (
                                <span className="text-faint">—</span>
                              ) : (
                                `${weekly.toLocaleString()} ${weekly === 1 ? 'call' : 'calls'}`
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              <ToolToggle fullName={tool.fullName} enabled={tool.enabled} />
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Panel>
      )}
    </div>
  );
}

export function ToolsPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab = requested === 'catalog' || requested === 'try' ? requested : 'search';
  const tools = useTools();
  const servers = useServers();
  return (
    <>
      <PageTitle
        title="Tools"
        info="Every tool your servers offer, the search clients use to find them, and a place to try one by hand."
        actions={
          tools.data ? (
            <span className="text-faint text-xs">
              {tools.data.tools.length} tools · {servers.data?.servers.length ?? 0} servers
            </span>
          ) : undefined
        }
      />
      <Tabs
        value={tab}
        onValueChange={(value) => setParams(value === 'search' ? {} : { tab: value }, { replace: true })}
      >
        <TabsList className="mb-4">
          <TabsTrigger value="search">Search</TabsTrigger>
          <TabsTrigger value="catalog">Catalog</TabsTrigger>
          <TabsTrigger value="try">Try a tool</TabsTrigger>
        </TabsList>
        <TabsContent value="search">
          <Search />
        </TabsContent>
        <TabsContent value="catalog">
          <Catalog />
        </TabsContent>
        <TabsContent value="try">
          <TryTool />
        </TabsContent>
      </Tabs>
    </>
  );
}

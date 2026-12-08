import { Link, useSearchParams } from 'react-router';
import { splitFullToolName, USAGE_RANGES, type UsageRangeName, type UsageResponse } from '@mcpier/shared';
import { formatRate } from '@/lib/call-log';
import { RAMP_BG, RAMP_FILL } from '@/lib/palette';
import { cn } from '@/lib/utils';
import { useServers, useSettings } from '@/lib/queries';
import { bucketLabel, formatTokens, useUsage } from '@/lib/usage';
import { useHasNamedProfiles } from '@/lib/profiles';
import { ProfileFilter } from '@/components/profile-filter';
import { ErrorMessage, LoadingRows } from '@/components/common';
import { BarList, Sparkline, StackedBars, type BarSeries } from '@/components/charts';
import {
  Delta,
  EmptyLine,
  InfoTip,
  KpiCard,
  PageTitle,
  Panel,
  PanelBody,
  PanelHeader,
  RailGrid,
  Segmented,
} from '@/components/kit';
import { ServerTile } from '@/components/server-tile';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToolName } from '@/components/tool-name';

const RANGE_OPTIONS: { value: UsageRangeName; label: string; days: number }[] = [
  { value: '24h', label: '24 h', days: 1 },
  { value: '7d', label: '7 days', days: 7 },
  { value: '30d', label: '30 days', days: 30 },
];

/** Most series a stacked chart draws; the rest are summed as "Other". */
const MAX_SERIES = 5;

type GroupBy = 'total' | 'server' | 'client';

function seriesBy(report: UsageResponse, by: GroupBy): BarSeries[] {
  if (by === 'total') {
    // One green for calls that worked; red only for errors.
    return [
      {
        key: 'ok',
        label: 'Calls',
        values: report.series.map((point) => Math.max(point.calls - point.errors, 0)),
        fillClass: 'fill-brand',
        swatchClass: 'bg-brand',
      },
      {
        key: 'errors',
        label: 'Errors',
        values: report.series.map((point) => point.errors),
        fillClass: 'fill-tone-bad',
        swatchClass: 'bg-tone-bad',
      },
    ];
  }
  const totals = new Map<string, number>();
  for (const point of report.series) {
    for (const [key, count] of Object.entries(by === 'server' ? point.byServer : point.byClient)) {
      totals.set(key, (totals.get(key) ?? 0) + count);
    }
  }
  const keys = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([key]) => key);
  const shown = keys.slice(0, MAX_SERIES);
  const rest = keys.slice(MAX_SERIES);
  const series: BarSeries[] = shown.map((key, index) => ({
    key,
    label: key,
    values: report.series.map((point) => (by === 'server' ? point.byServer : point.byClient)[key] ?? 0),
    fillClass: RAMP_FILL[index]!,
    swatchClass: RAMP_BG[index]!,
  }));
  if (rest.length > 0) {
    series.push({
      key: '__other',
      label: 'Other',
      values: report.series.map((point) =>
        rest.reduce((sum, key) => sum + ((by === 'server' ? point.byServer : point.byClient)[key] ?? 0), 0),
      ),
      fillClass: 'fill-tone-off',
      swatchClass: 'bg-tone-off',
    });
  }
  return series;
}

function UsageReport({
  report,
  by,
  onBy,
  showProfiles,
}: {
  report: UsageResponse;
  by: GroupBy;
  onBy: (by: GroupBy) => void;
  /** The "By profile" card: only when named profiles exist. */
  showProfiles: boolean;
}) {
  const servers = useServers();
  const iconOf = (name: string) => servers.data?.servers.find((server) => server.name === name)?.icon;
  const { totals, previous } = report;
  const byProfile = report.byProfile ?? [];
  const labels = report.series.map((point) => bucketLabel(point.start, report.bucket));
  const perBucket = report.bucket === 'hour' ? 'per hour' : 'per day';
  // Code mode's tiles only show once a script has run, so most people see four tiles.
  const scripted = (totals.scripts ?? 0) > 0 || (previous.scripts ?? 0) > 0;

  return (
    <>
      <div
        className={cn(
          'mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2',
          scripted ? 'xl:grid-cols-3 2xl:grid-cols-6' : 'xl:grid-cols-4',
        )}
      >
        <KpiCard
          label="Calls"
          value={totals.calls.toLocaleString()}
          delta={<Delta current={totals.calls} previous={previous.calls} suffix=" vs before" />}
          chart={
            <Sparkline values={report.series.map((point) => point.calls)} label={`Calls ${perBucket}`} />
          }
        />
        <KpiCard
          label="Est. tokens returned"
          value={formatTokens(totals.tokens)}
          delta={<Delta current={totals.tokens} previous={previous.tokens} goodWhen="down" />}
          chart={
            <Sparkline
              values={report.series.map((point) => point.tokens)}
              label={`Estimated tokens ${perBucket}`}
            />
          }
        />
        <KpiCard
          label="Avg tokens per call"
          value={totals.avgTokensPerCall === null ? '—' : totals.avgTokensPerCall.toLocaleString()}
          delta={<span className="text-muted-foreground">p95 {formatTokens(totals.p95TokensPerCall)}</span>}
        />
        {scripted ? (
          <>
            <KpiCard
              label="Scripts"
              value={(totals.scripts ?? 0).toLocaleString()}
              delta={
                <Delta current={totals.scripts ?? 0} previous={previous.scripts ?? 0} suffix=" vs before" />
              }
            />
            <KpiCard
              label={
                <span className="inline-flex items-center gap-1">
                  Tokens kept out
                  <InfoTip label="About tokens kept out">
                    An estimate of what the model would have read had it made the tool calls inside scripts
                    itself: per script, its calls' result tokens minus the script's own result.
                  </InfoTip>
                </span>
              }
              value={formatTokens(totals.keptOutTokens ?? 0)}
              delta={
                <Delta
                  current={totals.keptOutTokens ?? 0}
                  previous={previous.keptOutTokens ?? 0}
                  suffix=" vs before"
                />
              }
            />
          </>
        ) : null}
        <KpiCard
          label="Error rate"
          value={formatRate(totals.errorRate)}
          delta={<Delta current={totals.errorRate} previous={previous.errorRate} goodWhen="down" points />}
          chart={
            <Sparkline
              values={report.series.map((point) => point.errors)}
              label={`Errors ${perBucket}`}
              tone="bad"
            />
          }
        />
      </div>

      <RailGrid className="mb-4">
        <Panel aria-label="Calls per bucket">
          <PanelHeader
            title={report.bucket === 'hour' ? 'Calls per hour' : 'Calls per day'}
            actions={
              <Segmented<GroupBy>
                label="Group by"
                value={by}
                options={[
                  { value: 'total', label: 'Total' },
                  { value: 'server', label: 'By server' },
                  { value: 'client', label: 'By client' },
                ]}
                onChange={onBy}
              />
            }
          />
          <PanelBody>
            <StackedBars
              labels={labels}
              series={seriesBy(report, by)}
              title={by === 'total' ? `Calls ${perBucket}` : `Calls ${perBucket} by ${by}`}
            />
          </PanelBody>
        </Panel>
        <Panel aria-label="Tokens by server">
          <PanelHeader title="Tokens by server" />
          <PanelBody>
            {report.byServer.length === 0 ? (
              <p className="text-muted-foreground m-0 text-sm">No calls in this range.</p>
            ) : (
              <BarList
                title="Estimated tokens by server"
                rows={report.byServer.map((row) => ({
                  key: row.server,
                  label: (
                    <span className="flex items-center gap-2">
                      <ServerTile name={row.server} icon={iconOf(row.server)} size="sm" />
                      {row.server}
                    </span>
                  ),
                  text: row.server,
                  value: row.tokens,
                  display: row.keptOutTokens
                    ? `${formatTokens(row.tokens)} · ${formatTokens(row.keptOutTokens)} kept out`
                    : formatTokens(row.tokens),
                  fillClass: 'fill-brand',
                }))}
              />
            )}
          </PanelBody>
        </Panel>
      </RailGrid>

      <RailGrid>
        <Panel aria-label="Heaviest tools" className="overflow-hidden">
          <PanelHeader
            title="Heaviest tools"
            actions={<span className="text-faint text-xs">by result tokens, to the model or a script</span>}
          />
          {report.heaviestTools.length === 0 ? (
            <EmptyLine>No calls in this range.</EmptyLine>
          ) : (
            <Table aria-label="Heaviest tools">
              <TableHeader>
                <TableRow>
                  <TableHead>Tool</TableHead>
                  <TableHead className="text-right">Calls</TableHead>
                  <TableHead className="text-right">Avg tokens</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">In scripts</TableHead>
                  <TableHead className="hidden md:table-cell">Trend</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.heaviestTools.map((row) => {
                  const parts = splitFullToolName(row.tool);
                  const href =
                    row.server && parts
                      ? `/servers/${encodeURIComponent(row.server)}?tab=tools&tool=${encodeURIComponent(parts.tool)}`
                      : undefined;
                  return (
                    <TableRow key={row.tool} data-tool={row.tool}>
                      <TableCell className="max-w-72">
                        <span className="flex min-w-0 items-center gap-2">
                          {row.server ? (
                            <ServerTile name={row.server} icon={iconOf(row.server)} size="sm" />
                          ) : null}
                          {href ? (
                            <Link to={href} className="min-w-0 truncate hover:underline">
                              <ToolName fullName={row.tool} className="text-xs" />
                            </Link>
                          ) : (
                            <ToolName fullName={row.tool} className="text-xs" />
                          )}
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{row.calls.toLocaleString()}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.avgTokens === null ? '—' : row.avgTokens.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatTokens(row.tokens)}
                      </TableCell>
                      <TableCell
                        className="text-muted-foreground hidden text-right tabular-nums sm:table-cell"
                        data-testid="script-share"
                      >
                        {row.scriptTokens && row.tokens > 0
                          ? `${Math.round((row.scriptTokens / row.tokens) * 100)}%${row.keptOutTokens ? ` · ${formatTokens(row.keptOutTokens)} kept out` : ''}`
                          : '—'}
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        <Sparkline
                          values={row.series}
                          label={`${row.tool} tokens ${perBucket}`}
                          width={70}
                          height={20}
                        />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Panel>
        <Panel aria-label="By client">
          <PanelHeader title="By client" />
          <PanelBody>
            {report.byClient.length === 0 ? (
              <p className="text-muted-foreground m-0 text-sm">No calls in this range.</p>
            ) : (
              <BarList
                title="Share of calls by client"
                max={1}
                rows={report.byClient.map((row) => ({
                  key: row.client,
                  label: row.client,
                  text: row.client,
                  value: row.share,
                  display: `${Math.round(row.share * 100)}%`,
                  fillClass: 'fill-brand',
                }))}
              />
            )}
          </PanelBody>
        </Panel>
        {showProfiles ? (
          <Panel aria-label="By profile">
            <PanelHeader title="By profile" />
            <PanelBody>
              {byProfile.length === 0 ? (
                <p className="text-muted-foreground m-0 text-sm">No calls in this range.</p>
              ) : (
                <BarList
                  title="Share of calls by profile"
                  max={1}
                  rows={byProfile.map((row) => ({
                    key: row.profile,
                    label: row.profile,
                    text: row.profile,
                    value: row.share,
                    display: `${Math.round(row.share * 100)}%`,
                    fillClass: 'fill-brand',
                  }))}
                />
              )}
            </PanelBody>
          </Panel>
        ) : null}
      </RailGrid>
    </>
  );
}

export function UsagePage() {
  const [params, setParams] = useSearchParams();
  const settings = useSettings();
  const retention = settings.data?.settings.logRetentionDays;
  const requested = params.get('range');
  const range: UsageRangeName = requested && requested in USAGE_RANGES ? (requested as UsageRangeName) : '7d';
  const requestedBy = params.get('by');
  const by: GroupBy = requestedBy === 'client' || requestedBy === 'server' ? requestedBy : 'total';
  const profile = params.get('profile') || undefined;
  const hasProfiles = useHasNamedProfiles();
  const usage = useUsage({ range, ...(profile ? { profile } : {}) });
  const update = (change: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(change)) {
      if (value === undefined) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };
  const without = usage.data?.totals.callsWithoutSize ?? 0;

  return (
    <>
      <PageTitle
        title="Usage"
        info="Tokens are estimates: about 4 bytes of each result, as the client received it, per token. Image blocks count by their encoded size. Usage covers the call log's retention period."
        actions={
          <>
            <ProfileFilter value={profile} onChange={(next) => update({ profile: next })} />
            <Segmented<UsageRangeName>
              label="Range"
              value={range}
              options={RANGE_OPTIONS.map((option) => {
                const tooLong = retention !== undefined && option.days > retention;
                return {
                  value: option.value,
                  label: option.label,
                  disabled: tooLong,
                  ...(tooLong ? { title: `Longer than the call log keeps (${retention} days)` } : {}),
                };
              })}
              onChange={(value) => update({ range: value === '7d' ? undefined : value })}
            />
          </>
        }
      />
      {usage.isPending ? (
        <LoadingRows label="Loading usage" />
      ) : usage.error ? (
        <ErrorMessage error={usage.error} title="Cannot load usage" />
      ) : (
        <>
          {without > 0 || usage.data.clipped ? (
            <p className="text-faint mb-3 text-xs" role="note">
              {without > 0
                ? `${without.toLocaleString()} ${without === 1 ? 'call has' : 'calls have'} no size (recorded before 1.1.0): counted, not estimated.`
                : null}
              {usage.data.clipped
                ? ` Limited to the last ${usage.data.retentionDays} days the call log keeps.`
                : null}
            </p>
          ) : null}
          <UsageReport
            report={usage.data}
            by={by}
            onBy={(value) => update({ by: value === 'total' ? undefined : value })}
            showProfiles={hasProfiles || profile !== undefined}
          />
        </>
      )}
    </>
  );
}

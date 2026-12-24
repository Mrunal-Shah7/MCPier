// The design's building blocks: panels, the page header, the main-plus-rail grid, segmented
// controls and KPI cards. Classes only, never inline styles.
import type { ReactNode } from 'react';
import { InfoIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Highlight, HighlightItem } from '@animate-ui/react/primitives/effects/highlight';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/** An "i" that explains something: opens on hover and on keyboard focus. */
export function InfoTip({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className={cn(
            'text-faint hover:text-foreground focus-visible:ring-ring/50 inline-grid size-4 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-[3px]',
            className,
          )}
        >
          <InfoIcon aria-hidden="true" className="size-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-72">{children}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The one page header: breadcrumb, title, one plain sentence on what the page is
 * for (`info`, shown as text so it also works on touch screens), meta and the page's actions on the
 * right. `sticky` keeps it, actions included, at the top while a long page or form scrolls.
 */
export function PageTitle({
  title,
  info,
  crumb,
  leading,
  meta,
  actions,
  sticky = false,
}: {
  title: ReactNode;
  info?: ReactNode;
  crumb?: ReactNode;
  leading?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  sticky?: boolean;
}) {
  return (
    <div
      data-page-header=""
      data-sticky={sticky ? '' : undefined}
      className={cn(
        'mb-6',
        sticky &&
          'bg-background/80 z-[5] -mx-4 border-b px-4 py-3 backdrop-blur-md md:sticky md:top-[60px] md:-mx-8 md:px-8',
      )}
    >
      {crumb ? <div className="text-faint mb-1 text-xs">{crumb}</div> : null}
      <div className="flex flex-wrap items-center gap-3.5">
        {leading}
        <div className="min-w-0 flex-1 basis-80">
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="truncate text-[29px] leading-[1.28] font-[650] tracking-[-1.2px] max-md:text-[25px]">
              {title}
            </h1>
            {info ? (
              <InfoTip label={`About ${typeof title === 'string' ? title : 'this page'}`}>{info}</InfoTip>
            ) : null}
          </div>
          {meta ? <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px]">{meta}</div> : null}
        </div>
        {actions ? <div className="ml-auto flex flex-wrap items-center gap-[9px]">{actions}</div> : null}
      </div>
    </div>
  );
}

/** Main column plus a 340 px rail at 1280 px and wider; one column below that. */
export function RailGrid({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'grid grid-cols-1 gap-[22px] xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,1fr)]',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Stack({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex min-w-0 flex-col gap-4', className)}>{children}</div>;
}

export function Panel({
  children,
  className,
  ...rest
}: { children: ReactNode; className?: string } & React.ComponentProps<'section'>) {
  return (
    <section className={cn('bg-card min-w-0 rounded-[13px] border shadow-card', className)} {...rest}>
      {children}
    </section>
  );
}

export function PanelHeader({
  title,
  info,
  actions,
  className,
  id,
}: {
  title: ReactNode;
  info?: ReactNode;
  actions?: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <div
      className={cn('flex min-h-14 flex-wrap items-center gap-2 border-b px-5 py-3 max-md:px-4', className)}
    >
      <h2 id={id} className="text-base font-semibold tracking-[-0.4px]">
        {title}
      </h2>
      {info ? <InfoTip label={`About ${typeof title === 'string' ? title : 'this'}`}>{info}</InfoTip> : null}
      {actions ? <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function PanelBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('p-5 max-md:p-4', className)}>{children}</div>;
}

/** Key–value rows (`<dl>`), values wrapping anywhere. */
export function KeyValues({ rows, className }: { rows: [ReactNode, ReactNode][]; className?: string }) {
  return (
    <dl
      className={cn(
        'grid grid-cols-[minmax(0,130px)_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-[13px]',
        className,
      )}
    >
      {rows.map(([label, value], index) => (
        <div key={index} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="wrap-anywhere m-0 min-w-0">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A small set of mutually exclusive choices (pressed buttons, keyboard reachable). The chosen
 * one sits on a raised white pill that slides to the next choice (Animate UI Highlight).
 */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: ReactNode; disabled?: boolean; title?: string }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn('bg-panel-2 inline-flex gap-px rounded-[9px] border p-[3px]', className)}
    >
      <Highlight
        controlledItems
        value={value}
        className="bg-card shadow-control inset-0 rounded-md border"
        transition={{ type: 'spring', stiffness: 420, damping: 36 }}
      >
        {options.map((option) => (
          <HighlightItem key={option.value} value={option.value}>
            <button
              type="button"
              aria-pressed={option.value === value}
              disabled={option.disabled}
              title={option.title}
              onClick={() => onChange(option.value)}
              className={cn(
                'motion-control focus-visible:ring-ring/50 flex h-[29px] items-center gap-[7px] rounded-md px-[11px] text-[12.5px] font-[520] whitespace-nowrap outline-none focus-visible:ring-[3px] focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-50',
                option.value === value ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {option.label}
            </button>
          </HighlightItem>
        ))}
      </Highlight>
    </div>
  );
}

/** A number with a label, an optional delta line and a sparkline in the corner. */
export function KpiCard({
  label,
  value,
  delta,
  chart,
  className,
  valueClassName,
}: {
  label: ReactNode;
  value: ReactNode;
  delta?: ReactNode;
  chart?: ReactNode;
  className?: string;
  valueClassName?: string;
}) {
  return (
    <Panel
      className={cn('hover:border-line-2 relative flex flex-col overflow-hidden px-[17px] py-4', className)}
    >
      <span className="text-muted-foreground flex items-center gap-[7px] text-[13px] font-medium [&>svg]:size-4">
        {label}
      </span>
      <div className="flex min-w-0 flex-1 items-end justify-between gap-3">
        <div className="min-w-0">
          <span
            className={cn(
              'text-foreground mt-2 mb-0.5 block text-[27px] leading-tight font-[620] tracking-[-1.2px] tabular-nums max-md:text-[22px]',
              valueClassName,
            )}
          >
            {value}
          </span>
          {delta ? <span className="block text-[11.5px] font-medium">{delta}</span> : null}
        </div>
        {chart ? <div className="-mr-1 shrink-0 opacity-90 max-sm:hidden">{chart}</div> : null}
      </div>
    </Panel>
  );
}

/** A KPI delta against the previous period: up or down, coloured by whether that is good. */
export function Delta({
  current,
  previous,
  goodWhen = 'up',
  suffix = '',
  points = false,
}: {
  current: number | null;
  previous: number | null;
  goodWhen?: 'up' | 'down';
  suffix?: string;
  /** Compare rates in percentage points instead of relative change. */
  points?: boolean;
}) {
  if (current === null || previous === null || (!points && previous === 0)) {
    return <span className="text-muted-foreground">no earlier data</span>;
  }
  const change = points ? (current - previous) * 100 : ((current - previous) / previous) * 100;
  if (Math.abs(change) < 0.05) return <span className="text-muted-foreground">no change{suffix}</span>;
  const up = change > 0;
  const good = up === (goodWhen === 'up');
  const amount = points ? `${Math.abs(change).toFixed(1)} pts` : `${Math.round(Math.abs(change))}%`;
  return (
    <span data-delta={up ? 'up' : 'down'} className={good ? 'text-tone-ok-text' : 'text-tone-bad-text'}>
      <span aria-hidden="true">{up ? '▲' : '▼'}</span> <span className="sr-only">{up ? 'Up' : 'Down'} </span>
      {amount}
      {suffix}
    </span>
  );
}

/** A one-line empty state: a sentence and one action. */
export function EmptyLine({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="text-muted-foreground flex flex-wrap items-center justify-center gap-3 px-6 py-8 text-center text-sm">
      <span>{children}</span>
      {action}
    </div>
  );
}

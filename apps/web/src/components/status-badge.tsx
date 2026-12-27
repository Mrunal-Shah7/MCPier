// Badges and chips with one colour per meaning, used everywhere (Confirmed decision 2).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppWindowIcon } from 'lucide-react';
import type { CallOutcomeName, SearchFollowup, ServerStatus } from '@mcpier/shared';
import { FOLLOWUP_LABELS, OUTCOME_LABELS } from '@/lib/call-log';
import { OUTCOME_TONE, STATUS_TONE, TONE_BADGE, type Tone } from '@/lib/palette';
import { cn } from '@/lib/utils';

/** One label and one tone per status. */
export const STATUS_STYLES: Record<ServerStatus, { label: string; tone: Tone }> = {
  starting: { label: 'Starting', tone: STATUS_TONE.starting },
  ready: { label: 'Ready', tone: STATUS_TONE.ready },
  needs_auth: { label: 'Needs sign-in', tone: STATUS_TONE.needs_auth },
  error: { label: 'Error', tone: STATUS_TONE.error },
  crashed: { label: 'Crashed', tone: STATUS_TONE.crashed },
  stopped: { label: 'Stopped', tone: STATUS_TONE.stopped },
};

/** A small tinted badge with a dot. */
export function ToneBadge({
  tone,
  children,
  dot = true,
  className,
  dotClassName,
  dotKey,
  ...data
}: {
  tone: Tone;
  children: ReactNode;
  dot?: boolean;
  className?: string;
  dotClassName?: string | undefined;
  /** A new key replays the dot's animation. */
  dotKey?: number;
} & Record<`data-${string}`, string>) {
  return (
    <span
      {...data}
      data-tone={tone}
      className={cn(
        'inline-flex h-[23px] items-center gap-1.5 rounded-[7px] px-2 text-[11.5px] font-[520] whitespace-nowrap',
        TONE_BADGE[tone],
        className,
      )}
    >
      {dot ? (
        <span
          key={dotKey}
          aria-hidden="true"
          className={cn('size-1.5 shrink-0 rounded-full bg-current', dotClassName)}
        />
      ) : null}
      {children}
    </span>
  );
}

/**
 * Counts how often a value has changed since the component mounted, so a badge can replay its
 * change animation (by key) without animating on first paint.
 */
export function useChangeCount<T>(value: T): number {
  const previous = useRef(value);
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (previous.current !== value) {
      previous.current = value;
      setCount((current) => current + 1);
    }
  }, [value]);
  return count;
}

export function StatusBadge({ state, className }: { state: ServerStatus; className?: string }) {
  const style = STATUS_STYLES[state];
  const changes = useChangeCount(state);
  // A change settles the badge in (two class names in turn replay the animation without
  // remounting the badge) and sends one ring from its dot; "Starting" breathes.
  return (
    <ToneBadge
      tone={style.tone}
      data-status={state}
      className={cn(changes > 0 && (changes % 2 ? 'motion-settle' : 'motion-settle-again'), className)}
      dotKey={changes}
      dotClassName={cn(changes > 0 && 'motion-ping', state === 'starting' && 'motion-breathe')}
    >
      {style.label}
    </ToneBadge>
  );
}

/** `skill`: the row is a read of a skill, not a tool call. */
export function OutcomeBadge({ outcome, skill = false }: { outcome: CallOutcomeName; skill?: boolean }) {
  return (
    <ToneBadge tone={OUTCOME_TONE[outcome]} data-outcome={outcome}>
      {skill && outcome === 'not_found' ? 'Unknown skill' : OUTCOME_LABELS[outcome]}
    </ToneBadge>
  );
}

const FOLLOWUP_TONE: Record<SearchFollowup, Tone> = { hit: 'ok', miss: 'bad', none: 'off', pending: 'info' };

export function FollowupBadge({ followup }: { followup: SearchFollowup }) {
  return (
    <ToneBadge tone={FOLLOWUP_TONE[followup]} data-followup={followup} dot={false}>
      {FOLLOWUP_LABELS[followup]}
    </ToneBadge>
  );
}

const chip =
  'inline-flex h-5 items-center gap-1 rounded-[5px] border px-1.5 text-[11px] font-semibold tracking-wide whitespace-nowrap';

/** stdio in violet, HTTP in sky. */
export function TransportChip({ transport }: { transport: 'stdio' | 'http' }) {
  return (
    <span
      data-transport={transport}
      className={cn(
        chip,
        transport === 'stdio'
          ? 'border-tone-input/40 text-tone-input-text'
          : 'border-tone-info/40 text-tone-info-text',
      )}
    >
      {transport.toUpperCase()}
    </span>
  );
}

/** A `secret:<name>` reference; amber when the secret does not exist. */
export function SecretChip({
  name,
  prefix = '',
  missing = false,
}: {
  name: string;
  prefix?: string;
  missing?: boolean;
}) {
  return (
    <span
      className={cn(
        chip,
        'font-mono font-medium tracking-normal',
        missing ? 'border-tone-warn/40 text-tone-warn-text' : 'border-brand-line text-tone-ok-text',
      )}
    >
      {prefix}secret:{name}
    </span>
  );
}

/**
 * Cards in the chat (MCP Apps), in violet: on a call, the client was shown the tool's card; on a
 * server, its tools can send cards.
 */
export function CardChip({ title, label = 'Card' }: { title: string; label?: string }) {
  return (
    <span
      data-card="true"
      title={title}
      className={cn(chip, 'border-tone-input/40 text-tone-input-text shrink-0')}
    >
      <AppWindowIcon aria-hidden="true" className="size-3" />
      {label}
    </span>
  );
}

/** A neutral chip (scopes, tool names). */
export function Chip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn(chip, 'border-line-2 text-muted-foreground font-medium', className)}>{children}</span>
  );
}

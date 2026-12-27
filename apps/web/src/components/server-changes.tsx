// The server page's Changes tab (changes 029 and 028): each tool and skill, and the instructions, whose
// newest version the owner has not seen,
// old and new side by side. Everything here was written by the server: it is drawn as text, with
// invisible characters written out.
import { useMemo } from 'react';
import {
  CHANGE_KIND_LABELS,
  CHANGE_STATE_LABELS,
  CHANGES_UNAVAILABLE,
  comparisonOf,
  changedFields,
  DEFINITION_FIELD_LABELS,
  FIREWALL_RULE_LABELS,
  fullToolName,
  revealHidden,
  revealName,
  type ChangedField,
  type ChangeEntry,
  type ChangeState,
  type ChangeWarning,
  type ServerDetailResponse,
} from '@mcpier/shared';
import { TriangleAlertIcon } from 'lucide-react';
import { useMarkSeen, useNotifyChanges, useServerChanges } from '@/lib/changes';
import { changedLines, type MarkedLine } from '@/lib/line-diff';
import { useServerSkills, useSkillSwitch } from '@/lib/skills';
import { useToolToggle } from '@/lib/tool-toggle';
import { cn } from '@/lib/utils';
import { ErrorMessage, formatTime, LoadingRows } from '@/components/common';
import { EmptyLine, Panel, PanelBody, Stack } from '@/components/kit';
import { Chip, ToneBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

const STATE_TONES: Record<ChangeState, 'info' | 'warn' | 'off'> = {
  changed: 'warn',
  new: 'info',
  gone: 'off',
  back: 'off',
};

function Lines({ lines, side, label }: { lines: MarkedLine[]; side: 'old' | 'new'; label: string }) {
  return (
    <pre
      aria-label={label}
      className="wrap-anywhere bg-panel-2 m-0 max-h-96 overflow-y-auto rounded-lg border py-2 font-mono text-xs whitespace-pre-wrap"
    >
      {lines.map((line, index) => (
        <span
          key={index}
          data-changed={line.changed ? side : undefined}
          className={cn(
            'grid grid-cols-[1.25rem_minmax(0,1fr)] px-2',
            line.changed && (side === 'old' ? 'bg-tone-bad-soft' : 'bg-tone-ok-soft'),
          )}
        >
          <span aria-hidden="true" className="text-faint select-none">
            {line.changed ? (side === 'old' ? '−' : '+') : ''}
          </span>
          <span>{line.text || ' '}</span>
        </span>
      ))}
    </pre>
  );
}

/** One field of a definition: both versions side by side, or the only one there is. */
function Field({
  field: { field, before, after },
  headings,
  sides,
}: {
  field: ChangedField;
  headings: readonly [string, string];
  sides: 1 | 2;
}) {
  const name = DEFINITION_FIELD_LABELS[field];
  const plain = (text: string): MarkedLine[] =>
    text.split('\n').map((line) => ({ text: line, changed: false }));
  const [old, now] = useMemo(
    () => [before, after].map((text) => (text === undefined ? undefined : revealHidden(text))),
    [before, after],
  );
  const marked = useMemo(
    () => (sides === 2 ? changedLines(old ?? '', now ?? '') : undefined),
    [sides, old, now],
  );
  if (!marked) {
    return (
      <div className="space-y-1.5">
        <h4 className="m-0 text-xs font-semibold">{name}</h4>
        <Lines lines={plain(old ?? now ?? '')} side="new" label={name} />
      </div>
    );
  }
  const sideOf = (text: string | undefined, lines: MarkedLine[], side: 'old' | 'new', heading: string) => (
    <div className="min-w-0 space-y-1">
      <p className="text-faint m-0 text-[11.5px]">{heading}</p>
      {text === undefined ? (
        <p className="text-muted-foreground m-0 text-xs">None</p>
      ) : (
        <Lines lines={lines} side={side} label={`${name}, ${heading.toLowerCase()}`} />
      )}
    </div>
  );
  return (
    <div className="space-y-1.5">
      <h4 className="m-0 text-xs font-semibold">{name}</h4>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {sideOf(old, marked.before, 'old', headings[0])}
        {sideOf(now, marked.after, 'new', headings[1])}
      </div>
    </div>
  );
}

export function Warning({ title, warning }: { title: string; warning: ChangeWarning }) {
  return (
    <div
      role="note"
      className="border-tone-warn/30 bg-tone-warn-soft/40 flex gap-2.5 rounded-lg border p-3 text-sm"
    >
      <TriangleAlertIcon aria-hidden="true" className="text-tone-warn-text mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">
        <p className="m-0">
          {title}: {warning.rules.map((rule) => FIREWALL_RULE_LABELS[rule]).join('; ')}.
        </p>
        <ul className="m-0 mt-1 list-none space-y-0.5 p-0">
          {warning.passages.map((passage) => (
            <li key={passage} className="wrap-anywhere text-muted-foreground font-mono text-xs">
              {passage}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Entry({ server, entry, off }: { server: string; entry: ChangeEntry; off: boolean }) {
  const toggle = useToolToggle();
  const skillSwitch = useSkillSwitch(server);
  const { headings, sides, fields, note } = useMemo(() => comparisonOf(entry), [entry]);
  const isTool = entry.kind === 'tool';
  const name = entry.kind === 'instructions' ? CHANGE_KIND_LABELS.instructions : revealName(entry.name);
  const fullName = fullToolName(server, entry.name);
  return (
    <Panel
      aria-label={`${entry.kind === 'skill' ? 'Skill ' : ''}${name}, ${CHANGE_STATE_LABELS[entry.state].toLowerCase()}`}
    >
      <div className="flex flex-wrap items-center gap-2.5 border-b px-3.5 py-2.5">
        <h3 className="wrap-anywhere m-0 font-mono text-[13px] font-semibold">{name}</h3>
        {entry.kind === 'skill' ? <Chip>{CHANGE_KIND_LABELS.skill}</Chip> : null}
        <ToneBadge tone={STATE_TONES[entry.state]} dot={false}>
          {CHANGE_STATE_LABELS[entry.state]}
        </ToneBadge>
        <span className="text-faint text-xs">
          found {formatTime(entry.foundAt)}
          {entry.times > 1 ? ` · changed ${entry.times} times` : ''}
        </span>
        <span className="flex-1" />
        {entry.after && entry.kind !== 'instructions' ? (
          <>
            {off ? <span className="text-faint text-xs">Turned off</span> : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={toggle.isPending || skillSwitch.isPending}
              aria-label={`${off ? 'Turn on' : 'Turn off'} ${name}`}
              onClick={() =>
                isTool
                  ? toggle.mutate({ fullName, enable: off })
                  : skillSwitch.mutate({ skill: entry.name, on: off })
              }
            >
              {`Turn ${off ? 'on' : 'off'} ${entry.kind}`}
            </Button>
          </>
        ) : null}
      </div>
      <PanelBody className="space-y-4">
        {entry.warning ? <Warning title="Warning" warning={entry.warning} /> : null}
        {note ? <p className="text-muted-foreground m-0 text-sm">{note}</p> : null}
        {fields.map((field) => (
          <Field key={field.field} field={field} headings={headings} sides={sides} />
        ))}
        {entry.earlierWarning ? (
          <div className="space-y-3">
            <Warning title="An earlier version had a warning" warning={entry.earlierWarning.warning} />
            {changedFields(undefined, entry.earlierWarning.version).map((field) => (
              <Field key={field.field} field={field} headings={headings} sides={1} />
            ))}
          </div>
        ) : null}
      </PanelBody>
    </Panel>
  );
}

export function ChangesTab({ detail }: { detail: ServerDetailResponse }) {
  const name = detail.server.name;
  const changes = useServerChanges(name);
  const markSeen = useMarkSeen(name);
  const notices = useNotifyChanges(name);
  const skills = useServerSkills(name);
  const isOff = ({ kind, name: item }: ChangeEntry) =>
    kind === 'tool'
      ? // Not the tool's `enabled`: that is false for every tool of a disabled server.
        detail.config.disabledTools.includes(item)
      : skills.data?.skills.some((skill) => skill.name === item && skill.state !== 'on') === true;
  if (changes.isPending) return <LoadingRows label="Loading the changes" />;
  if (changes.error) return <ErrorMessage error={changes.error} title="Cannot load the changes" />;
  const { entries, revision, available, notify } = changes.data;
  return (
    <Stack>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="text-muted-foreground m-0 min-w-0 flex-1 basis-72 text-sm">
          What {name} changed since you last looked: its tools, its skills and its instructions. What changed
          keeps working.
        </p>
        <div className="flex items-center gap-2">
          <Switch
            id="silence-changes"
            checked={!notify}
            disabled={notices.isPending}
            onCheckedChange={(silent) => notices.mutate(!silent)}
          />
          <Label htmlFor="silence-changes">Don't notify me about this server</Label>
        </div>
        <Button
          type="button"
          size="sm"
          disabled={!available || entries.length === 0 || markSeen.isPending}
          onClick={() => markSeen.mutate(revision)}
        >
          Mark all as seen
        </Button>
      </div>
      {entries.length === 0 ? (
        <Panel>
          <EmptyLine>{available ? 'No changes since you last looked.' : CHANGES_UNAVAILABLE}</EmptyLine>
        </Panel>
      ) : null}
      {entries.map((entry) => (
        <Entry key={`${entry.kind} ${entry.name}`} server={name} entry={entry} off={isOff(entry)} />
      ))}
    </Stack>
  );
}

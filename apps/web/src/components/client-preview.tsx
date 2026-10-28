// What a client change will do, shown before anything is written (Sprint 10, decision 6): the
// names of the entries added, changed and removed, MCPier's own entries in full, and the notes.
// Never another entry's value: the gateway does not send them.
import type { ClientPlanPreview } from '@mcpier/shared';
import { AlertTriangleIcon, FilePlusIcon } from 'lucide-react';
import { ToneBadge } from '@/components/status-badge';

function Names({
  label,
  names,
  tone,
}: {
  label: string;
  names: string[];
  tone: 'ok' | 'info' | 'bad' | 'warn';
}) {
  if (names.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-preview={label.toLowerCase()}>
      <span className="text-muted-foreground w-20 shrink-0 text-xs">{label}</span>
      {names.map((name) => (
        <ToneBadge key={name} tone={tone} dot={false} className="font-mono">
          {name}
        </ToneBadge>
      ))}
    </div>
  );
}

export function ClientPreview({ preview }: { preview: ClientPlanPreview }) {
  const ours = Object.entries(preview.ours);
  return (
    <div className="space-y-3 text-[13px]" aria-label="Preview">
      <p className="text-faint wrap-anywhere m-0 font-mono text-[11.5px]">
        {preview.file}
        {preview.createsFile ? (
          <span className="text-tone-info-text ml-2 inline-flex items-center gap-1 font-sans">
            <FilePlusIcon aria-hidden="true" className="size-3.5" />
            new file
          </span>
        ) : null}
      </p>
      {preview.nothingToDo ? (
        <p className="m-0">Nothing to change: already set up.</p>
      ) : (
        <div className="space-y-1.5">
          <Names label="Added" names={preview.added} tone="ok" />
          <Names label="Changed" names={preview.changed} tone="info" />
          <Names label="Removed" names={preview.removed} tone="bad" />
        </div>
      )}
      {preview.replaced.length > 0 ? (
        <p
          role="alert"
          className="border-tone-warn/35 bg-tone-warn-soft text-tone-warn-text m-0 flex items-start gap-2 rounded-lg border px-3 py-2"
        >
          <AlertTriangleIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            Changed since; will be replaced: <b className="font-mono">{preview.replaced.join(', ')}</b>
          </span>
        </p>
      ) : null}
      {ours.length > 0 ? (
        <pre className="wrap-anywhere bg-panel-2 m-0 max-h-56 overflow-auto rounded-lg border p-3 font-mono text-[11.5px] whitespace-pre-wrap">
          {ours.map(([name, value]) => `"${name}": ${JSON.stringify(value, null, 2)}`).join('\n')}
        </pre>
      ) : null}
      {preview.notes.map((note) => (
        <p key={note} className="text-muted-foreground m-0">
          {note}
        </p>
      ))}
      <p className="text-muted-foreground m-0" data-restart>
        Then: {preview.restart}
      </p>
    </div>
  );
}

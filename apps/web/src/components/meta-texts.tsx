// Settings → Tools & search → Texts for the model (change 033): what MCPier's own tools and its
// instructions tell the model, as clients get them now, and the owner's own words in their place. Each
// text is saved on its own and at once; the page's save bar has no part in it. One is edited at a time.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDownIcon } from 'lucide-react';
import {
  DASHBOARD_API_PATHS,
  META_TEXT_MAX,
  revealHidden,
  type MetaText,
  type MetaTextName,
  type SettingsUpdateResponse,
} from '@mcpier/shared';
import { api } from '@/lib/api';
import { queryKeys, useMetaTexts } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { ConfirmDialog, ErrorMessage, LoadingRows } from '@/components/common';
import { Panel, PanelBody, PanelHeader } from '@/components/kit';
import { ToneBadge } from '@/components/status-badge';
import { useToast } from '@/components/toaster';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Textarea } from '@/components/ui/textarea';

const labelOf = (name: MetaTextName) => (name === 'instructions' ? 'Instructions' : name);

/** A text as clients get it, with its line breaks, and with whatever is hidden in it written out. */
function Shown({ label, children }: { label: string; children: string }) {
  return (
    <p
      aria-label={label}
      className="wrap-anywhere bg-panel-2 m-0 rounded-lg border p-3 text-[13px] whitespace-pre-wrap"
    >
      {revealHidden(children)}
    </p>
  );
}

function Disclosure({ label, of, children }: { label: string; of: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="-ml-2 px-2" aria-label={`${label}, ${of}`}>
          <ChevronDownIcon aria-hidden="true" className={cn('motion-state', open ? '' : '-rotate-90')} />
          {label}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="pt-1.5">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function Inputs({ schema }: { schema: Record<string, unknown> }) {
  const properties = Object.entries((schema.properties ?? {}) as Record<string, { description?: string }>);
  const required = (schema.required ?? []) as string[];
  if (properties.length === 0) return <p className="text-muted-foreground m-0 text-xs">No inputs.</p>;
  return (
    <ul className="m-0 list-none space-y-1.5 p-0 text-xs">
      {properties.map(([name, { description }]) => (
        <li key={name} className="wrap-anywhere">
          <span className="font-mono font-semibold">{name}</span>
          {required.includes(name) ? <span className="text-muted-foreground"> required</span> : null}
          {description ? <span className="text-muted-foreground block">{description}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function problemOf(text: string): string | undefined {
  const { length } = text.trim();
  if (length === 0) return 'Write a text, or use Restore default.';
  return length > META_TEXT_MAX ? 'At most 2,000 characters.' : undefined;
}

function Editor({
  text,
  live,
  busy,
  onSave,
  onCancel,
  onDirty,
}: {
  /** The text as it was when Edit was pressed: what the box starts with. */
  text: MetaText;
  /** The text clients get now; another page may have changed it since. */
  live: string;
  busy: boolean;
  onSave: (value: string) => void;
  onCancel: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const id = useId();
  const [value, setValue] = useState(text.text);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => box.current?.focus(), []);
  const trimmed = value.trim();
  const problem = problemOf(value);
  const changed = trimmed !== live;
  const dirty = changed && trimmed !== text.text;
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  return (
    <div className="space-y-2">
      <Textarea
        ref={box}
        aria-label={`Text of ${labelOf(text.name)}`}
        aria-describedby={id}
        aria-invalid={problem !== undefined}
        className="min-h-28"
        value={value}
        disabled={busy}
        onChange={(event) => setValue(event.target.value)}
      />
      <div id={id} className="space-y-1 text-xs">
        <p className="text-faint m-0">
          {(META_TEXT_MAX - trimmed.length).toLocaleString('en-US')} characters left
        </p>
        {problem ? (
          <p className="text-tone-bad-text m-0" role="alert">
            {problem}
          </p>
        ) : null}
      </div>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          disabled={busy || problem !== undefined || !changed}
          onClick={() => onSave(trimmed)}
        >
          {busy ? 'Saving…' : 'Save'}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

export function MetaTextsPanel({ onDirty }: { onDirty: (dirty: boolean) => void }) {
  const query = useMetaTexts();
  const client = useQueryClient();
  const { notify } = useToast();
  /** The text being edited, as it was when Edit was pressed: a refetch never changes it. */
  const [editing, setEditing] = useState<MetaText | undefined>();
  const [restoring, setRestoring] = useState<MetaTextName | undefined>();
  /** The text whose Edit button gets the focus, once its Save, Cancel or Restore default is gone. */
  const refocus = useRef<MetaTextName | undefined>(undefined);
  const editButtons = useRef(new Map<MetaTextName, HTMLButtonElement>());
  const save = useMutation({
    mutationFn: ({ name, text }: { name: MetaTextName; text: string | null }) =>
      api.patch<SettingsUpdateResponse>(DASHBOARD_API_PATHS.settings, { metaDescriptions: { [name]: text } }),
    onSuccess: async (response, { name, text }) => {
      client.setQueryData(queryKeys.settings, { settings: response.settings });
      await client.invalidateQueries({ queryKey: queryKeys.metaTexts });
      if (text !== null) setEditing(undefined);
      refocus.current = name;
      notify(
        'success',
        text === null ? `${labelOf(name)}: MCPier's own text is back.` : `${labelOf(name)} saved.`,
      );
    },
  });

  const listed = query.data?.texts ?? [];
  const hidden = editing && !listed.some((text) => text.name === editing.name) ? editing : undefined;
  const texts = hidden ? [...listed, hidden] : listed;
  const locked = editing !== undefined || save.isPending;
  useEffect(() => {
    if (locked || !refocus.current) return;
    editButtons.current.get(refocus.current)?.focus();
    refocus.current = undefined;
  }, [locked]);

  return (
    <Panel aria-label="Texts for the model">
      <PanelHeader title="Texts for the model" />
      <PanelBody className="space-y-4">
        <div className="text-muted-foreground space-y-1 text-xs">
          <p className="m-0">Clients get these texts. They may need to reconnect to see a change.</p>
          {query.data?.anyEdited ? (
            <p className="m-0">
              An edited text stays the same in every Code mode. Name only tools that clients see.
            </p>
          ) : null}
        </div>
        {query.error ? (
          <ErrorMessage error={query.error} title="Cannot load the texts" />
        ) : query.data ? null : (
          <LoadingRows label="Loading the texts" />
        )}
        {texts.length > 0 ? (
          <ul className="m-0 list-none divide-y p-0">
            {texts.map((text) => {
              const label = labelOf(text.name);
              const open = editing?.name === text.name;
              return (
                <li key={text.name} aria-label={label} className="space-y-2.5 py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3
                      className={cn(
                        'm-0 text-sm font-semibold',
                        text.name === 'instructions' ? '' : 'font-mono',
                      )}
                    >
                      {label}
                    </h3>
                    {text.title ? <span className="text-muted-foreground text-xs">{text.title}</span> : null}
                    {text.edited ? <ToneBadge tone="info">Edited</ToneBadge> : null}
                    {open ? null : (
                      <div className="ml-auto flex flex-wrap gap-2">
                        {text.edited ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={`Restore default for ${label}`}
                            disabled={locked}
                            onClick={() => setRestoring(text.name)}
                          >
                            Restore default
                          </Button>
                        ) : null}
                        <Button
                          ref={(button) => {
                            if (button) editButtons.current.set(text.name, button);
                            else editButtons.current.delete(text.name);
                          }}
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`Edit ${label}`}
                          disabled={locked}
                          onClick={() => {
                            save.reset();
                            setEditing(text);
                          }}
                        >
                          Edit
                        </Button>
                      </div>
                    )}
                  </div>
                  {text.name === 'instructions' && query.data?.fixed ? (
                    <div className="space-y-1.5">
                      <p className="text-muted-foreground m-0 text-xs">MCPier always sends this first:</p>
                      <Shown label="Fixed text">{query.data.fixed}</Shown>
                    </div>
                  ) : null}
                  {text === hidden ? (
                    <p className="text-tone-warn-text m-0 text-xs" role="status">
                      Clients do not see this tool in the current Code mode.
                    </p>
                  ) : null}
                  {open ? (
                    <Editor
                      text={editing}
                      live={text.text}
                      busy={save.isPending}
                      onSave={(value) => save.mutate({ name: text.name, text: value })}
                      onCancel={() => {
                        save.reset();
                        refocus.current = text.name;
                        setEditing(undefined);
                      }}
                      onDirty={onDirty}
                    />
                  ) : (
                    <Shown label={`Text of ${label}`}>{text.text}</Shown>
                  )}
                  {save.error && save.variables?.name === text.name ? (
                    <ErrorMessage error={save.error} title="Could not save the text" />
                  ) : null}
                  {text.edited || text.inputSchema ? (
                    <div className="space-y-1">
                      {text.edited ? (
                        <Disclosure label="Show MCPier's own text" of={label}>
                          <Shown label={`MCPier's own text of ${label}`}>{text.own}</Shown>
                        </Disclosure>
                      ) : null}
                      {text.inputSchema ? (
                        <Disclosure label="Inputs" of={label}>
                          <Inputs schema={text.inputSchema} />
                        </Disclosure>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        <p className="text-faint m-0 text-xs">
          Clients that show cards also get servers' card tools, listed on the{' '}
          <Link to="/tools" className="text-foreground underline">
            Tools page
          </Link>
          .
        </p>
      </PanelBody>
      <ConfirmDialog
        open={restoring !== undefined}
        onOpenChange={(open) => !open && setRestoring(undefined)}
        title="Go back to MCPier's own text?"
        description="Yours is deleted."
        confirmLabel="Restore default"
        onConfirm={() => {
          if (restoring) save.mutate({ name: restoring, text: null });
          setRestoring(undefined);
        }}
      />
    </Panel>
  );
}

// The Clients page (Sprint 10, decision 19; replaces Connect): one card per client with its
// state, Apply (a dialog with the profiles and the preview), Import…, and the manual snippets;
// a rail with the change history (Undo) and each client's backups (Restore). Every write is
// previewed and confirmed; MCPier never restarts a client, so the card says what to do.
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  CLIENT_LABELS,
  DEFAULT_PROFILE,
  type ClientChange,
  type ClientPlanPreview,
  type ClientStatus,
} from '@mcpier/shared';
import { CheckIcon, DownloadIcon, HistoryIcon, RotateCcwIcon, Undo2Icon, XIcon } from 'lucide-react';
import { describeError } from '@/lib/api';
import {
  ENTRY_STATE_LABELS,
  ENTRY_STATE_TONES,
  FileChangedError,
  planApply,
  planRestore,
  planUndo,
  useClientBackups,
  useClientHistory,
  useClients,
  useConfirmPlan,
} from '@/lib/clients';
import { ClientPreview } from '@/components/client-preview';
import { ManualSetupSection } from '@/pages/connect';
import { CopyButton, ErrorMessage, formatRelative, LoadingRows } from '@/components/common';
import { EmptyLine, PageTitle, Panel, PanelBody, PanelHeader } from '@/components/kit';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ProfileChecks } from '@/components/server-profiles';
import { Chip, ToneBadge } from '@/components/status-badge';
import { useToast } from '@/components/toaster';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/** The old Connect URL opens the Clients page's Manual setup tab (with its query string). */
export function ConnectRedirect() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  params.set('tab', 'manual');
  return <Navigate to={`/clients?${params.toString()}`} replace />;
}

const CLIENT_TABS = [
  ['applications', 'Applications'],
  ['manual', 'Manual setup'],
  ['history', 'History'],
] as const;
type ClientTab = (typeof CLIENT_TABS)[number][0];

const KIND_LABELS = { apply: 'Apply', import: 'Import', undo: 'Undo', restore: 'Restore' } as const;

/** A preview waiting for confirmation, from any of the four actions. */
interface PendingPlan {
  title: string;
  preview: ClientPlanPreview;
  /** Shown above a fresh preview after the file changed. */
  changedNote?: string;
}

/** Confirms a previewed plan; a second confirmation when it needs one. */

/**
 * A config path as Windows names its folders (`%APPDATA%\Claude\…`), so it fits on one line; the
 * full path is in the tooltip and is what Copy copies.
 */
export function shortPath(file: string): string {
  const named = file
    .replace(/^[a-z]:\\users\\[^\\]+\\appdata\\roaming(?=\\)/i, '%APPDATA%')
    .replace(/^[a-z]:\\users\\[^\\]+\\appdata\\local(?=\\)/i, '%LOCALAPPDATA%')
    .replace(/^[a-z]:\\users\\[^\\]+(?=\\)/i, '%USERPROFILE%');
  // On Linux.
  if (named.startsWith('/')) return named.replace(/^\/(?:home\/[^/]+|root)(?=\/)/, '~');
  // A deep folder keeps its start and the last two parts (the app's folder and the file).
  const parts = named.split('\\');
  return parts.length > 5 ? [parts[0], '…', ...parts.slice(-2)].join('\\') : named;
}
function PlanDialog({
  plan,
  onClose,
  onDone,
}: {
  plan: PendingPlan | undefined;
  onClose: () => void;
  onDone: (change: ClientChange, restart: string) => void;
}) {
  const confirm = useConfirmPlan();
  const [acknowledged, setAcknowledged] = useState(false);
  const [current, setCurrent] = useState<PendingPlan | undefined>(plan);
  useEffect(() => {
    setCurrent(plan);
    setAcknowledged(false);
    confirm.reset();
    // Reset when a new plan opens.
  }, [plan]);
  if (!current) return null;
  const { preview } = current;
  const destructive = preview.kind === 'restore';
  const run = () =>
    confirm.mutate(
      { preview, acknowledge: preview.needsAcknowledge && acknowledged },
      {
        onSuccess: (done) => onDone(done.change, done.restart),
        onError: (error) => {
          if (error instanceof FileChangedError) {
            setCurrent({ ...current, preview: error.preview, changedNote: error.message });
            setAcknowledged(false);
          }
        },
      },
    );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{current.title}</DialogTitle>
          <DialogDescription>
            Nothing is written until you confirm. A backup is taken first.
          </DialogDescription>
        </DialogHeader>
        {current.changedNote ? (
          <p role="status" className="text-tone-warn-text m-0 text-sm">
            {current.changedNote}
          </p>
        ) : null}
        <ClientPreview preview={preview} />
        {preview.needsAcknowledge ? (
          <label className="flex items-start gap-2 text-[13px]">
            <Checkbox
              checked={acknowledged}
              onCheckedChange={(on) => setAcknowledged(on === true)}
              aria-label={destructive ? 'Replace the whole file' : 'Replace the entries changed since'}
            />
            <span>
              {destructive
                ? 'Replace the whole file with this backup.'
                : 'Replace the entries changed since.'}
            </span>
          </label>
        ) : null}
        {confirm.error && !(confirm.error instanceof FileChangedError) ? (
          <ErrorMessage error={confirm.error} title="Nothing was changed" />
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={destructive ? 'destructive' : 'default'}
            disabled={preview.nothingToDo || confirm.isPending || (preview.needsAcknowledge && !acknowledged)}
            onClick={run}
          >
            {destructive ? <RotateCcwIcon aria-hidden="true" /> : <CheckIcon aria-hidden="true" />}
            {destructive ? 'Restore' : preview.kind === 'undo' ? 'Undo' : 'Confirm'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Apply: the profiles (and recognised entries under other names), with a live preview. */
function ApplyDialog({
  client,
  onClose,
  onDone,
}: {
  client: ClientStatus;
  onClose: () => void;
  onDone: (change: ClientChange, restart: string) => void;
}) {
  const confirm = useConfirmPlan();
  const [profiles, setProfiles] = useState<string[]>([DEFAULT_PROFILE]);
  const others = client.entries.filter((entry) => entry.otherName);
  const [entries, setEntries] = useState<string[]>([]);
  const preview = useQuery({
    queryKey: ['client-plan', 'apply', client.client, profiles, entries],
    queryFn: () => planApply(client.client, { profiles, entries }),
    enabled: profiles.length > 0 || entries.length > 0,
    staleTime: 0,
    gcTime: 0,
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Apply to {client.label}</DialogTitle>
          <DialogDescription>One MCPier entry per profile.</DialogDescription>
        </DialogHeader>
        <ProfileChecks
          value={profiles}
          onChange={setProfiles}
          idPrefix={`apply-${client.client}`}
          includeDefault
        />
        {others.length > 0 ? (
          <div className="space-y-1.5 text-[13px]">
            <p className="text-muted-foreground m-0 text-xs">Also points at MCPier, under another name:</p>
            {others.map((entry) => (
              <label key={entry.name} className="flex items-center gap-2">
                <Checkbox
                  checked={entries.includes(entry.name)}
                  onCheckedChange={(on) =>
                    setEntries((current) =>
                      on === true ? [...current, entry.name] : current.filter((name) => name !== entry.name),
                    )
                  }
                />
                <span className="font-mono">{entry.name}</span>
                <ToneBadge tone={ENTRY_STATE_TONES[entry.state]}>{ENTRY_STATE_LABELS[entry.state]}</ToneBadge>
              </label>
            ))}
          </div>
        ) : null}
        {preview.isFetching && !preview.data ? <LoadingRows rows={2} label="Preparing the preview" /> : null}
        {preview.error ? <ErrorMessage error={preview.error} title="Cannot apply" /> : null}
        {preview.data ? <ClientPreview preview={preview.data} /> : null}
        {confirm.error ? (
          <ErrorMessage
            error={confirm.error}
            title={
              confirm.error instanceof FileChangedError
                ? 'The file changed; check the new preview'
                : 'Nothing was changed'
            }
          />
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!preview.data || preview.data.nothingToDo || preview.isFetching || confirm.isPending}
            onClick={() =>
              preview.data &&
              confirm.mutate(
                { preview: preview.data },
                {
                  onSuccess: (done) => onDone(done.change, done.restart),
                  onError: (error) => {
                    if (error instanceof FileChangedError) void preview.refetch();
                  },
                },
              )
            }
          >
            <CheckIcon aria-hidden="true" />
            Apply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The built-in letter tile: no brand logo is fetched. */
function ClientTile({ label }: { label: string }) {
  return (
    <span
      aria-hidden="true"
      className="bg-panel-3 grid size-[26px] place-items-center rounded-md text-[12px] font-bold"
    >
      {label.charAt(0)}
    </span>
  );
}

const DAY = 86_400_000;

function ClientCard({
  client,
  onApply,
  onManual,
  restartShown,
  onDismissRestart,
}: {
  client: ClientStatus;
  onApply: () => void;
  onManual: () => void;
  restartShown: boolean;
  onDismissRestart: () => void;
}) {
  const canWrite = client.found && client.state === 'ok' && !client.blocked;
  if (client.unavailable) {
    return (
      <Panel data-client={client.client} aria-label={client.label}>
        <div className="flex flex-wrap items-center gap-2 border-b px-3.5 py-2.5">
          <ClientTile label={client.label} />
          <h2 className="text-[13px] font-semibold">{client.label}</h2>
          <ToneBadge tone="off">Not available</ToneBadge>
        </div>
        <p className="text-muted-foreground m-0 px-3.5 py-3 text-[13px]">{client.unavailable}</p>
      </Panel>
    );
  }
  // An app MCPier can't find gets the one action that can work: the snippet to paste by hand.
  const missing = client.state === 'not_found';
  return (
    <Panel data-client={client.client} aria-label={client.label}>
      <div className="flex flex-wrap items-center gap-2 border-b px-3.5 py-2.5">
        <ClientTile label={client.label} />
        <h2 className="text-[13px] font-semibold">{client.label}</h2>
        {client.state === 'not_found' ? (
          <ToneBadge tone="off">Not found</ToneBadge>
        ) : client.state === 'unreadable' ? (
          <ToneBadge tone="warn">Unreadable</ToneBadge>
        ) : client.state === 'guarded' ? (
          <ToneBadge tone="off">Not checked</ToneBadge>
        ) : null}
        <span className="flex-1" />
        {missing ? (
          <Button type="button" size="sm" variant="outline" onClick={onManual}>
            Manual setup
          </Button>
        ) : (
          <>
            <Button type="button" size="sm" disabled={!canWrite} onClick={onApply}>
              Apply…
            </Button>
            {canWrite && client.servers.length > 0 ? (
              <Button type="button" size="sm" variant="outline" asChild>
                <Link to={`/clients/${client.client}/import`}>
                  <DownloadIcon aria-hidden="true" />
                  Import {client.servers.length} {client.servers.length === 1 ? 'server' : 'servers'}…
                </Link>
              </Button>
            ) : null}
          </>
        )}
      </div>
      <PanelBody className="space-y-3">
        <div className="flex items-start gap-2">
          <code className="text-faint min-w-0 flex-1 truncate font-mono text-[11.5px]" title={client.file}>
            {shortPath(client.file)}
          </code>
          <CopyButton text={client.file} label={`Copy the ${client.label} config path`} />
        </div>
        {client.client === 'opencode' && client.otherFiles.length > 0 ? (
          <p className="text-muted-foreground wrap-anywhere m-0 text-xs">
            OpenCode also has <code className="font-mono">{shortPath(client.otherFiles[0]!)}</code>; MCPier
            leaves it alone.
          </p>
        ) : null}
        {client.state === 'unreadable' && client.parseError ? (
          <p className="text-tone-warn-text m-0 text-[13px]">
            Doesn't parse at line {client.parseError.line}, column {client.parseError.column}. MCPier won't
            change it.
          </p>
        ) : null}
        {client.blocked ? <p className="text-tone-warn-text m-0 text-[13px]">{client.blocked}</p> : null}
        {client.state === 'ok' ? (
          <ul className="m-0 list-none space-y-1.5 p-0">
            {client.entries.map((entry) => (
              <li
                key={entry.name}
                className="flex flex-wrap items-center gap-2 text-[13px]"
                data-entry={entry.name}
              >
                <span className="font-mono">{entry.name}</span>
                {entry.profile !== DEFAULT_PROFILE ? <Chip>{entry.profile}</Chip> : null}
                <ToneBadge tone={ENTRY_STATE_TONES[entry.state]} data-state={entry.state}>
                  {ENTRY_STATE_LABELS[entry.state]}
                </ToneBadge>
                {entry.reasons.length > 0 ? (
                  <span className="text-muted-foreground w-full text-xs">{entry.reasons.join('; ')}</span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {restartShown ? (
          <p
            role="note"
            className="border-tone-info/35 bg-tone-info-soft text-tone-info-text m-0 flex items-start gap-2 rounded-lg border px-3 py-2 text-[13px]"
          >
            <span className="flex-1">{client.restart}</span>
            <button type="button" aria-label="Dismiss" onClick={onDismissRestart} className="shrink-0">
              <XIcon aria-hidden="true" className="size-4" />
            </button>
          </p>
        ) : null}
      </PanelBody>
    </Panel>
  );
}

function Backups({ client, onRestore }: { client: ClientStatus; onRestore: (backup: string) => void }) {
  const backups = useClientBackups(client.client);
  const list = backups.data?.backups ?? [];
  if (list.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className="m-0 text-xs font-semibold">{client.label}</p>
      <ul className="m-0 list-none space-y-1 p-0">
        {list.slice(0, 5).map((backup) => (
          <li key={backup.name} className="flex items-center gap-2 text-xs" data-backup={backup.name}>
            <span className="text-muted-foreground flex-1">{formatRelative(backup.at)}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => onRestore(backup.name)}>
              Restore…
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function HistoryPanel({
  clients,
  onUndo,
  onRestore,
}: {
  clients: ClientStatus[];
  onUndo: (change: ClientChange) => void;
  onRestore: (client: ClientStatus, backup: string) => void;
}) {
  const history = useClientHistory();
  const changes = history.data?.changes ?? [];
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[1.4fr_1fr]">
      <Panel aria-labelledby="client-history">
        <PanelHeader
          id="client-history"
          title="History"
          info="Every change MCPier made to a client's config, newest first. Undo reverses one change on the file as it is now."
        />
        <PanelBody className="space-y-4">
          {history.isPending ? (
            <LoadingRows rows={2} label="Loading the history" />
          ) : changes.length === 0 ? (
            <EmptyLine>No changes yet.</EmptyLine>
          ) : (
            <ul className="m-0 list-none space-y-2 p-0">
              {changes.slice(0, 20).map((change) => (
                <li key={change.id} className="flex items-start gap-2 text-[13px]" data-change={change.id}>
                  <HistoryIcon aria-hidden="true" className="text-faint mt-0.5 size-4 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <b>{KIND_LABELS[change.kind]}</b> · {CLIENT_LABELS[change.client]}
                    <span className="text-muted-foreground block text-xs">
                      {formatRelative(change.at)}
                      {[
                        ...change.added.map((name) => ` +${name}`),
                        ...change.changed.map((name) => ` ~${name}`),
                        ...change.removed.map((name) => ` −${name}`),
                      ].join('')}
                    </span>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onUndo(change)}
                    aria-label={`Undo change ${change.id}`}
                  >
                    <Undo2Icon aria-hidden="true" />
                    Undo
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </PanelBody>
      </Panel>
      <Panel aria-labelledby="client-backups">
        <PanelHeader
          id="client-backups"
          title="Backups"
          info="Taken before each change MCPier makes to a client's config. Restore puts one back."
        />
        <PanelBody className="space-y-3">
          {clients.map((client) => (
            <Backups key={client.client} client={client} onRestore={(backup) => onRestore(client, backup)} />
          ))}
        </PanelBody>
      </Panel>
    </div>
  );
}

export function ClientsPage() {
  const clients = useClients();
  const { notify } = useToast();
  const [applying, setApplying] = useState<ClientStatus | undefined>();
  const [plan, setPlan] = useState<PendingPlan | undefined>();
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [shownFor, setShownFor] = useState<Set<string>>(new Set());
  const [manualFor, setManualFor] = useState<string | undefined>();
  const [params, setParams] = useSearchParams();
  const tab = CLIENT_TABS.find(([value]) => value === params.get('tab'))?.[0] ?? 'applications';
  const showTab = (next: ClientTab) => {
    const updated = new URLSearchParams(params);
    if (next === 'applications') updated.delete('tab');
    else updated.set('tab', next);
    setParams(updated, { replace: true });
  };
  const now = Date.now();

  const open = async (title: string, load: () => Promise<ClientPlanPreview>) => {
    try {
      setPlan({ title, preview: await load() });
    } catch (error) {
      notify('error', 'Cannot prepare the change', describeError(error).message);
    }
  };
  const undo = (change: ClientChange) =>
    open(`Undo in ${CLIENT_LABELS[change.client]}`, () => planUndo(change.id));
  // Undo from the Import page's toast arrives as navigation state.
  const location = useLocation();
  const navigate = useNavigate();
  const pendingUndo = (location.state as { undo?: string } | null)?.undo;
  useEffect(() => {
    if (!pendingUndo) return;
    void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    void open('Undo the import', () => planUndo(pendingUndo));
    // Once per navigation.
  }, [pendingUndo]);
  const done = (change: ClientChange, restart: string) => {
    setPlan(undefined);
    setShownFor((current) => new Set([...current, change.id]));
    notify('success', `${KIND_LABELS[change.kind]}: ${CLIENT_LABELS[change.client]} changed`, restart, {
      label: 'Undo',
      onClick: () => void undo(change),
    });
  };

  return (
    <>
      <PageTitle
        title="Clients"
        info="Point your AI apps at MCPier. Apply writes the app's config for you after showing the change and keeping a backup, and can be undone. MCPier never restarts an app."
      />
      <Tabs value={tab} onValueChange={(value) => showTab(value as ClientTab)}>
        <TabsList className="mb-2">
          {CLIENT_TABS.map(([value, label]) => (
            <TabsTrigger key={value} value={value}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="applications">
          {clients.isPending ? (
            <LoadingRows label="Loading clients" />
          ) : clients.error ? (
            <ErrorMessage error={clients.error} title="Cannot load the clients" />
          ) : (
            <div className="grid grid-cols-1 gap-4 2xl:grid-cols-2">
              {clients.data.clients.map((client) => {
                const last = client.lastChange;
                const restartShown =
                  !!last &&
                  !dismissed.has(last.id) &&
                  (shownFor.has(last.id) || now - Date.parse(last.at) < DAY);
                return (
                  <ClientCard
                    key={client.client}
                    client={client}
                    onApply={() => setApplying(client)}
                    onManual={() => {
                      setManualFor(client.client);
                      showTab('manual');
                    }}
                    restartShown={restartShown}
                    onDismissRestart={() => last && setDismissed((current) => new Set([...current, last.id]))}
                  />
                );
              })}
            </div>
          )}
        </TabsContent>
        <TabsContent value="manual">
          <ManualSetupSection selected={manualFor} onSelect={setManualFor} />
        </TabsContent>
        <TabsContent value="history">
          {clients.isPending ? (
            <LoadingRows label="Loading clients" />
          ) : clients.error ? (
            <ErrorMessage error={clients.error} title="Cannot load the clients" />
          ) : (
            <HistoryPanel
              clients={clients.data.clients}
              onUndo={(change) => void undo(change)}
              onRestore={(client, backup) =>
                void open(`Restore ${client.label}`, () => planRestore(client.client, backup))
              }
            />
          )}
        </TabsContent>
      </Tabs>
      {applying ? (
        <ApplyDialog
          client={applying}
          onClose={() => setApplying(undefined)}
          onDone={(change, restart) => {
            setApplying(undefined);
            done(change, restart);
          }}
        />
      ) : null}
      <PlanDialog plan={plan} onClose={() => setPlan(undefined)} onDone={done} />
    </>
  );
}

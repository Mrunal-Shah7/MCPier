// The MCP registry in the dashboard (Sprint 10, decisions 14 to 17 and 20): the From registry tab
// (search or recently updated servers, results with their icon and an Added marker, More details
// opening inside the row with links that open in a new tab, Add, Load more, the hidden count), the
// provenance line and update note on Server detail, the update badge, and the Update dialog.
// Nothing here loads anything from the registry or a server's site: the gateway answers, icons
// included.
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpCircleIcon,
  BadgeCheckIcon,
  ChevronDownIcon,
  ExternalLinkIcon,
  SearchIcon,
} from 'lucide-react';
import {
  API_PATHS,
  proposedSecretName,
  REGISTRY_API_PATHS,
  type RegistryOptionKind,
  type RegistryPrefillResponse,
  type RegistryProvenance,
  type RegistryResult,
  type RegistryUpdatePlan,
} from '@mcpier/shared';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/queries';
import {
  planRegistryUpdate,
  prefillFromRegistry,
  registryIconUrl,
  registryKeys,
  useRegistryList,
  useRegistryServer,
  useRegistryUpdates,
  useRegistryVersions,
} from '@/lib/registry';
import { ErrorMessage, LoadingRows } from '@/components/common';
import { EmptyLine, Panel, PanelBody, PanelHeader, Segmented } from '@/components/kit';
import { ServerTile } from '@/components/server-tile';
import { Chip, ToneBadge } from '@/components/status-badge';
import { useToast } from '@/components/toaster';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SecretInput } from '@/components/ui/secret-input';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';

const KIND_LABELS: Record<RegistryOptionKind, string> = { remote: 'Remote', npm: 'npm', pypi: 'PyPI' };

/** The registry name with its publisher namespace set apart. */
export function RegistryName({ name, className }: { name: string; className?: string }) {
  const slash = name.indexOf('/');
  return (
    <span className={cn('font-mono', className)}>
      {slash === -1 ? (
        name
      ) : (
        <>
          <span className="text-faint">{name.slice(0, slash + 1)}</span>
          {name.slice(slash + 1)}
        </>
      )}
    </span>
  );
}

/** The publisher is known to be the product's maker (change 046). */
function OfficialBadge() {
  return (
    <span title="Published by the maker of the product">
      <ToneBadge tone="info" dot={false}>
        <BadgeCheckIcon aria-hidden="true" className="size-3.5" />
        Official
      </ToneBadge>
    </span>
  );
}

/** At most this many registry icons load at once, so the browser keeps connections for the API (TR-019). */
const ICON_SLOTS = 2;
const ICON_RETRY_MS = 3_000;
let iconsLoading = 0;
const iconQueue: (() => void)[] = [];

/**
 * A turn to load one icon. Released when it loads, fails or leaves the page; leaving the
 * registry tab removes the images, so their slots (and the browser's connections) free up.
 */
function useIconSlot(src: string | undefined): { granted: boolean; release: () => void } {
  const [granted, setGranted] = useState(false);
  const held = useRef(false);
  const release = useCallback(() => {
    if (!held.current) return;
    held.current = false;
    iconsLoading--;
    iconQueue.shift()?.();
  }, []);
  useEffect(() => {
    if (!src) return;
    let waiting: (() => void) | undefined;
    const take = () => {
      held.current = true;
      iconsLoading++;
      setGranted(true);
    };
    if (iconsLoading < ICON_SLOTS) take();
    else {
      waiting = take;
      iconQueue.push(waiting);
    }
    return () => {
      if (waiting) {
        const index = iconQueue.indexOf(waiting);
        if (index >= 0) iconQueue.splice(index, 1);
      }
      setGranted(false);
      release();
    };
  }, [src, release]);
  return { granted, release };
}

/**
 * A registry server's logo, served by the gateway: the icon its registry entry names (with
 * `website`, its website's favicon when it names none), or the letter tile.
 */
function RegistryIcon({
  result,
  website = false,
  size = 'md',
}: {
  result: RegistryResult;
  website?: boolean;
  size?: 'sm' | 'md' | 'lg';
}) {
  // On a white plate in both themes, so always the light-background variant (TR-049).
  const base =
    result.icon || website ? registryIconUrl(result.name, result.version, 'light', website) : undefined;
  // One more try a few seconds after a failure: the gateway answers "not yet" for an icon it is
  // still fetching, and has it cached by then.
  const [attempt, setAttempt] = useState(0);
  const src = base && attempt > 0 ? `${base}&try=${attempt}` : base;
  // Remember which URL failed, so asking for the website's favicon later is tried again.
  const [failed, setFailed] = useState<string | undefined>();
  const slot = useIconSlot(src && failed !== base ? src : undefined);
  useEffect(() => {
    if (failed !== base || !base || attempt > 0) return;
    const timer = setTimeout(() => {
      setAttempt(1);
      setFailed(undefined);
    }, ICON_RETRY_MS);
    return () => clearTimeout(timer);
  }, [failed, base, attempt]);
  if (src && failed !== base) {
    if (!slot.granted) return <ServerTile name={resultLabel(result)} size={size} />;
    return (
      <img
        src={src}
        alt=""
        data-tile="icon"
        className={cn(
          'shrink-0 bg-white object-contain p-0.5',
          size === 'lg'
            ? 'size-11 rounded-[11px]'
            : size === 'sm'
              ? 'size-[22px] rounded-md'
              : 'size-[30px] rounded-lg',
        )}
        onLoad={slot.release}
        onError={() => {
          slot.release();
          setFailed(base);
        }}
      />
    );
  }
  return <ServerTile name={resultLabel(result)} size={size} />;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago": a list for browsing needs no seconds. */
export function updatedAgo(iso: string, now = Date.now()): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(minutes)) return iso;
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

const resultLabel = (result: RegistryResult) => result.title ?? result.name.split('/').pop() ?? result.name;

function ResultRow({
  result,
  added,
  open,
  onToggle,
  onAdd,
  onKeyDown,
  buttonRef,
  recent,
  disabled,
}: {
  result: RegistryResult;
  added?: boolean;
  open?: boolean;
  onToggle?: () => void;
  onAdd?: (prefill: RegistryPrefillResponse) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
  buttonRef?: (element: HTMLButtonElement | null) => void;
  recent?: boolean;
  disabled?: boolean;
}) {
  const detailsId = useId();
  return (
    <li data-registry-result={result.name} className={cn(open && 'bg-panel-2/60')}>
      <div className={cn('flex min-w-0 items-start gap-3 px-3.5 py-3 text-[13px]', disabled && 'opacity-60')}>
        {/* The website's favicon is asked for only once the details are open. */}
        <RegistryIcon result={result} website={open === true && !result.icon} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold">{resultLabel(result)}</span>
            <span className="text-faint font-mono text-xs">{result.version}</span>
            {result.official ? <OfficialBadge /> : null}
            {added ? (
              <ToneBadge tone="ok" data-added="true">
                Added
              </ToneBadge>
            ) : null}
            {result.status === 'deprecated' ? <ToneBadge tone="warn">Deprecated</ToneBadge> : null}
            {result.kinds.map((kind) => (
              <Chip key={kind}>{KIND_LABELS[kind]}</Chip>
            ))}
          </div>
          <p className="text-muted-foreground wrap-anywhere m-0 text-xs">
            By {result.publisher} <span aria-hidden="true">·</span> <RegistryName name={result.name} />
          </p>
          {result.description ? (
            <p className={cn('text-muted-foreground m-0 text-xs', !open && 'line-clamp-2')}>
              {result.description}
            </p>
          ) : null}
          {result.hidden ? <p className="text-tone-warn-text m-0 text-xs">{result.hidden}</p> : null}
          {recent && result.updatedAt ? (
            <p className="text-faint m-0 text-xs">Updated {updatedAgo(result.updatedAt)}</p>
          ) : null}
        </div>
        {disabled ? null : (
          <Button
            ref={buttonRef}
            type="button"
            variant="ghost"
            size="sm"
            className="shrink-0"
            aria-expanded={open === true}
            aria-controls={open ? detailsId : undefined}
            aria-label={`More details: ${resultLabel(result)}`}
            onClick={onToggle}
            onKeyDown={onKeyDown}
          >
            More details
            <ChevronDownIcon
              aria-hidden="true"
              className={cn('motion-state size-3.5', open && 'rotate-180')}
            />
          </Button>
        )}
      </div>
      {open && onAdd ? (
        <div
          id={detailsId}
          role="region"
          aria-label="Registry server details"
          className="motion-enter border-t px-3.5 py-3 sm:pl-[3.6rem]"
        >
          <Details name={result.name} latest={result.version} onAdd={onAdd} />
        </div>
      ) : null}
    </li>
  );
}

function Details({
  name,
  latest,
  onAdd,
}: {
  name: string;
  /** The newest version (the list shows it), whichever one is chosen here. */
  latest: string;
  onAdd: (prefill: RegistryPrefillResponse) => void;
}) {
  const [version, setVersion] = useState('latest');
  const details = useRegistryServer(name, version);
  const versions = useRegistryVersions(name);
  const [kind, setKind] = useState<RegistryOptionKind | undefined>();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    setKind(undefined);
    setVersion('latest');
  }, [name]);
  if (details.isPending) return <LoadingRows rows={3} label="Loading the server" />;
  if (details.error) return <ErrorMessage error={details.error} title="Cannot load the server" />;
  const { server, options, hiddenOptions } = details.data;
  const chosen =
    options.find((option) => option.kind === kind) ??
    options.find((option) => option.available) ??
    options[0];
  return (
    <div className="space-y-3 text-[13px]">
      <p className="text-faint m-0 text-xs">
        Published by {server.publisher}, checked by the registry
        {server.official ? '. It is the maker of the product.' : ''}
      </p>
      {server.status === 'deprecated' ? (
        <p className="text-tone-warn-text m-0">
          Deprecated{server.statusMessage ? `: ${server.statusMessage}` : ''}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        {details.data.repositoryUrl ? (
          <a
            href={details.data.repositoryUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 hover:underline"
          >
            Repository <ExternalLinkIcon aria-hidden="true" className="size-3" />
          </a>
        ) : null}
        {details.data.websiteUrl ? (
          <a
            href={details.data.websiteUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 hover:underline"
          >
            Website <ExternalLinkIcon aria-hidden="true" className="size-3" />
          </a>
        ) : null}
        <label className="flex items-center gap-2">
          <span className="text-muted-foreground">Version</span>
          <Select value={version} onChange={(event) => setVersion(event.target.value)} aria-label="Version">
            <option value="latest">Latest ({latest})</option>
            {(versions.data?.versions ?? []).map((entry) => (
              <option key={entry.version} value={entry.version}>
                {entry.version}
                {entry.status === 'deprecated' ? ' (deprecated)' : ''}
              </option>
            ))}
          </Select>
        </label>
      </div>
      {options.length > 1 ? (
        <Segmented
          label="How to run it"
          value={chosen?.kind ?? 'remote'}
          onChange={setKind}
          options={options.map((option) => ({
            value: option.kind,
            label: KIND_LABELS[option.kind],
            disabled: !option.available,
            ...(option.unavailable ? { title: option.unavailable } : {}),
          }))}
        />
      ) : null}
      {chosen ? (
        <>
          <pre className="wrap-anywhere bg-panel-2 m-0 rounded-lg border p-2.5 font-mono text-[11.5px] whitespace-pre-wrap">
            {chosen.preview}
          </pre>
          {chosen.unavailable ? (
            <p className="text-tone-warn-text m-0 text-xs">{chosen.unavailable}</p>
          ) : null}
          {chosen.variables.length > 0 ? (
            <ul className="m-0 grid list-none gap-1.5 p-0 sm:grid-cols-2" aria-label="Variables">
              {chosen.variables.map((variable) => (
                <li key={variable.id} className="text-xs">
                  <span className="font-mono">{variable.key}</span>{' '}
                  {variable.required ? (
                    <ToneBadge tone="warn" dot={false}>
                      Required
                    </ToneBadge>
                  ) : null}{' '}
                  {variable.secret ? (
                    <ToneBadge tone="input" dot={false}>
                      Secret
                    </ToneBadge>
                  ) : null}
                  {variable.description ? (
                    <span className="text-muted-foreground block">{variable.description}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
      {hiddenOptions.map((option) => (
        <p key={option.kind + option.reason} className="text-faint m-0 text-xs">
          {option.kind}: {option.reason}
        </p>
      ))}
      {error ? <ErrorMessage error={error} title="Cannot add it" /> : null}
      <Button
        type="button"
        disabled={!chosen?.available || adding}
        onClick={async () => {
          if (!chosen) return;
          setAdding(true);
          setError(undefined);
          try {
            onAdd(
              await prefillFromRegistry(
                server.name,
                version === 'latest' ? server.version : version,
                chosen.kind,
              ),
            );
          } catch (caught) {
            setError(caught);
          } finally {
            setAdding(false);
          }
        }}
      >
        Add…
      </Button>
    </div>
  );
}

/** Searches offered while the box is empty: the kinds of servers people add most. */
const COMMON_SEARCHES = ['github', 'filesystem', 'notion', 'slack', 'postgres', 'playwright', 'brave'];

/**
 * The From registry tab: a search box, then the results (recently updated servers while the box
 * is empty), each with More details opening inside its row, Add in the details (which fills the
 * form), and Load more. The arrow keys move between rows; Home and End go to the first and last.
 */
export function RegistryBrowser({ onAdd }: { onAdd: (prefill: RegistryPrefillResponse) => void }) {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | undefined>();
  const [showHidden, setShowHidden] = useState(false);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const short = query.length > 0 && query.length < 3;
  const list = useRegistryList(short ? '' : query);
  const updates = useRegistryUpdates();
  const added = new Set((updates.data?.servers ?? []).map((entry) => entry.registry.name));
  const pages = list.data?.pages ?? [];
  // A server can move between pages while the registry changes: each is listed once.
  const results = [
    ...new Map(pages.flatMap((page) => page.results).map((result) => [result.name, result])).values(),
  ];
  const hidden = [
    ...new Map(pages.flatMap((page) => page.hidden).map((result) => [result.name, result])).values(),
  ];
  const recent = pages[0]?.recent === true;
  // After Load more, focus moves to the first new row (the button may be gone).
  const focusAfterLoad = useRef<number | undefined>(undefined);
  useEffect(() => {
    const index = focusAfterLoad.current;
    if (index !== undefined && index < results.length) {
      focusAfterLoad.current = undefined;
      buttons.current[index]?.focus();
    }
  }, [results.length]);
  const focusRow = (index: number) => {
    const count = results.length;
    if (count === 0) return;
    buttons.current[Math.max(0, Math.min(count - 1, index))]?.focus();
  };
  const rowKeys = (index: number) => (event: KeyboardEvent<HTMLButtonElement>) => {
    const moves: Record<string, number> = {
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      Home: 0,
      End: results.length - 1,
    };
    if (event.key in moves) {
      event.preventDefault();
      focusRow(moves[event.key]!);
    } else if (event.key === 'Escape' && open === results[index]?.name) {
      event.preventDefault();
      setOpen(undefined);
    }
  };
  return (
    <Panel aria-labelledby="registry-search" className="mx-auto w-full max-w-4xl">
      <PanelHeader
        id="registry-search"
        title="The MCP registry"
        info="Servers published to the official MCP registry. MCPier pins the version you add and tells you when a newer one is out. Use the arrow keys to move between results."
      />
      <PanelBody className="space-y-2">
        <label className="relative block">
          <SearchIcon aria-hidden="true" className="text-faint absolute top-2.5 left-2.5 size-4" />
          <Input
            aria-label="Search the MCP registry"
            placeholder="Search by name"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                focusRow(0);
              }
            }}
            className="pl-8"
          />
        </label>
        {short ? <p className="text-faint m-0 text-xs">Type at least 3 characters.</p> : null}
        {text.trim() === '' ? (
          <div
            className="flex flex-wrap items-center gap-1.5 text-xs"
            aria-label="Common searches"
            role="group"
          >
            <span className="text-faint">Try:</span>
            {COMMON_SEARCHES.map((word) => (
              <Button
                key={word}
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  setText(word);
                  setQuery(word);
                }}
              >
                {word}
              </Button>
            ))}
          </div>
        ) : null}
      </PanelBody>
      {list.isPending ? (
        <PanelBody>
          <LoadingRows rows={3} label="Searching the registry" />
        </PanelBody>
      ) : list.error && pages.length === 0 ? (
        <PanelBody>
          <ErrorMessage error={list.error} title="Couldn't reach the MCP registry" />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() => void list.refetch()}
          >
            Retry
          </Button>
        </PanelBody>
      ) : (
        <>
          <h3 className="text-muted-foreground m-0 border-t px-3.5 pt-3 pb-1 text-xs font-medium">
            {recent ? 'Recently updated' : 'Results'}
          </h3>
          {results.length === 0 ? (
            <PanelBody>
              <EmptyLine>
                {recent
                  ? 'Nothing was updated in the registry lately.'
                  : 'No server in the registry matches.'}
              </EmptyLine>
            </PanelBody>
          ) : (
            <ul aria-label="Registry results" className="m-0 list-none divide-y p-0">
              {results.map((result, index) => (
                <ResultRow
                  key={result.name}
                  result={result}
                  added={added.has(result.name)}
                  open={open === result.name}
                  recent={recent}
                  onToggle={() => setOpen((current) => (current === result.name ? undefined : result.name))}
                  onAdd={onAdd}
                  onKeyDown={rowKeys(index)}
                  buttonRef={(element) => {
                    buttons.current[index] = element;
                  }}
                />
              ))}
            </ul>
          )}
          {list.hasNextPage || list.isFetchNextPageError ? (
            <div className="flex flex-wrap items-center justify-center gap-2 border-t px-3.5 py-3">
              {list.isFetchNextPageError ? (
                <span className="text-tone-bad-text text-xs">Couldn't load more. Try again.</span>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={list.isFetchingNextPage}
                onClick={() => {
                  focusAfterLoad.current = results.length;
                  void list.fetchNextPage();
                }}
              >
                {list.isFetchingNextPage ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          ) : null}
          {hidden.length > 0 ? (
            <div className="border-t px-3.5 py-2.5 text-xs">
              <span className="text-muted-foreground">
                {hidden.length} hidden: MCPier can't run {hidden.length === 1 ? 'it' : 'them'}.
              </span>{' '}
              <button
                type="button"
                className="text-foreground underline"
                onClick={() => setShowHidden((value) => !value)}
              >
                {showHidden ? 'Hide' : 'Show'}
              </button>
              {showHidden ? (
                <ul aria-label="Hidden results" className="m-0 mt-2 list-none divide-y rounded-lg border p-0">
                  {hidden.map((result) => (
                    <ResultRow key={result.name} result={result} disabled />
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </Panel>
  );
}

/** "Update <version>" on the Servers page and Server detail, when the daily check found one. */
export function UpdateBadge({ server }: { server: string }) {
  const updates = useRegistryUpdates();
  const state = updates.data?.servers.find((entry) => entry.server === server);
  if (!state?.available || !state.latest) return null;
  return (
    <ToneBadge tone="info" data-update={state.latest}>
      Update {state.latest}
    </ToneBadge>
  );
}

function UpdateDialog({ server, onClose }: { server: string; onClose: () => void }) {
  const client = useQueryClient();
  const { notify } = useToast();
  const [plan, setPlan] = useState<RegistryUpdatePlan | undefined>();
  const [error, setError] = useState<unknown>();
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    planRegistryUpdate(server).then(setPlan, setError);
  }, [server]);
  const confirm = async () => {
    if (!plan) return;
    setBusy(true);
    setError(undefined);
    try {
      // A new secret value is stored first; the entry gets only its reference.
      const given: Record<string, string> = {};
      for (const variable of plan.inputs) {
        const value = values[variable.id]?.trim();
        if (!value) continue;
        if (variable.secret) {
          const name = proposedSecretName(server, variable.key);
          await api.put(API_PATHS.secret(name), { value });
          given[variable.id] = `secret:${name}`;
        } else given[variable.id] = value;
      }
      await api.post(REGISTRY_API_PATHS.update(server), { to: plan.to, values: given });
      void client.invalidateQueries({ queryKey: registryKeys.updates });
      void client.invalidateQueries({ queryKey: queryKeys.server(server) });
      void client.invalidateQueries({ queryKey: queryKeys.servers });
      notify('success', `Updated ${server} to ${plan.to}`, 'It is restarting.');
      onClose();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };
  const missing = plan?.required.filter((id) => !values[id]?.trim()) ?? [];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Update {server}</DialogTitle>
          <DialogDescription>
            {plan ? `${plan.from} → ${plan.to}. The server restarts.` : 'Preparing the preview…'}
          </DialogDescription>
        </DialogHeader>
        {plan ? (
          <div className="space-y-3 text-[13px]">
            <div>
              <p className="text-muted-foreground m-0 text-xs">Before</p>
              <pre className="wrap-anywhere bg-panel-2 m-0 rounded-lg border p-2.5 font-mono text-[11.5px] whitespace-pre-wrap">
                {plan.before}
              </pre>
            </div>
            <div>
              <p className="text-muted-foreground m-0 text-xs">After</p>
              <pre className="wrap-anywhere bg-panel-2 m-0 rounded-lg border p-2.5 font-mono text-[11.5px] whitespace-pre-wrap">
                {plan.after}
              </pre>
            </div>
            {plan.removed.length > 0 ? (
              <p className="m-0 text-xs">
                No longer used: {plan.removed.map((variable) => variable.key).join(', ')}
              </p>
            ) : null}
            {plan.inputs.map((variable) => {
              const ValueInput = variable.secret ? SecretInput : Input;
              return (
                <label key={variable.id} className="block space-y-1 text-xs">
                  <span>
                    <span className="font-mono">{variable.key}</span> (
                    {plan.added.includes(variable) || plan.added.some((entry) => entry.id === variable.id)
                      ? 'new'
                      : 'needed'}
                    {variable.required ? ', required' : ''}
                    {variable.secret ? ', stored as a secret' : ''})
                  </span>
                  <ValueInput
                    autoComplete="off"
                    value={values[variable.id] ?? ''}
                    placeholder={variable.default ?? ''}
                    onChange={(event) =>
                      setValues((current) => ({ ...current, [variable.id]: event.target.value }))
                    }
                    aria-label={variable.key}
                  />
                </label>
              );
            })}
          </div>
        ) : null}
        {error ? <ErrorMessage error={error} title="Cannot update" /> : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!plan || busy || missing.length > 0} onClick={() => void confirm()}>
            <ArrowUpCircleIcon aria-hidden="true" />
            Update
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Server detail: "From the MCP registry: <name> <version>", the update action, and notes. */
export function RegistryProvenanceLine({
  server,
  registry,
}: {
  server: string;
  registry: RegistryProvenance;
}) {
  const updates = useRegistryUpdates();
  const state = updates.data?.servers.find((entry) => entry.server === server);
  const [updating, setUpdating] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs" data-registry={registry.name}>
      <span className="text-muted-foreground">From the MCP registry:</span>
      <RegistryName name={registry.name} />
      <span className="font-mono">{registry.version}</span>
      {state?.available && state.latest ? (
        <Button type="button" size="sm" variant="outline" onClick={() => setUpdating(true)}>
          <ArrowUpCircleIcon aria-hidden="true" />
          Update {state.latest}
        </Button>
      ) : null}
      {state?.note ? <span className="text-faint">{state.note}</span> : null}
      {updating ? <UpdateDialog server={server} onClose={() => setUpdating(false)} /> : null}
    </div>
  );
}

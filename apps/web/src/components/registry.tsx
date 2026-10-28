// The MCP registry in the dashboard (Sprint 10, decisions 14 to 17 and 20): the From registry tab
// (search, results, the hidden count, details with links that open in a new tab, Add), the
// provenance line and update note on Server detail, the update badge, and the Update dialog.
// Nothing here loads anything from the registry or a server's site: the gateway answers.
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowUpCircleIcon, ExternalLinkIcon, SearchIcon } from 'lucide-react';
import {
  API_PATHS,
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
  registryKeys,
  useRegistrySearch,
  useRegistryServer,
  useRegistryUpdates,
  useRegistryVersions,
} from '@/lib/registry';
import { ErrorMessage, LoadingRows } from '@/components/common';
import { EmptyLine, Panel, PanelBody, PanelHeader, RailGrid, Segmented, Stack } from '@/components/kit';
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
import { NativeSelect } from '@/components/ui/native-select';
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

function ResultRow({
  result,
  selected,
  onSelect,
  disabled,
}: {
  result: RegistryResult;
  selected: boolean;
  onSelect: () => void;
  disabled?: boolean;
}) {
  return (
    <li>
      <button
        type="button"
        disabled={disabled}
        onClick={onSelect}
        aria-pressed={selected}
        className={cn(
          'flex w-full min-w-0 flex-col gap-1 px-3.5 py-2.5 text-left text-[13px] outline-none disabled:cursor-not-allowed disabled:opacity-60',
          selected ? 'bg-brand-soft' : 'hover:bg-panel-2',
        )}
      >
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="font-semibold">{result.title ?? result.name.split('/').pop()}</span>
          <span className="text-faint font-mono text-xs">{result.version}</span>
          {result.status === 'deprecated' ? <ToneBadge tone="warn">Deprecated</ToneBadge> : null}
          {result.kinds.map((kind) => (
            <Chip key={kind}>{KIND_LABELS[kind]}</Chip>
          ))}
        </span>
        <RegistryName name={result.name} className="wrap-anywhere text-xs" />
        {result.description ? (
          <span className="text-muted-foreground line-clamp-1 text-xs">{result.description}</span>
        ) : null}
        {result.hidden ? <span className="text-tone-warn-text text-xs">{result.hidden}</span> : null}
      </button>
    </li>
  );
}

function Details({ name, onAdd }: { name: string; onAdd: (prefill: RegistryPrefillResponse) => void }) {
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
      <div>
        <h3 className="m-0 text-[15px] font-semibold">{server.title ?? server.name}</h3>
        <RegistryName name={server.name} className="wrap-anywhere text-xs" />
        <p className="text-faint m-0 text-xs">Published by {server.namespace}</p>
      </div>
      {server.status === 'deprecated' ? (
        <p className="text-tone-warn-text m-0">
          Deprecated{server.statusMessage ? `: ${server.statusMessage}` : ''}
        </p>
      ) : null}
      {server.description ? <p className="m-0">{server.description}</p> : null}
      <div className="flex flex-wrap gap-3 text-xs">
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
      </div>
      <label className="flex items-center gap-2 text-xs">
        <span className="text-muted-foreground">Version</span>
        <NativeSelect
          value={version}
          onChange={(event) => setVersion(event.target.value)}
          aria-label="Version"
        >
          <option value="latest">Latest ({server.version})</option>
          {(versions.data?.versions ?? []).map((entry) => (
            <option key={entry.version} value={entry.version}>
              {entry.version}
              {entry.status === 'deprecated' ? ' (deprecated)' : ''}
            </option>
          ))}
        </NativeSelect>
      </label>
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
            <ul className="m-0 list-none space-y-1.5 p-0" aria-label="Variables">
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

/** The From registry tab: search, results, details, Add (which fills the form). */
export function RegistryBrowser({ onAdd }: { onAdd: (prefill: RegistryPrefillResponse) => void }) {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | undefined>();
  const [showHidden, setShowHidden] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const short = query.length > 0 && query.length < 3;
  const search = useRegistrySearch(short ? '' : query);
  return (
    <RailGrid>
      <Stack>
        <Panel aria-labelledby="registry-search">
          <PanelHeader
            id="registry-search"
            title="The MCP registry"
            info="Servers published to the official MCP registry. MCPier pins the version you add and tells you when a newer one is out."
          />
          <PanelBody className="space-y-3">
            <label className="relative block">
              <SearchIcon aria-hidden="true" className="text-faint absolute top-2.5 left-2.5 size-4" />
              <Input
                aria-label="Search the MCP registry"
                placeholder="Search by name"
                value={text}
                onChange={(event) => setText(event.target.value)}
                className="pl-8"
              />
            </label>
            {short ? <p className="text-faint m-0 text-xs">Type at least 3 characters.</p> : null}
          </PanelBody>
          {search.isPending ? (
            <PanelBody>
              <LoadingRows rows={3} label="Searching the registry" />
            </PanelBody>
          ) : search.error ? (
            <PanelBody>
              <ErrorMessage error={search.error} title="Couldn't reach the MCP registry" />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={() => void search.refetch()}
              >
                Retry
              </Button>
            </PanelBody>
          ) : (
            <>
              {search.data.results.length === 0 ? (
                <PanelBody>
                  <EmptyLine>No server in the registry matches.</EmptyLine>
                </PanelBody>
              ) : (
                <ul aria-label="Registry results" className="m-0 list-none divide-y border-t p-0">
                  {search.data.results.map((result) => (
                    <ResultRow
                      key={result.name}
                      result={result}
                      selected={selected === result.name}
                      onSelect={() => setSelected(result.name)}
                    />
                  ))}
                </ul>
              )}
              {search.data.hidden.length > 0 ? (
                <div className="border-t px-3.5 py-2.5 text-xs">
                  <span className="text-muted-foreground">
                    {search.data.hidden.length} hidden: MCPier can't run{' '}
                    {search.data.hidden.length === 1 ? 'it' : 'them'}.
                  </span>{' '}
                  <button
                    type="button"
                    className="text-foreground underline"
                    onClick={() => setShowHidden((value) => !value)}
                  >
                    {showHidden ? 'Hide' : 'Show'}
                  </button>
                  {showHidden ? (
                    <ul
                      aria-label="Hidden results"
                      className="m-0 mt-2 list-none divide-y rounded-lg border p-0"
                    >
                      {search.data.hidden.map((result) => (
                        <ResultRow
                          key={result.name}
                          result={result}
                          selected={false}
                          onSelect={() => {}}
                          disabled
                        />
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </Panel>
      </Stack>
      <Stack>
        <Panel aria-label="Registry server details">
          <PanelBody>
            {selected ? (
              <Details name={selected} onAdd={onAdd} />
            ) : (
              <EmptyLine>Pick a result to see how it runs.</EmptyLine>
            )}
          </PanelBody>
        </Panel>
      </Stack>
    </RailGrid>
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
          const name = `${server}-${variable.key}`
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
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
      <DialogContent className="max-w-xl">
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
            {plan.inputs.map((variable) => (
              <label key={variable.id} className="block space-y-1 text-xs">
                <span>
                  <span className="font-mono">{variable.key}</span> (
                  {plan.added.includes(variable) || plan.added.some((entry) => entry.id === variable.id)
                    ? 'new'
                    : 'needed'}
                  {variable.required ? ', required' : ''}
                  {variable.secret ? ', stored as a secret' : ''})
                </span>
                <Input
                  type={variable.secret ? 'password' : 'text'}
                  autoComplete="off"
                  value={values[variable.id] ?? ''}
                  placeholder={variable.default ?? ''}
                  onChange={(event) =>
                    setValues((current) => ({ ...current, [variable.id]: event.target.value }))
                  }
                  aria-label={variable.key}
                />
              </label>
            ))}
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

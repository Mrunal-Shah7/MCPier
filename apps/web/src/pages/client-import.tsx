// Import from a client (Sprint 10, decision 9): the client's servers, each brought into MCPier
// (secrets into Credential Manager) and kept in the client or removed from it, the profiles they
// join, and the preview of the client's change. One confirm: MCPier first, then one client write.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CLIENT_LABELS, isClientId, type ImportPreviewServer, type ImportServerAction } from '@mcpier/shared';
import { CheckIcon, KeyRoundIcon, ShieldCheckIcon } from 'lucide-react';
import { FileChangedError, planImport, useClients, useConfirmPlan } from '@/lib/clients';
import { useHasNamedProfiles } from '@/lib/profiles';
import { ClientPreview } from '@/components/client-preview';
import { ErrorMessage, LoadingRows } from '@/components/common';
import { PageTitle, Panel, PanelBody, PanelHeader, RailGrid, Segmented, Stack } from '@/components/kit';
import { ProfileChecks } from '@/components/server-profiles';
import { Chip, ToneBadge, TransportChip } from '@/components/status-badge';
import { useToast } from '@/components/toaster';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useWords } from '@/lib/system';

export function ClientImportPage() {
  const words = useWords();
  const params = useParams();
  const id = params.client ?? '';
  const navigate = useNavigate();
  const { notify } = useToast();
  const clients = useClients();
  const hasProfiles = useHasNamedProfiles();
  const status = clients.data?.clients.find((client) => client.client === id);
  const [selected, setSelected] = useState<string[] | undefined>();
  const [actions, setActions] = useState<Record<string, ImportServerAction>>({});
  const [profiles, setProfiles] = useState<string[]>([]);
  useEffect(() => {
    if (status && selected === undefined) setSelected(status.servers);
  }, [status, selected]);
  const remove = useMemo(
    () =>
      Object.entries(actions)
        .filter(([, action]) => action === 'remove')
        .map(([key]) => key),
    [actions],
  );
  const preview = useQuery({
    queryKey: ['client-plan', 'import', id, selected, remove, profiles],
    queryFn: () => planImport(id, { servers: selected ?? [], remove, profiles }),
    enabled: isClientId(id) && selected !== undefined,
    staleTime: 0,
    gcTime: 0,
    // The list stays while the next preview is prepared, so a tick never redraws it (or loses focus).
    placeholderData: keepPreviousData,
  });
  // A choice the gateway refuses leaves the list as it was, so it can be changed back.
  const [lastServers, setLastServers] = useState<ImportPreviewServer[]>([]);
  useEffect(() => {
    if (preview.data?.servers) setLastServers(preview.data.servers);
  }, [preview.data]);
  const listed = preview.data?.servers ?? lastServers;
  const confirm = useConfirmPlan();
  const label = isClientId(id) ? CLIENT_LABELS[id] : id;
  const setAll = (action: ImportServerAction) =>
    setActions(Object.fromEntries((status?.servers ?? []).map((key) => [key, action])));

  if (!isClientId(id)) return <p className="text-muted-foreground">There is no client named {id}.</p>;
  return (
    <>
      <PageTitle
        sticky
        crumb={
          <>
            <Link to="/clients" className="hover:underline">
              Clients
            </Link>{' '}
            / Import
          </>
        }
        title={`Import from ${label}`}
        info={`Brings the client's servers into MCPier. Plain secrets go into ${words.secrets}. Each server is kept in the client unless you remove it.`}
        actions={
          <>
            <Button type="button" variant="outline" asChild>
              <Link to="/clients">Cancel</Link>
            </Button>
            <Button
              type="button"
              disabled={!preview.data || preview.data.nothingToDo || preview.isFetching || confirm.isPending}
              onClick={() =>
                preview.data &&
                confirm.mutate(
                  { preview: preview.data },
                  {
                    onSuccess: (done) => {
                      notify('success', `Imported ${done.servers?.length ?? 0} from ${label}`, done.restart, {
                        label: 'Undo',
                        // The Clients page opens the Undo preview for this change.
                        onClick: () => void navigate('/clients', { state: { undo: done.change.id } }),
                      });
                      void navigate('/clients');
                    },
                    onError: (error) => {
                      if (error instanceof FileChangedError) void preview.refetch();
                    },
                  },
                )
              }
            >
              <CheckIcon aria-hidden="true" />
              Import
            </Button>
          </>
        }
      />
      {clients.isPending || selected === undefined ? (
        <LoadingRows label="Loading the client's servers" />
      ) : clients.error ? (
        <ErrorMessage error={clients.error} title="Cannot load the clients" />
      ) : (
        <RailGrid>
          <Stack>
            {confirm.error ? <ErrorMessage error={confirm.error} title="Import failed" /> : null}
            <Panel aria-labelledby="import-servers">
              <PanelHeader
                id="import-servers"
                title="Servers"
                actions={
                  <>
                    <Button type="button" size="sm" variant="outline" onClick={() => setAll('keep')}>
                      Keep all
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setAll('remove')}>
                      Remove all
                    </Button>
                  </>
                }
              />
              <ul className="m-0 list-none divide-y p-0">
                {listed.map((server) => (
                  <li
                    key={server.key}
                    className="flex flex-wrap items-center gap-3 px-3.5 py-2.5 text-[13px]"
                    data-server={server.key}
                  >
                    <Checkbox
                      aria-label={`Import ${server.key}`}
                      checked={selected.includes(server.key)}
                      disabled={!!server.error}
                      onCheckedChange={(on) =>
                        setSelected((current) =>
                          on === true
                            ? [...(current ?? []), server.key]
                            : (current ?? []).filter((key) => key !== server.key),
                        )
                      }
                    />
                    <span className="min-w-0 flex-1">
                      <span className="font-mono font-medium">{server.key}</span>
                      {server.name && server.name !== server.key ? (
                        <span className="text-muted-foreground"> → {server.name}</span>
                      ) : null}
                      <span className="mt-1 flex flex-wrap gap-1.5">
                        <TransportChip transport={server.transport} />
                        {server.secrets ? (
                          <ToneBadge tone="input" dot={false}>
                            <KeyRoundIcon aria-hidden="true" className="size-3" />
                            Secrets go to {words.secrets}
                          </ToneBadge>
                        ) : null}
                        {server.oauth ? (
                          <ToneBadge tone="info" dot={false}>
                            <ShieldCheckIcon aria-hidden="true" className="size-3" />
                            OAuth
                          </ToneBadge>
                        ) : null}
                        {server.workingFolder ? (
                          <ToneBadge tone="warn">Uses the client's folder</ToneBadge>
                        ) : null}
                        {server.ignored.length > 0 ? <Chip>Ignored: {server.ignored.join(', ')}</Chip> : null}
                      </span>
                      {server.error ? (
                        <span className="text-tone-bad-text block text-xs">{server.error}</span>
                      ) : null}
                      {server.notes.map((note) => (
                        <span key={note} className="text-muted-foreground block text-xs">
                          {note}
                        </span>
                      ))}
                    </span>
                    <Segmented
                      label={`In ${label}: ${server.key}`}
                      value={actions[server.key] ?? 'keep'}
                      onChange={(value) => setActions((current) => ({ ...current, [server.key]: value }))}
                      options={[
                        { value: 'keep', label: 'Keep' },
                        { value: 'remove', label: 'Remove' },
                      ]}
                    />
                  </li>
                ))}
              </ul>
              {preview.data?.servers?.length === 0 ? (
                <PanelBody>
                  <p className="m-0 text-sm">{label} has no servers to import.</p>
                </PanelBody>
              ) : null}
            </Panel>
            {hasProfiles ? (
              <Panel aria-labelledby="import-profiles">
                <PanelHeader
                  id="import-profiles"
                  title="Profiles"
                  info="The imported servers join these profiles, and the client gets MCPier's entry for each."
                />
                <PanelBody>
                  <ProfileChecks value={profiles} onChange={setProfiles} idPrefix="import-profile" />
                </PanelBody>
              </Panel>
            ) : null}
          </Stack>
          <Stack>
            <Panel aria-labelledby="import-preview">
              <PanelHeader id="import-preview" title={`${label}'s file`} />
              <PanelBody>
                {preview.error ? (
                  <ErrorMessage error={preview.error} title="Cannot import" />
                ) : preview.data ? (
                  <ClientPreview preview={preview.data} />
                ) : (
                  <LoadingRows rows={2} label="Preparing the preview" />
                )}
              </PanelBody>
            </Panel>
          </Stack>
        </RailGrid>
      )}
    </>
  );
}

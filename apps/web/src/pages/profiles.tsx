// Profiles (Sprint 8): named lists of servers. The list shows each profile as a card (the
// built-in default first); a profile is created and edited on its own page with a server
// checklist; deleting one uses the destructive dialog. No design file covers these screens:
// they follow the Sprint 7 system (panels, chips, tiles, charts, less text).
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { CheckIcon, LayersIcon, PencilIcon, PlusIcon, SearchIcon, Trash2Icon } from 'lucide-react';
import {
  profileNameProblem,
  type ProfileAccountRule,
  type ProfileInfo,
  type ServerSummary,
} from '@mcpier/shared';
import { describeError } from '@/lib/api';
import {
  namedProfiles,
  useDeleteProfile,
  useProfiles,
  useSaveProfile,
  type ProfileDraft,
} from '@/lib/profiles';
import { useServers } from '@/lib/queries';
import { useUnsavedGuard } from '@/lib/unsaved-guard';
import { useUsage } from '@/lib/usage';
import { cn } from '@/lib/utils';
import {
  ConfirmDialog,
  CopyButton,
  EmptyState,
  ErrorMessage,
  formatRelative,
  LoadingRows,
} from '@/components/common';
import { EmptyLine, PageTitle, Panel, PanelBody, PanelHeader, RailGrid, Stack } from '@/components/kit';
import { ServerTile } from '@/components/server-tile';
import { Chip, StatusBadge } from '@/components/status-badge';
import { useToast } from '@/components/toaster';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { defaultAccountLabel } from '@/lib/accounts';

/** Server tiles shown on a card before "+N". */
const TILE_LIMIT = 10;

const PAGE_INFO =
  'Give each client only the servers it needs. A client connected to a profile’s URL sees only that profile’s servers and tools. "default" is built in: every enabled server, at /mcp.';

/** Calls through a profile this week, as a plain number (an unlabelled sparkline said less). */
function ProfileCalls({ profile }: { profile: string }) {
  const week = useUsage({ range: '7d', profile });
  const calls = week.data?.totals.calls;
  return (
    <span>
      {calls === undefined ? '—' : calls.toLocaleString()} {calls === 1 ? 'call' : 'calls'} this week
    </span>
  );
}

function ProfileCard({
  profile,
  servers,
  onDelete,
}: {
  profile: ProfileInfo;
  servers: Map<string, ServerSummary>;
  onDelete: (profile: ProfileInfo) => void;
}) {
  // The default profile serves only enabled servers, so it counts only those.
  const members = profile.builtIn
    ? profile.servers.filter((name) => servers.get(name)?.enabled !== false)
    : profile.servers;
  const shown = members.slice(0, TILE_LIMIT);
  const more = members.length - shown.length;
  return (
    <Panel aria-label={`Profile ${profile.name}`} data-profile={profile.name} className="flex flex-col">
      <div className="flex min-h-14 flex-wrap items-center gap-2.5 border-b px-5 py-3 max-md:px-4">
        <span
          aria-hidden="true"
          className="bg-brand-soft text-brand-text grid size-[39px] shrink-0 place-items-center rounded-[11px]"
        >
          <LayersIcon className="size-[19px]" />
        </span>
        <h2 className="truncate text-base font-semibold tracking-[-0.4px]">{profile.name}</h2>
        {profile.builtIn ? <Chip>Built in</Chip> : null}
        <span className="flex-1" />
        {profile.builtIn ? (
          <span className="text-faint text-xs">Can’t be edited</span>
        ) : (
          <>
            <Button variant="outline" size="sm" asChild>
              <Link
                to={`/profiles/${encodeURIComponent(profile.name)}/edit`}
                aria-label={`Edit ${profile.name}`}
              >
                <PencilIcon aria-hidden="true" />
                Edit
              </Link>
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Delete ${profile.name}`}
              onClick={() => onDelete(profile)}
            >
              <Trash2Icon aria-hidden="true" />
            </Button>
          </>
        )}
      </div>
      <PanelBody className="flex flex-1 flex-col gap-3">
        <p className="text-muted-foreground m-0 line-clamp-1 text-[13px]" title={profile.description}>
          {profile.builtIn
            ? 'Every enabled server. Clients on the plain endpoint get this.'
            : (profile.description ?? (
                <Link
                  to={`/profiles/${encodeURIComponent(profile.name)}/edit`}
                  className="text-faint hover:text-foreground underline-offset-2 hover:underline"
                >
                  Add a description so you remember what this is for
                </Link>
              ))}
        </p>
        {members.length === 0 ? (
          <p className="text-faint m-0 text-[13px]">No servers yet</p>
        ) : (
          <ul className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0" aria-label="Servers">
            {shown.map((name) => (
              <li
                key={name}
                className="bg-panel-2 flex items-center gap-1.5 rounded-md border py-0.5 pr-2 pl-0.5 text-xs"
              >
                <ServerTile name={name} icon={servers.get(name)?.icon} size="sm" />
                {name}
              </li>
            ))}
            {more > 0 ? <li className="text-faint text-xs">+{more}</li> : null}
          </ul>
        )}
        <div className="text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums">
          <span>
            {members.length} {members.length === 1 ? 'server' : 'servers'}
          </span>
          <span>{profile.enabledTools} tools</span>
          <ProfileCalls profile={profile.name} />
          <span>
            {profile.lastCallAt ? `Last call ${formatRelative(profile.lastCallAt)}` : 'No calls yet'}
          </span>
        </div>
        <div className="mt-auto flex min-w-0 items-center gap-2">
          <code className="bg-panel-2 min-w-0 flex-1 truncate rounded-md border px-2 py-1 font-mono text-[11.5px]">
            {profile.endpoint}
          </code>
          <CopyButton text={profile.endpoint} label={`Copy the ${profile.name} endpoint`} />
        </div>
      </PanelBody>
    </Panel>
  );
}

export function ProfilesPage() {
  const profiles = useProfiles();
  const servers = useServers();
  const remove = useDeleteProfile();
  const { notify } = useToast();
  const [deleting, setDeleting] = useState<ProfileInfo | undefined>();
  const byName = new Map(servers.data?.servers.map((server) => [server.name, server]));
  const named = namedProfiles(profiles.data);

  return (
    <>
      <PageTitle
        title="Profiles"
        info={PAGE_INFO}
        actions={
          <Button asChild>
            <Link to="/profiles/new">
              <PlusIcon aria-hidden="true" />
              New profile
            </Link>
          </Button>
        }
      />
      {profiles.isPending ? (
        <LoadingRows label="Loading profiles" />
      ) : profiles.error ? (
        <ErrorMessage error={profiles.error} title="Cannot load the profiles" />
      ) : (
        <Stack>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {profiles.data.profiles.map((profile) => (
              <ProfileCard key={profile.name} profile={profile} servers={byName} onDelete={setDeleting} />
            ))}
          </div>
          {named.length === 0 ? (
            <Panel>
              <EmptyLine
                action={
                  <Button size="sm" asChild>
                    <Link to="/profiles/new">Create a profile</Link>
                  </Button>
                }
              >
                No profiles yet.
              </EmptyLine>
            </Panel>
          ) : null}
        </Stack>
      )}
      <ConfirmDialog
        open={deleting !== undefined}
        onOpenChange={(open) => !open && setDeleting(undefined)}
        title={`Delete the profile "${deleting?.name ?? ''}"?`}
        confirmLabel="Delete profile"
        description={
          <div className="space-y-2">
            <p className="m-0">
              Clients configured with its URL stop working:{' '}
              <code className="font-mono text-xs">{deleting?.endpoint}</code>
            </p>
            <p className="m-0">
              {deleting?.lastCallAt ? `Last used ${formatRelative(deleting.lastCallAt)}.` : 'Never used.'} The
              servers themselves stay.
            </p>
          </div>
        }
        onConfirm={() => {
          const name = deleting!.name;
          setDeleting(undefined);
          remove.mutate(name, {
            onSuccess: () => notify('success', `Deleted the profile ${name}.`),
            onError: (error) => notify('error', describeError(error).message),
          });
        }}
      />
    </>
  );
}

// ---- Create and edit

/** Problems from the API placed on their field: `name: …`, `servers[…]…`, anything else. */
function placeProblems(error: unknown): { name?: string; servers?: string; other: string[] } {
  if (!error) return { other: [] };
  const { message, problems } = describeError(error);
  const placed: { name?: string; servers?: string; other: string[] } = { other: [] };
  for (const problem of problems.length > 0 ? problems : [message]) {
    if (problem.startsWith('name: ')) placed.name = problem.slice(6);
    else if (problem.startsWith('servers')) placed.servers = problem.replace(/^servers\[\d+\]: /, '');
    else placed.other.push(problem);
  }
  if (problems.length > 0 && placed.other.length === 0 && !placed.name && !placed.servers)
    placed.other.push(message);
  return placed;
}

function ServerChecklist({
  servers,
  selected,
  onChange,
  problem,
}: {
  servers: ServerSummary[];
  selected: string[];
  onChange: (next: string[]) => void;
  problem?: string | undefined;
}) {
  const [query, setQuery] = useState('');
  const shown = servers.filter((server) => server.name.includes(query.trim().toLowerCase()));
  const toggle = (name: string, on: boolean) =>
    onChange(
      on ? [...selected.filter((entry) => entry !== name), name] : selected.filter((entry) => entry !== name),
    );
  return (
    <fieldset className="m-0 min-w-0 space-y-2 border-0 p-0">
      <div className="flex flex-wrap items-center gap-2">
        <legend className="text-sm font-medium">Servers</legend>
        <span className="text-faint text-xs">
          {selected.length} of {servers.length}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() =>
            onChange(
              servers
                .filter((server) => server.enabled && server.status.state === 'ready')
                .map((server) => server.name),
            )
          }
        >
          Select ready
        </Button>
        <div className="relative ml-auto w-full sm:w-56">
          <SearchIcon
            aria-hidden="true"
            className="text-faint pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2"
          />
          <Input
            aria-label="Find a server"
            className="h-8 pl-8"
            placeholder="Find a server"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>
      {servers.length === 0 ? (
        <p className="text-muted-foreground m-0 text-sm">
          No servers yet.{' '}
          <Link to="/servers/+new" className="underline">
            Add one
          </Link>
          , then come back.
        </p>
      ) : (
        <ul className="m-0 max-h-[420px] list-none overflow-y-auto rounded-lg border p-0">
          {shown.map((server) => {
            const id = `profile-server-${server.name}`;
            const checked = selected.includes(server.name);
            return (
              <li key={server.name} className="flex items-center gap-2.5 border-b px-3 py-2 last:border-b-0">
                <Checkbox
                  id={id}
                  checked={checked}
                  onCheckedChange={(value) => toggle(server.name, value === true)}
                />
                <ServerTile name={server.name} icon={server.icon} size="sm" />
                <Label htmlFor={id} className="min-w-0 flex-1 cursor-pointer truncate font-normal">
                  {server.name}
                </Label>
                <span className="text-faint hidden text-xs tabular-nums sm:inline">
                  {server.tools.enabled} {server.tools.enabled === 1 ? 'tool' : 'tools'}
                </span>
                {server.enabled ? <StatusBadge state={server.status.state} /> : <Chip>disabled</Chip>}
              </li>
            );
          })}
          {shown.length === 0 ? (
            <li className="text-muted-foreground px-3 py-2 text-sm">No server matches.</li>
          ) : null}
        </ul>
      )}
      {problem ? (
        <p role="alert" className="text-tone-bad-text m-0 text-sm">
          {problem}
        </p>
      ) : null}
    </fieldset>
  );
}

/** What a client on this profile's URL will get, updated as the form changes. */
function ProfilePreview({ draft, servers }: { draft: ProfileDraft; servers: ServerSummary[] }) {
  const profiles = useProfiles();
  const base = profiles.data?.profiles.find((profile) => profile.builtIn)?.endpoint;
  const chosen = servers.filter((server) => draft.servers.includes(server.name));
  const tools = chosen.reduce((sum, server) => sum + server.tools.enabled, 0);
  const endpoint = base ? `${base}/p/${draft.name || '<name>'}` : undefined;
  return (
    <Panel aria-labelledby="preview-title" className="self-start">
      <PanelHeader id="preview-title" title="What clients will see" />
      <PanelBody className="space-y-3">
        <p className="m-0 text-sm">
          <span className="text-2xl font-semibold tabular-nums">{tools}</span>{' '}
          <span className="text-muted-foreground">
            {tools === 1 ? 'tool' : 'tools'} from {chosen.length} {chosen.length === 1 ? 'server' : 'servers'}
          </span>
        </p>
        {endpoint ? (
          <div className="space-y-1.5">
            <div className="text-muted-foreground text-xs">Endpoint</div>
            <div className="flex min-w-0 items-center gap-2">
              <code
                data-testid="profile-endpoint"
                className="bg-panel-2 wrap-anywhere min-w-0 flex-1 rounded-md border px-2 py-1 font-mono text-[11.5px]"
              >
                {endpoint}
              </code>
              {draft.name ? <CopyButton text={endpoint} label="Copy the profile endpoint" /> : null}
            </div>
          </div>
        ) : null}
      </PanelBody>
    </Panel>
  );
}

/**
 * For each server in the profile that has several accounts: the account this profile's calls use
 * when they name none, and which accounts they may use (all ticked: no limit).
 */
function AccountRules({
  servers,
  rules,
  onChange,
}: {
  servers: ServerSummary[];
  rules: Record<string, ProfileAccountRule>;
  onChange: (next: Record<string, ProfileAccountRule>) => void;
}) {
  if (servers.length === 0) return null;
  const set = (server: string, rule: ProfileAccountRule) => onChange({ ...rules, [server]: rule });
  return (
    <fieldset className="m-0 space-y-3 border-0 p-0" aria-label="Accounts in this profile">
      <legend className="mb-1 text-sm font-medium">Accounts</legend>
      {servers.map((server) => {
        const accounts = server.accounts ?? [];
        const rule = rules[server.name] ?? {};
        const allowed = rule.only?.length ? rule.only : accounts.map((account) => account.name);
        const toggle = (name: string, on: boolean) => {
          const next = on ? [...new Set([...allowed, name])] : allowed.filter((entry) => entry !== name);
          const only = next.length === accounts.length ? undefined : next;
          const keepDefault =
            rule.default && (!only || only.includes(rule.default)) ? rule.default : undefined;
          set(server.name, { ...(keepDefault ? { default: keepDefault } : {}), ...(only ? { only } : {}) });
        };
        return (
          <div
            key={server.name}
            className="space-y-2 rounded-lg border p-3"
            data-profile-accounts={server.name}
          >
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              <span className="font-mono font-semibold">{server.name}</span>
              <span className="text-muted-foreground">uses by default</span>
              <Select
                controlSize="sm"
                aria-label={`Default account of ${server.name} in this profile`}
                value={rule.default ?? ''}
                onChange={(event) =>
                  set(server.name, {
                    ...(event.target.value ? { default: event.target.value } : {}),
                    ...(rule.only ? { only: rule.only } : {}),
                  })
                }
              >
                <option value="">
                  {defaultAccountLabel(accounts.find((account) => account.default)?.name, 'Its own default')}
                </option>
                {accounts
                  .filter((account) => allowed.includes(account.name))
                  .map((account) => (
                    <option key={account.name} value={account.name}>
                      {account.name}
                    </option>
                  ))}
              </Select>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13px]">
              <span className="text-muted-foreground">May use:</span>
              {accounts.map((account) => (
                <label key={account.name} className="flex items-center gap-1.5">
                  <Checkbox
                    checked={allowed.includes(account.name)}
                    disabled={allowed.length === 1 && allowed.includes(account.name)}
                    onCheckedChange={(on) => toggle(account.name, on === true)}
                    aria-label={`${server.name} may use ${account.name}`}
                  />
                  <span className="font-mono">{account.name}</span>
                </label>
              ))}
            </div>
          </div>
        );
      })}
    </fieldset>
  );
}

function ProfileForm({ editing, initial }: { editing?: ProfileInfo; initial: ProfileDraft }) {
  const navigate = useNavigate();
  const servers = useServers();
  const { notify } = useToast();
  const save = useSaveProfile(editing?.name);
  const [initialDraft] = useState<ProfileDraft>(initial);
  const [draft, setDraft] = useState<ProfileDraft>(initial);
  const [shown, setShown] = useState(false);
  useUnsavedGuard(!save.isSuccess && JSON.stringify(draft) !== JSON.stringify(initialDraft));
  const nameProblem = editing ? undefined : draft.name ? profileNameProblem(draft.name) : 'is required';
  const placed = placeProblems(save.error);
  const list = useMemo(
    () => [...(servers.data?.servers ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    [servers.data],
  );

  return (
    <form
      id="profile-form"
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        setShown(true);
        if (nameProblem) return;
        save.mutate(draft, {
          onSuccess: (response) => {
            notify('success', `${editing ? 'Saved' : 'Created'} the profile ${response.profile.name}.`);
            void navigate('/profiles');
          },
        });
      }}
    >
      <RailGrid>
        <Panel className="self-start">
          <PanelBody className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="profile-name">Name</Label>
                <Input
                  id="profile-name"
                  value={draft.name}
                  disabled={editing !== undefined}
                  aria-invalid={Boolean((shown && nameProblem) || placed.name)}
                  aria-describedby="profile-name-note"
                  placeholder="work"
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                />
                <p
                  id="profile-name-note"
                  className={cn(
                    'm-0 text-xs',
                    (shown && nameProblem) || placed.name ? 'text-tone-bad-text' : 'text-faint',
                  )}
                >
                  {placed.name
                    ? `Name ${placed.name}`
                    : shown && nameProblem
                      ? `Name ${nameProblem}.`
                      : editing
                        ? 'The name is part of the URL clients use, so it cannot change. To rename, create a new profile and delete this one.'
                        : `Lowercase letters, digits and hyphens. Clients connect to /mcp/p/${draft.name || '<name>'}.`}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="profile-description">Description</Label>
                <Input
                  id="profile-description"
                  value={draft.description}
                  placeholder="Optional"
                  onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                />
              </div>
            </div>
            {servers.isPending ? (
              <LoadingRows rows={2} label="Loading servers" />
            ) : (
              <ServerChecklist
                servers={list}
                selected={draft.servers}
                onChange={(next) => setDraft({ ...draft, servers: next })}
                problem={placed.servers}
              />
            )}
            <AccountRules
              servers={list.filter(
                (server) => draft.servers.includes(server.name) && (server.accounts?.length ?? 0) > 1,
              )}
              rules={draft.accounts ?? {}}
              onChange={(accounts) => setDraft({ ...draft, accounts })}
            />
            {placed.other.length > 0 ? (
              <div role="alert" className="text-tone-bad-text space-y-1 text-sm">
                {placed.other.map((problem) => (
                  <p key={problem} className="m-0">
                    {problem}
                  </p>
                ))}
              </div>
            ) : null}
          </PanelBody>
        </Panel>
        <ProfilePreview draft={draft} servers={list} />
      </RailGrid>
    </form>
  );
}

export function ProfileEditPage() {
  const params = useParams();
  const editingName = params.name;
  const profiles = useProfiles();
  const editing = editingName
    ? profiles.data?.profiles.find((profile) => profile.name === editingName)
    : undefined;
  const title = editingName ? `Edit ${editingName}` : 'New profile';

  return (
    <>
      <PageTitle
        sticky
        crumb={
          <>
            <Link to="/profiles" className="hover:underline">
              Profiles
            </Link>{' '}
            / {editingName ?? 'New'}
          </>
        }
        title={title}
        info={PAGE_INFO}
        actions={
          <>
            <Button type="button" variant="outline" asChild>
              <Link to="/profiles">Cancel</Link>
            </Button>
            <Button type="submit" form="profile-form">
              <CheckIcon aria-hidden="true" />
              {editingName ? 'Save profile' : 'Create profile'}
            </Button>
          </>
        }
      />
      {editingName === undefined ? (
        <ProfileForm initial={{ name: '', description: '', servers: [] }} />
      ) : profiles.isPending ? (
        <LoadingRows label="Loading the profile" />
      ) : profiles.error ? (
        <ErrorMessage error={profiles.error} title="Cannot load the profile" />
      ) : !editing || editing.builtIn ? (
        <EmptyState
          title={
            editing?.builtIn
              ? 'The default profile is built in'
              : `There is no profile named "${editingName}"`
          }
          action={
            <Button asChild>
              <Link to="/profiles">Back to profiles</Link>
            </Button>
          }
        >
          {editing?.builtIn ? 'It always has every enabled server and cannot be changed.' : null}
        </EmptyState>
      ) : (
        <ProfileForm
          key={editing.name}
          editing={editing}
          initial={{
            name: editing.name,
            description: editing.description ?? '',
            servers: editing.servers,
            ...(editing.accounts ? { accounts: editing.accounts } : {}),
          }}
        />
      )}
    </>
  );
}

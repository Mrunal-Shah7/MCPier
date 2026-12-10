// Server detail → Accounts: the server's own credentials are its "default" account; more accounts
// each set their own values for some env variables (stdio) or headers (http), and an OAuth
// server's account signs in on its own. Clients pick one with "account" in call_tool; the default
// is used otherwise. An account other than "default" connects the first time a call uses it.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogInIcon, PlusIcon, StarIcon, Trash2Icon, UsersIcon } from 'lucide-react';
import {
  ACCOUNT_API_PATHS,
  API_PATHS,
  AUTH_API_PATHS,
  DEFAULT_ACCOUNT,
  parseSecretRef,
  proposedSecretName,
  slugProblem,
  type AccountListResponse,
  type AccountSummary,
  type AuthStatusResponse,
  type ServerDetailResponse,
  type SignInStartResponse,
} from '@mcpier/shared';
import { api, describeError } from '@/lib/api';
import { queryKeys } from '@/lib/queries';
import { openSignInTab } from '@/lib/oauth';
import { ConfirmDialog, ErrorMessage } from '@/components/common';
import { EmptyLine, Panel, PanelBody, PanelHeader } from '@/components/kit';
import { Chip, StatusBadge, ToneBadge } from '@/components/status-badge';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const withAccount = (path: string, account: string) => `${path}?${new URLSearchParams({ account })}`;

/** An OAuth account's own sign-in state (the server's own is the Authorization section). */
function SignInState({ server, account }: { server: string; account: string }) {
  const status = useQuery({
    queryKey: queryKeys.auth(server, account),
    queryFn: () => api.get<AuthStatusResponse>(withAccount(AUTH_API_PATHS.status(server), account)),
  });
  if (!status.data) return null;
  return status.data.status.signedIn ? (
    <ToneBadge tone="ok">Signed in</ToneBadge>
  ) : (
    <ToneBadge tone="warn">Needs sign-in</ToneBadge>
  );
}

interface ValueRow {
  key: string;
  value: string;
  secret: boolean;
  /** The scheme word before the secret in a header (`Bearer`). */
  scheme?: string;
}

/** The rows the dialog starts with: every env variable or header the server sets. */
function rowsFor(detail: ServerDetailResponse): ValueRow[] {
  const config = detail.config;
  const map = config.transport === 'stdio' ? config.env : config.headers;
  return Object.entries(map ?? {}).map(([key, value]) => {
    const parsed = parseSecretRef(value, config.transport === 'stdio' ? 'env' : 'header');
    return {
      key,
      value: '',
      secret: parsed.kind === 'secret',
      ...(parsed.kind === 'secret' && parsed.prefix.trim() ? { scheme: parsed.prefix.trim() } : {}),
    };
  });
}

function AddAccountDialog({ detail, onClose }: { detail: ServerDetailResponse; onClose: () => void }) {
  const server = detail.server.name;
  const transport = detail.config.transport;
  const oauth = detail.config.transport === 'http' && detail.config.auth === 'oauth';
  const client = useQueryClient();
  const { notify } = useToast();
  const [name, setName] = useState('');
  const [label, setLabel] = useState('');
  const [rows, setRows] = useState<ValueRow[]>(() => rowsFor(detail));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const taken = new Set((detail.server.accounts ?? []).map((account) => account.name));
  const nameProblem = !name
    ? undefined
    : name === DEFAULT_ACCOUNT || taken.has(name)
      ? 'An account with this name exists.'
      : slugProblem(name)
        ? `The name ${slugProblem(name)}.`
        : undefined;
  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      // A value kept as a secret is stored first; the account holds only its reference.
      const values: Record<string, string> = {};
      for (const row of rows) {
        const value = row.value.trim();
        if (!value) continue;
        if (row.secret) {
          const secret = proposedSecretName(`${server}-${name}`, row.key);
          await api.put(API_PATHS.secret(secret), { value });
          values[row.key] = row.scheme ? `${row.scheme} secret:${secret}` : `secret:${secret}`;
        } else values[row.key] = value;
      }
      await api.post<AccountListResponse>(ACCOUNT_API_PATHS.list(server), {
        name,
        ...(label.trim() ? { label: label.trim() } : {}),
        ...(Object.keys(values).length > 0 ? { [transport === 'stdio' ? 'env' : 'headers']: values } : {}),
      });
      void client.invalidateQueries({ queryKey: queryKeys.server(server) });
      void client.invalidateQueries({ queryKey: queryKeys.secrets });
      notify(
        'success',
        `Added the account ${name}`,
        oauth ? 'Sign it in from the Accounts list.' : 'It connects the first time a call uses it.',
      );
      onClose();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add an account to {server}</DialogTitle>
          <DialogDescription>
            {oauth
              ? 'It signs in on its own, so it can be another user of the same service.'
              : `Give the values this account uses instead of the server's; anything left empty stays the server's.`}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="account-name" className="text-muted-foreground mb-1 block text-xs font-semibold">
              Name
            </Label>
            <Input
              id="account-name"
              className="font-mono"
              placeholder="work"
              value={name}
              aria-invalid={nameProblem !== undefined}
              onChange={(event) => setName(event.target.value.trim())}
            />
            {nameProblem ? (
              <p className="text-tone-bad-text mt-1 text-xs" role="alert">
                {nameProblem}
              </p>
            ) : null}
          </div>
          <div>
            <Label htmlFor="account-label" className="text-muted-foreground mb-1 block text-xs font-semibold">
              Label (optional)
            </Label>
            <Input
              id="account-label"
              placeholder="Work"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
          </div>
        </div>
        {rows.length > 0 ? (
          <fieldset className="m-0 space-y-2 border-0 p-0">
            <legend className="text-muted-foreground mb-1 text-xs font-semibold">
              {transport === 'stdio' ? 'Environment variables' : 'Headers'}
            </legend>
            {rows.map((row, index) => (
              <div key={row.key} className="grid items-center gap-2 sm:grid-cols-[minmax(0,10rem)_1fr_auto]">
                <span className="wrap-anywhere font-mono text-xs">{row.key}</span>
                <Input
                  aria-label={`${row.key} for this account`}
                  type={row.secret ? 'password' : 'text'}
                  autoComplete="off"
                  placeholder={row.scheme ? `${row.scheme} … (the token only)` : "The server's value"}
                  value={row.value}
                  onChange={(event) =>
                    setRows(
                      rows.map((item, at) => (at === index ? { ...item, value: event.target.value } : item)),
                    )
                  }
                />
                <label className="flex items-center gap-1.5 text-xs whitespace-nowrap">
                  <Checkbox
                    checked={row.secret}
                    onCheckedChange={(on) =>
                      setRows(
                        rows.map((item, at) => (at === index ? { ...item, secret: on === true } : item)),
                      )
                    }
                    aria-label={`Store ${row.key} as a secret`}
                  />
                  Secret
                </label>
              </div>
            ))}
          </fieldset>
        ) : null}
        {error ? <ErrorMessage error={error} title="The account was not added" /> : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={busy || !name || nameProblem !== undefined}
            onClick={() => void save()}
          >
            <PlusIcon aria-hidden="true" />
            {busy ? 'Adding…' : 'Add account'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AccountRow({ server, account, oauth }: { server: string; account: AccountSummary; oauth: boolean }) {
  const client = useQueryClient();
  const { notify } = useToast();
  const [removing, setRemoving] = useState(false);
  const own = account.name === DEFAULT_ACCOUNT;
  const refresh = () => void client.invalidateQueries({ queryKey: queryKeys.server(server) });
  const action = useMutation({
    mutationFn: async (kind: 'default' | 'start' | 'remove' | 'sign-in') => {
      if (kind === 'default') {
        await api.put(ACCOUNT_API_PATHS.defaultAccount(server), { account: account.name });
      } else if (kind === 'start') await api.post(ACCOUNT_API_PATHS.start(server, account.name));
      else if (kind === 'remove') await api.delete(ACCOUNT_API_PATHS.account(server, account.name));
      else {
        const tab = openSignInTab();
        try {
          const started = await api.post<SignInStartResponse>(
            withAccount(AUTH_API_PATHS.login(server), account.name),
          );
          if (tab) tab.location.replace(started.authorizationUrl);
          else window.open(started.authorizationUrl, '_blank', 'noopener');
        } catch (error) {
          tab?.close();
          throw error;
        }
      }
      return kind;
    },
    onSuccess: (kind) => {
      refresh();
      if (kind === 'default') notify('success', `${account.name} is now the default account of ${server}.`);
      if (kind === 'remove') notify('success', `Removed the account ${account.name}.`);
      if (kind === 'sign-in') notify('info', `Sign in to ${server} as ${account.name} in the new tab.`);
    },
    onError: (error) => {
      const { message, problems } = describeError(error);
      notify('error', `Could not change the account ${account.name}`, [message, ...problems].join('\n'));
    },
  });
  const notStarted = !own && account.status.state === 'stopped';
  return (
    <li
      className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-[13px]"
      data-account={account.name}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono font-semibold">{account.name}</span>
          {account.label ? <span className="text-muted-foreground">{account.label}</span> : null}
          {account.default ? <ToneBadge tone="info">Default</ToneBadge> : null}
          {notStarted ? <Chip>Starts on first use</Chip> : <StatusBadge state={account.status.state} />}
          {oauth && !own ? <SignInState server={server} account={account.name} /> : null}
        </div>
        <p className="text-faint m-0 text-xs">
          {own
            ? "The server's own settings and sign-in."
            : account.overrides.length > 0
              ? `Its own ${account.overrides.join(', ')}.`
              : oauth
                ? 'Its own sign-in.'
                : "The server's settings."}
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {oauth && !own ? (
          <Button type="button" size="sm" variant="outline" onClick={() => action.mutate('sign-in')}>
            <LogInIcon aria-hidden="true" />
            Sign in
          </Button>
        ) : null}
        {notStarted && !oauth ? (
          <Button type="button" size="sm" variant="outline" onClick={() => action.mutate('start')}>
            Connect now
          </Button>
        ) : null}
        {account.default ? null : (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => action.mutate('default')}
            aria-label={`Make ${account.name} the default account`}
          >
            <StarIcon aria-hidden="true" />
            Make default
          </Button>
        )}
        {own ? null : (
          <Button
            type="button"
            size="sm"
            variant="destructive-ghost"
            onClick={() => setRemoving(true)}
            aria-label={`Remove the account ${account.name}`}
          >
            <Trash2Icon aria-hidden="true" />
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={`Remove the account ${account.name}?`}
        description={`Calls can no longer use it${oauth ? ', and its sign-in is deleted' : ''}. Secrets it used stay on the Secrets page.`}
        confirmLabel="Remove account"
        onConfirm={() => action.mutate('remove')}
      />
    </li>
  );
}

/** The Accounts panel on Server detail. */
export function AccountsPanel({ detail }: { detail: ServerDetailResponse }) {
  const [adding, setAdding] = useState(false);
  const server = detail.server;
  const oauth = detail.config.transport === 'http' && detail.config.auth === 'oauth';
  const accounts: AccountSummary[] = server.accounts ?? [
    { name: DEFAULT_ACCOUNT, default: true, status: server.status, oauth, overrides: [] },
  ];
  return (
    <Panel aria-label="Accounts">
      <PanelHeader
        title="Accounts"
        info={`Use ${server.name} as more than one account. Clients choose one with "account" in call_tool, or get the default.`}
        actions={
          <Button type="button" size="sm" variant="outline" onClick={() => setAdding(true)}>
            <PlusIcon aria-hidden="true" />
            Add account
          </Button>
        }
      />
      {accounts.length > 1 ? (
        <ul className="m-0 list-none divide-y p-0" aria-label={`Accounts of ${server.name}`}>
          {accounts.map((account) => (
            <AccountRow key={account.name} server={server.name} account={account} oauth={oauth} />
          ))}
        </ul>
      ) : (
        <PanelBody>
          <EmptyLine>
            <span className="inline-flex items-center gap-1.5">
              <UsersIcon aria-hidden="true" className="size-4" />
              Only the server's own account. Add another to use a second login or key.
            </span>
          </EmptyLine>
        </PanelBody>
      )}
      {adding ? <AddAccountDialog detail={detail} onClose={() => setAdding(false)} /> : null}
    </Panel>
  );
}

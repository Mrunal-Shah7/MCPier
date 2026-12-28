// Server detail → Accounts: the server's own credentials are its "default" account; more accounts
// each set their own values for some env variables (stdio) or headers (http). Every account of a
// remote server, the default one included, signs in with headers or with its own OAuth sign-in
// (change 022). Clients pick one with "account" in call_tool; the default is used otherwise. An
// account other than "default" connects the first time a call uses it.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRoundIcon, LogInIcon, PlusIcon, StarIcon, Trash2Icon, UsersIcon } from 'lucide-react';
import {
  ACCOUNT_API_PATHS,
  API_PATHS,
  AUTH_API_PATHS,
  canAddAccount,
  DEFAULT_ACCOUNT,
  parseSecretRef,
  proposedSecretName,
  SLUG_MAX_LENGTH,
  slugProblem,
  type AccountListResponse,
  type AccountSummary,
  type AuthStatusResponse,
  type ServerDetailResponse,
  type SignInStartResponse,
} from '@mcpier/shared';
import { api, describeError } from '@/lib/api';
import { queryKeys, useSecrets } from '@/lib/queries';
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
import { SecretInput } from '@/components/ui/secret-input';
import { Label } from '@/components/ui/label';

const withAccount = (path: string, account: string) => `${path}?${new URLSearchParams({ account })}`;

type SignInKind = 'none' | 'oauth';

/**
 * The secret name for an account's own OAuth client secret: `<server>-<account>-client-secret`,
 * with `-2`, `-3`… when that name is taken; never longer than a secret name may be.
 */
export function clientSecretName(server: string, account: string, taken: Set<string>): string {
  return freeName(proposedSecretName(`${server}-${account}`, 'client-secret'), taken);
}

/** "How does this account sign in?": Headers or OAuth. */
function SignInChoice({
  value,
  onChange,
  name,
}: {
  value: SignInKind;
  onChange: (value: SignInKind) => void;
  name: string;
}) {
  const options: [SignInKind, string, string][] = [
    ['none', 'Headers', 'Values sent with each request, such as an API key.'],
    ['oauth', 'OAuth', 'Its own browser sign-in.'],
  ];
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="text-muted-foreground mb-1 text-xs font-semibold">
        How does this account sign in?
      </legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map(([key, label, hint]) => (
          <label
            key={key}
            className="has-[:checked]:border-primary has-[:focus-visible]:ring-ring/50 flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-[13px] has-[:focus-visible]:ring-[3px]"
          >
            <input
              type="radio"
              name={name}
              value={key}
              checked={value === key}
              onChange={() => onChange(key)}
              className="mt-0.5 cursor-pointer"
            />
            <span>
              <span className="block font-semibold">{label}</span>
              <span className="text-faint block text-xs">{hint}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface ClientFields {
  clientId: string;
  clientSecret: string;
  scopes: string;
  /** The stored reference of the client secret, kept while the same client ID stays and none is typed. */
  keepsSecret?: string;
  /** The client ID that secret belongs to. */
  storedClientId?: string;
}

/** An OAuth account's own client: Client ID, Client secret (stored as a secret) and Scopes, all optional. */
function ClientFieldset({
  value,
  onChange,
}: {
  value: ClientFields;
  onChange: (value: ClientFields) => void;
}) {
  return (
    <fieldset className="m-0 grid gap-3 border-0 p-0 sm:grid-cols-2">
      <legend className="text-muted-foreground mb-1 text-xs font-semibold">
        Its own OAuth client (optional; empty uses the server's, or registers one)
      </legend>
      <div>
        <Label htmlFor="account-client-id" className="text-muted-foreground mb-1 block text-xs font-semibold">
          Client ID
        </Label>
        <Input
          id="account-client-id"
          className="font-mono"
          autoComplete="off"
          value={value.clientId}
          onChange={(event) => onChange({ ...value, clientId: event.target.value })}
        />
      </div>
      <div>
        <Label
          htmlFor="account-client-secret"
          className="text-muted-foreground mb-1 block text-xs font-semibold"
        >
          Client secret
        </Label>
        <SecretInput
          id="account-client-secret"
          placeholder={value.keepsSecret ? 'Stored: leave empty to keep it' : undefined}
          disabled={!value.clientId.trim()}
          value={value.clientSecret}
          onChange={(event) => onChange({ ...value, clientSecret: event.target.value })}
        />
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor="account-scopes" className="text-muted-foreground mb-1 block text-xs font-semibold">
          Scopes (separated by spaces)
        </Label>
        <Input
          id="account-scopes"
          className="font-mono"
          autoComplete="off"
          value={value.scopes}
          onChange={(event) => onChange({ ...value, scopes: event.target.value })}
        />
      </div>
    </fieldset>
  );
}

const EMPTY_CLIENT: ClientFields = { clientId: '', clientSecret: '', scopes: '' };

/** An account's stored OAuth client, as the fields show it (its secret only as "stored"). */
function storedClient(detail: ServerDetailResponse, account: string): ClientFields {
  const oauth = (detail.config.accounts ?? []).find((entry) => entry.name === account)?.oauth;
  return {
    clientId: oauth?.clientId ?? '',
    clientSecret: '',
    scopes: (oauth?.scopes ?? []).join(' '),
    ...(oauth?.clientSecret ? { keepsSecret: oauth.clientSecret } : {}),
    ...(oauth?.clientId ? { storedClientId: oauth.clientId } : {}),
  };
}

/** A name for a new secret that no stored one has (`-2`, `-3`… when it is taken). */
function freeName(base: string, taken: ReadonlySet<string>): string {
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '' : `-${n}`;
    const name = `${base.slice(0, SLUG_MAX_LENGTH - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (!taken.has(name)) return name;
  }
}

/** The account's `oauth` block from the fields; a client secret is stored first, as `secret:<name>`. */
async function oauthBlock(
  fields: ClientFields,
  secretName: () => string,
): Promise<Record<string, unknown> | undefined> {
  const clientId = fields.clientId.trim();
  const scopes = fields.scopes.split(/\s+/).filter(Boolean);
  let clientSecret: string | undefined;
  if (clientId && fields.clientSecret.trim()) {
    const name = secretName();
    await api.put(API_PATHS.secret(name), { value: fields.clientSecret.trim() });
    clientSecret = `secret:${name}`;
  } else if (clientId && clientId === fields.storedClientId) clientSecret = fields.keepsSecret;
  const block = {
    ...(clientId ? { clientId } : {}),
    ...(clientSecret ? { clientSecret } : {}),
    ...(scopes.length > 0 ? { scopes } : {}),
  };
  return Object.keys(block).length > 0 ? block : undefined;
}

/** Starts an account's OAuth sign-in in a new tab. */
async function startSignIn(server: string, account: string): Promise<void> {
  const tab = openSignInTab();
  try {
    const path =
      account === DEFAULT_ACCOUNT
        ? AUTH_API_PATHS.login(server)
        : withAccount(AUTH_API_PATHS.login(server), account);
    const started = await api.post<SignInStartResponse>(path);
    if (tab) tab.location.replace(started.authorizationUrl);
    else window.open(started.authorizationUrl, '_blank', 'noopener');
  } catch (error) {
    tab?.close();
    throw error;
  }
}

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
  const serverOAuth = detail.config.transport === 'http' && detail.config.auth === 'oauth';
  const client = useQueryClient();
  const { notify } = useToast();
  const secrets = useSecrets();
  const [kind, setKind] = useState<SignInKind>(serverOAuth ? 'oauth' : 'none');
  const [fields, setFields] = useState<ClientFields>(EMPTY_CLIENT);
  const [added, setAdded] = useState(false);
  const oauth = transport === 'http' && kind === 'oauth';
  const [name, setName] = useState('');
  const [label, setLabel] = useState('');
  const [rows, setRows] = useState<ValueRow[]>(() => rowsFor(detail));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const taken = new Set((detail.server.accounts ?? []).map((account) => account.name));
  // An OAuth account of a header server leaves the server's secret headers out, so it has no rows for them.
  const visibleRows = oauth && !serverOAuth ? rows.filter((row) => !row.secret) : rows;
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
      const stored = new Set((secrets.data?.secrets ?? []).map((secret) => secret.name));
      // An OAuth account of a header server sends none of the server's secret headers (change 022).
      for (const row of oauth && !serverOAuth ? rows.filter((item) => !item.secret) : rows) {
        const value = row.value.trim();
        if (!value) continue;
        if (row.secret) {
          const secret = freeName(proposedSecretName(`${server}-${name}`, row.key), stored);
          await api.put(API_PATHS.secret(secret), { value });
          values[row.key] = row.scheme ? `${row.scheme} secret:${secret}` : `secret:${secret}`;
        } else values[row.key] = value;
      }
      const block = oauth
        ? await oauthBlock(fields, () => clientSecretName(server, name, stored))
        : undefined;
      await api.post<AccountListResponse>(ACCOUNT_API_PATHS.list(server), {
        name,
        ...(label.trim() ? { label: label.trim() } : {}),
        ...(Object.keys(values).length > 0 ? { [transport === 'stdio' ? 'env' : 'headers']: values } : {}),
        // Only a choice that differs from the server's is stored: the account then has its own way.
        ...(transport === 'http' && oauth !== serverOAuth ? { auth: kind } : {}),
        ...(block ? { oauth: block, ...(oauth === serverOAuth ? { auth: kind } : {}) } : {}),
      });
      void client.invalidateQueries({ queryKey: queryKeys.server(server) });
      void client.invalidateQueries({ queryKey: queryKeys.secrets });
      notify(
        'success',
        `Added the account ${name}`,
        oauth
          ? 'Sign it in now, or later from the Accounts list.'
          : 'It connects the first time a call uses it.',
      );
      if (oauth) setAdded(true);
      else onClose();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add an account to {server}</DialogTitle>
          <DialogDescription>
            {added
              ? `${name} is added. Sign it in now, or later from the Accounts list.`
              : oauth
                ? 'It signs in on its own, so it can be another user of the same service.'
                : `Give the values this account uses instead of the server's; anything left empty stays the server's.`}
          </DialogDescription>
        </DialogHeader>
        {added ? (
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Later
            </Button>
            <Button
              type="button"
              onClick={() => {
                startSignIn(server, name).then(
                  () => notify('info', `Sign in to ${server} as ${name} in the new tab.`),
                  (caught: unknown) => {
                    const { message, problems } = describeError(caught);
                    notify(
                      'error',
                      `Could not start the sign-in for ${name}`,
                      [message, ...problems].join('\n'),
                    );
                  },
                );
                onClose();
              }}
            >
              <LogInIcon aria-hidden="true" />
              Sign in now
            </Button>
          </DialogFooter>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label
                  htmlFor="account-name"
                  className="text-muted-foreground mb-1 block text-xs font-semibold"
                >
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
                <Label
                  htmlFor="account-label"
                  className="text-muted-foreground mb-1 block text-xs font-semibold"
                >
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
            {transport === 'http' ? (
              <SignInChoice name="account-sign-in" value={kind} onChange={setKind} />
            ) : null}
            {oauth ? <ClientFieldset value={fields} onChange={setFields} /> : null}
            {visibleRows.length > 0 ? (
              <fieldset className="m-0 space-y-2 border-0 p-0">
                <legend className="text-muted-foreground mb-1 text-xs font-semibold">
                  {transport === 'stdio' ? 'Environment variables' : 'Headers'}
                </legend>
                {visibleRows.map((row) => {
                  const index = rows.indexOf(row);
                  const ValueInput = row.secret ? SecretInput : Input;
                  return (
                    <div
                      key={row.key}
                      className="grid items-center gap-2 sm:grid-cols-[minmax(0,10rem)_1fr_auto]"
                    >
                      <span className="wrap-anywhere font-mono text-xs">{row.key}</span>
                      <ValueInput
                        aria-label={`${row.key} for this account`}
                        autoComplete="off"
                        placeholder={row.scheme ? `${row.scheme} … (the token only)` : "The server's value"}
                        value={row.value}
                        onChange={(event) =>
                          setRows(
                            rows.map((item, at) =>
                              at === index ? { ...item, value: event.target.value } : item,
                            ),
                          )
                        }
                      />
                      <label className="flex items-center gap-1.5 text-xs whitespace-nowrap">
                        <Checkbox
                          checked={row.secret}
                          onCheckedChange={(on) =>
                            setRows(
                              rows.map((item, at) =>
                                at === index ? { ...item, secret: on === true } : item,
                              ),
                            )
                          }
                          aria-label={`Store ${row.key} as a secret`}
                        />
                        Secret
                      </label>
                    </div>
                  );
                })}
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
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Change sign-in: the same choice as Add account, for one account (the default: the server's own `auth`). */
function ChangeSignInDialog({
  detail,
  account,
  onClose,
}: {
  detail: ServerDetailResponse;
  account: AccountSummary;
  onClose: () => void;
}) {
  const server = detail.server.name;
  const own = account.name === DEFAULT_ACCOUNT;
  const client = useQueryClient();
  const { notify } = useToast();
  const secrets = useSecrets();
  const [kind, setKind] = useState<SignInKind>(account.auth);
  const [fields, setFields] = useState<ClientFields>(() => storedClient(detail, account.name));
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const leavesOAuth = account.auth === 'oauth' && kind === 'none';
  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      if (own) {
        await api.patch(API_PATHS.server(server), { auth: kind });
      } else {
        const taken = new Set((secrets.data?.secrets ?? []).map((secret) => secret.name));
        const block =
          kind === 'oauth'
            ? await oauthBlock(fields, () => clientSecretName(server, account.name, taken))
            : undefined;
        await api.patch(ACCOUNT_API_PATHS.account(server, account.name), {
          auth: kind,
          // The fields show what is stored, so what they hold now is what it becomes.
          ...(kind === 'oauth' ? { oauth: block ?? null } : {}),
        });
      }
      void client.invalidateQueries({ queryKey: queryKeys.server(server) });
      void client.invalidateQueries({ queryKey: queryKeys.secrets });
      notify(
        'success',
        `${account.name} now signs in with ${kind === 'oauth' ? 'OAuth' : 'headers'}`,
        kind === 'oauth' ? 'Sign it in from its row.' : undefined,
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
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            Change how {account.name} signs in to {server}
          </DialogTitle>
          <DialogDescription>
            {own
              ? "The default account's sign-in is the server's own setting: this makes the same change as Edit."
              : 'Its own headers stay; OAuth signs it in on its own.'}
          </DialogDescription>
        </DialogHeader>
        <SignInChoice name={`sign-in-${account.name}`} value={kind} onChange={setKind} />
        {!own && kind === 'oauth' ? <ClientFieldset value={fields} onChange={setFields} /> : null}
        {error ? <ErrorMessage error={error} title="The sign-in was not changed" /> : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={busy || (kind === account.auth && (own || kind === 'none'))}
            onClick={() => (leavesOAuth ? setConfirming(true) : void save())}
          >
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={`Sign ${account.name} in with headers?`}
          description={
            own
              ? `Switching ${server} to headers signs out ${oauthCount(detail)} account(s) that sign in with OAuth through it and forgets their sign-ins.`
              : `Signing ${account.name} in with headers signs it out of ${server} and forgets its OAuth sign-in.`
          }
          confirmLabel="Sign out and switch"
          onConfirm={() => void save()}
        />
      </DialogContent>
    </Dialog>
  );
}

/** How many accounts sign in with OAuth through the server's own setting: the default and those that follow it. */
export function oauthCount(detail: ServerDetailResponse): number {
  const config = detail.config;
  if (config.transport !== 'http' || config.auth !== 'oauth') return 0;
  return 1 + (config.accounts ?? []).filter((account) => account.auth === undefined).length;
}

function AccountRow({
  detail,
  account,
  remote,
}: {
  detail: ServerDetailResponse;
  account: AccountSummary;
  remote: boolean;
}) {
  const server = detail.server.name;
  const oauth = account.auth === 'oauth';
  const client = useQueryClient();
  const { notify } = useToast();
  const [removing, setRemoving] = useState(false);
  const [changing, setChanging] = useState(false);
  const own = account.name === DEFAULT_ACCOUNT;
  const refresh = () => void client.invalidateQueries({ queryKey: queryKeys.server(server) });
  const action = useMutation({
    mutationFn: async (kind: 'default' | 'start' | 'remove' | 'sign-in') => {
      if (kind === 'default') {
        await api.put(ACCOUNT_API_PATHS.defaultAccount(server), { account: account.name });
      } else if (kind === 'start') await api.post(ACCOUNT_API_PATHS.start(server, account.name));
      else if (kind === 'remove') await api.delete(ACCOUNT_API_PATHS.account(server, account.name));
      else await startSignIn(server, account.name);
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
          {remote ? <Chip>{oauth ? 'OAuth' : 'Headers'}</Chip> : null}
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
        {remote ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setChanging(true)}
            aria-label={`Change how ${account.name} signs in`}
          >
            <KeyRoundIcon aria-hidden="true" />
            Change sign-in
          </Button>
        ) : null}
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
      {changing ? (
        <ChangeSignInDialog detail={detail} account={account} onClose={() => setChanging(false)} />
      ) : null}
    </li>
  );
}

/** The Accounts panel on Server detail. */
export function AccountsPanel({ detail }: { detail: ServerDetailResponse }) {
  const [adding, setAdding] = useState(false);
  const server = detail.server;
  const remote = detail.config.transport === 'http';
  const oauth = remote && detail.config.auth === 'oauth';
  const accounts: AccountSummary[] = server.accounts ?? [
    {
      name: DEFAULT_ACCOUNT,
      default: true,
      status: server.status,
      auth: oauth ? 'oauth' : 'none',
      oauth,
      overrides: [],
    },
  ];
  const canAdd = canAddAccount(detail.config);
  return (
    <Panel aria-label="Accounts">
      <PanelHeader
        title="Accounts"
        info={`Use ${server.name} as more than one account. Clients choose one with "account" in call_tool, or get the default.`}
        actions={
          canAdd ? (
            <Button type="button" size="sm" variant="outline" onClick={() => setAdding(true)}>
              <PlusIcon aria-hidden="true" />
              Add account
            </Button>
          ) : null
        }
      />
      {canAdd ? null : (
        <PanelBody>
          <p className="text-faint m-0 text-xs" data-testid="no-credentials">
            This server uses no credentials, so it has nothing a second account could change.{' '}
            {remote
              ? 'Add a header or switch it to OAuth to add accounts.'
              : 'Add an environment variable to add accounts.'}
          </p>
        </PanelBody>
      )}
      {accounts.length > 1 ? (
        <ul className="m-0 list-none divide-y p-0" aria-label={`Accounts of ${server.name}`}>
          {accounts.map((account) => (
            <AccountRow key={account.name} detail={detail} account={account} remote={remote} />
          ))}
        </ul>
      ) : !canAdd ? null : (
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

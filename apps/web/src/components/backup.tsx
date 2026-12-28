// Settings → Backup & restore. "Back up…" saves the chosen servers (all by default), the profiles
// that list them, optionally the settings, and the values of their secrets encrypted with a
// passphrase, as one JSON file. "Restore…" reads such a file, previews it (what clashes with a
// server here, which secrets exist, what moves to this computer's user folder, what is not found
// here) and restores it with a choice per server and per existing secret. OAuth sign-ins never
// travel: those servers sign in again.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArchiveRestoreIcon, DownloadIcon, FileUpIcon } from 'lucide-react';
import {
  BACKUP_API_PATHS,
  BACKUP_PASSPHRASE_MIN_LENGTH,
  backupFileName,
  backupFileProblem,
  revealHidden,
  revealName,
  typedInCredentials,
  type BackupFile,
  type BackupPreview,
  type BackupRestoreResponse,
  type RestoreSecretChoice,
  type RestoreSkillChoice,
  type RestoreServerChoice,
} from '@mcpier/shared';
import { api } from '@/lib/api';
import { useOwnSkills } from '@/lib/own-skills';
import { queryKeys, useSecrets, useServers } from '@/lib/queries';
import { registryKeys } from '@/lib/registry';
import { ErrorMessage } from '@/components/common';
import { Panel, PanelBody, PanelHeader } from '@/components/kit';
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
import { Input } from '@/components/ui/input';
import { SecretInput } from '@/components/ui/secret-input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';

/** Saves a text as a file through the browser's download (nothing leaves this computer). */
function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function BackupDialog({ onClose }: { onClose: () => void }) {
  const servers = useServers();
  const secrets = useSecrets();
  const { notify } = useToast();
  const names = (servers.data?.servers ?? []).map((server) => server.name);
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [settings, setSettings] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  /** What looks like a credential and is in the file that was just saved without secrets. */
  const [left, setLeft] = useState<string[]>();
  const chosen = names.filter((name) => !unticked.has(name));
  const own = (useOwnSkills().data?.skills ?? []).filter((skill) => skill.server === undefined);
  const [withSkills, setWithSkills] = useState(true);
  const skillsGo = withSkills && own.length > 0;
  // A passphrase is needed when a chosen server uses a stored secret.
  const usedSecrets = (secrets.data?.secrets ?? []).filter((secret) =>
    secret.usedBy.some((server) => chosen.includes(server)),
  );
  const [withSecrets, setWithSecrets] = useState(true);
  const needsPassphrase = withSecrets && usedSecrets.length > 0;
  const problem = !needsPassphrase
    ? undefined
    : passphrase.length < BACKUP_PASSPHRASE_MIN_LENGTH
      ? `At least ${BACKUP_PASSPHRASE_MIN_LENGTH} characters.`
      : passphrase !== again
        ? 'The two passphrases differ.'
        : undefined;
  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const file = await api.post<BackupFile>(BACKUP_API_PATHS.export, {
        ...(unticked.size > 0 ? { servers: chosen } : {}),
        settings,
        ...(own.length > 0 ? { skills: withSkills } : {}),
        ...(withSecrets ? {} : { secrets: false }),
        ...(needsPassphrase ? { passphrase } : {}),
      });
      download(backupFileName(), `${JSON.stringify(file, null, 2)}\n`);
      notify(
        'success',
        `Backup saved: ${chosen.length} ${chosen.length === 1 ? 'server' : 'servers'}${file.skills ? `, ${file.skills.length} of your skills` : ''}`,
        needsPassphrase ? 'Keep the passphrase: restoring needs it.' : undefined,
      );
      const typedIn = withSecrets ? [] : typedInCredentials(file).map(revealName);
      if (typedIn.length > 0) {
        setLeft(typedIn);
        return;
      }
      onClose();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };
  if (left) {
    return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>The backup still holds credentials</DialogTitle>
            <DialogDescription>
              It was saved without your secrets. But these look like credentials typed into the servers'
              entries instead of kept as secrets, so they are in the file as they are. There may be more:
            </DialogDescription>
          </DialogHeader>
          <ul className="m-0 list-disc space-y-1 pl-5 text-sm" aria-label="Credentials in the file">
            {left.map((place) => (
              <li key={place} className="wrap-anywhere">
                {place}
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground m-0 text-xs">
            Before you give the file to anybody, move them to the Secrets page, refer to them in the servers,
            and back up again.
          </p>
          <DialogFooter>
            <Button type="button" onClick={onClose}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Back up</DialogTitle>
          <DialogDescription>
            Saves the servers, the profiles that list them, their secrets if you want, and your own skills in
            one file to restore on another computer. Sign-ins are not included.
          </DialogDescription>
        </DialogHeader>
        <fieldset className="m-0 min-w-0 space-y-1.5 border-0 p-0">
          <legend className="text-muted-foreground mb-1 flex w-full items-center text-xs font-semibold">
            Servers ({chosen.length} of {names.length})
            <button
              type="button"
              className="text-foreground ml-auto font-normal underline"
              onClick={() => setUnticked(unticked.size === 0 ? new Set(names) : new Set())}
            >
              {unticked.size === 0 ? 'None' : 'All'}
            </button>
          </legend>
          {names.length === 0 ? <p className="text-faint m-0 text-sm">No servers yet.</p> : null}
          <ul
            className="m-0 max-h-56 list-none space-y-1 overflow-auto rounded-lg border p-2"
            aria-label="Servers to back up"
          >
            {names.map((name) => (
              <li key={name}>
                <label className="flex items-center gap-2 text-[13px]">
                  <Checkbox
                    checked={!unticked.has(name)}
                    onCheckedChange={(on) => {
                      const next = new Set(unticked);
                      if (on === true) next.delete(name);
                      else next.add(name);
                      setUnticked(next);
                    }}
                    aria-label={name}
                  />
                  <span className="font-mono">{name}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
        <label className="flex items-center gap-2 text-[13px]">
          <Checkbox
            checked={settings}
            onCheckedChange={(on) => setSettings(on === true)}
            aria-label="Include settings"
          />
          <span>Include settings (the port stays each computer's own)</span>
        </label>
        {own.length > 0 ? (
          <label className="flex items-center gap-2 text-[13px]">
            <Checkbox checked={withSkills} onCheckedChange={(on) => setWithSkills(on === true)} />
            <span>Include your skills that belong to no server ({own.length})</span>
          </label>
        ) : null}
        {usedSecrets.length > 0 ? (
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 text-[13px]">
              <Checkbox checked={withSecrets} onCheckedChange={(on) => setWithSecrets(on === true)} />
              <span>Include their secrets ({usedSecrets.length}), encrypted with a passphrase</span>
            </label>
            {withSecrets ? null : (
              <p className="text-muted-foreground m-0 text-xs">
                The file names them without their values (
                {usedSecrets.map((secret) => secret.name).join(', ')}). After a restore, add them on the
                Secrets page. Addresses, arguments and everything else typed into a server's entry are in the
                file as they are.
              </p>
            )}
          </div>
        ) : null}
        {needsPassphrase ? (
          <div className="space-y-2">
            <p className="text-muted-foreground m-0 text-xs">
              {usedSecrets.length === 1 ? 'One secret goes' : `${usedSecrets.length} secrets go`} with these
              servers ({usedSecrets.map((secret) => secret.name).join(', ')}), encrypted with a passphrase.
              Restoring asks for it; it cannot be recovered.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <Label
                  htmlFor="backup-passphrase"
                  className="text-muted-foreground mb-1 block text-xs font-semibold"
                >
                  Passphrase
                </Label>
                <Input
                  id="backup-passphrase"
                  type="password"
                  autoComplete="new-password"
                  value={passphrase}
                  onChange={(event) => setPassphrase(event.target.value)}
                />
              </div>
              <div>
                <Label
                  htmlFor="backup-passphrase-again"
                  className="text-muted-foreground mb-1 block text-xs font-semibold"
                >
                  Passphrase again
                </Label>
                <Input
                  id="backup-passphrase-again"
                  type="password"
                  autoComplete="new-password"
                  value={again}
                  onChange={(event) => setAgain(event.target.value)}
                />
              </div>
            </div>
            {problem && (passphrase || again) ? (
              <p className="text-tone-bad-text m-0 text-xs" role="alert">
                {problem}
              </p>
            ) : null}
          </div>
        ) : null}
        {error ? <ErrorMessage error={error} title="No backup was made" /> : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={busy || (chosen.length === 0 && !skillsGo) || problem !== undefined}
            onClick={() => void save()}
          >
            <DownloadIcon aria-hidden="true" />
            {busy ? 'Saving…' : 'Save backup'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const SERVER_CHOICES_NEW: { value: RestoreServerChoice; label: string }[] = [
  { value: 'add', label: 'Restore' },
  { value: 'skip', label: 'Skip' },
];

function serverChoicesHere(renameTo: string): { value: RestoreServerChoice; label: string }[] {
  return [
    { value: 'skip', label: 'Skip (keep the one here)' },
    { value: 'replace', label: 'Replace the one here' },
    { value: 'rename', label: `Keep both (as ${renameTo})` },
  ];
}

function RestoreDialog({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const { notify } = useToast();
  const [file, setFile] = useState<{ name: string; backup: BackupFile } | undefined>();
  const [fileProblem, setFileProblem] = useState<string | undefined>();
  const [passphrase, setPassphrase] = useState('');
  const [preview, setPreview] = useState<BackupPreview | undefined>();
  const [servers, setServers] = useState<Record<string, RestoreServerChoice>>({});
  const [secrets, setSecrets] = useState<Record<string, RestoreSecretChoice>>({});
  const [skills, setSkills] = useState<Record<string, RestoreSkillChoice>>({});
  const [settings, setSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const pick = async (picked: File | undefined) => {
    setPreview(undefined);
    setError(undefined);
    setFile(undefined);
    setFileProblem(undefined);
    if (!picked) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await picked.text());
    } catch {
      setFileProblem('That file is not an MCPier backup (it is not JSON).');
      return;
    }
    const problem = backupFileProblem(parsed);
    if (problem) setFileProblem(problem);
    // A file edited by hand may leave the profiles out.
    else
      setFile({
        name: picked.name,
        backup: { ...(parsed as BackupFile), profiles: (parsed as BackupFile).profiles ?? [] },
      });
  };
  const open = async () => {
    if (!file) return;
    setBusy(true);
    setError(undefined);
    try {
      const answer = await api.post<BackupPreview>(BACKUP_API_PATHS.preview, {
        backup: file.backup,
        ...(passphrase ? { passphrase } : {}),
      });
      setPreview(answer);
      setServers(
        Object.fromEntries(
          answer.servers.map((server) => [server.name, server.problem || server.exists ? 'skip' : 'add']),
        ),
      );
      setSecrets(
        Object.fromEntries(
          answer.secrets.filter((secret) => secret.exists).map((secret) => [secret.name, 'keep']),
        ),
      );
      setSettings(false);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };
  const restore = async () => {
    if (!file || !preview) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await api.post<BackupRestoreResponse>(BACKUP_API_PATHS.restore, {
        backup: file.backup,
        ...(passphrase ? { passphrase } : {}),
        servers,
        secrets,
        ...(Object.keys(skills).length > 0 ? { skills } : {}),
        settings,
      });
      for (const key of [
        queryKeys.servers,
        queryKeys.secrets,
        queryKeys.profiles,
        queryKeys.settings,
        queryKeys.metaTexts,
        queryKeys.ownSkills,
        queryKeys.tools,
      ]) {
        void client.invalidateQueries({ queryKey: key });
      }
      void client.invalidateQueries({ queryKey: registryKeys.updates });
      const count = result.added.length + result.replaced.length + result.renamed.length;
      const notes = [
        result.skillsRestored?.length ? `Your skills: ${result.skillsRestored.join(', ')}.` : '',
        result.signIn.length > 0 ? `Sign in again: ${result.signIn.join(', ')}.` : '',
        result.secretsMissing.length > 0 ? `Still missing secrets: ${result.secretsMissing.join(', ')}.` : '',
      ].filter(Boolean);
      notify(
        'success',
        `Restored ${count} ${count === 1 ? 'server' : 'servers'}`,
        notes.join(' ') || undefined,
      );
      onClose();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };
  const restoring = preview?.servers.filter((server) => servers[server.name] !== 'skip') ?? [];
  const neededSecrets = new Set(restoring.flatMap((server) => server.secrets));
  const missing =
    preview?.secrets.filter(
      (secret) => neededSecrets.has(secret.name) && !secret.included && !secret.exists,
    ) ?? [];
  const signIn = restoring.filter((server) => server.oauth);
  const restoredSkills = (preview?.skills ?? []).filter(
    ({ name, exists, problem }) => !problem && (!exists || skills[name] === 'replace'),
  ).length;
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Restore a backup</DialogTitle>
          <DialogDescription>
            {preview
              ? `Made ${new Date(preview.createdAt).toLocaleString()} by MCPier ${preview.mcpierVersion}. Choose what to restore.`
              : 'Pick a backup file made by MCPier. Nothing changes until you confirm.'}
          </DialogDescription>
        </DialogHeader>
        {!preview ? (
          <form
            id="restore-open"
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (file && !busy && (file.backup.secrets === undefined || passphrase)) void open();
            }}
          >
            <div>
              <Label
                htmlFor="restore-file"
                className="text-muted-foreground mb-1 block text-xs font-semibold"
              >
                Backup file
              </Label>
              <Input
                id="restore-file"
                type="file"
                accept=".json,application/json"
                onChange={(event) => void pick(event.target.files?.[0])}
              />
              {fileProblem ? (
                <p className="text-tone-bad-text mt-1 text-xs" role="alert">
                  {fileProblem}
                </p>
              ) : null}
            </div>
            {file ? (
              <p className="text-muted-foreground m-0 text-xs">
                {file.backup.servers.length} {file.backup.servers.length === 1 ? 'server' : 'servers'}
                {file.backup.profiles.length > 0
                  ? `, ${file.backup.profiles.length} ${file.backup.profiles.length === 1 ? 'profile' : 'profiles'}`
                  : ''}
                {file.backup.settings ? ', settings' : ''}
                {file.backup.secrets
                  ? `, ${file.backup.secrets.names.length} encrypted ${file.backup.secrets.names.length === 1 ? 'secret' : 'secrets'}`
                  : ''}
                .
              </p>
            ) : null}
            {file?.backup.secrets ? (
              <div>
                <Label
                  htmlFor="restore-passphrase"
                  className="text-muted-foreground mb-1 block text-xs font-semibold"
                >
                  Passphrase
                </Label>
                <SecretInput
                  id="restore-passphrase"
                  value={passphrase}
                  onChange={(event) => setPassphrase(event.target.value)}
                />
              </div>
            ) : null}
          </form>
        ) : (
          <div className="space-y-4 text-[13px]">
            {preview.home ? (
              <p className="text-muted-foreground m-0 text-xs">
                Paths under <span className="font-mono">{preview.home.from}</span> move to{' '}
                <span className="font-mono">{preview.home.to}</span>.
              </p>
            ) : null}
            <section aria-label="Servers in the backup" className="space-y-2">
              <h3 className="m-0 text-sm font-semibold">Servers</h3>
              <ul className="m-0 list-none divide-y rounded-lg border p-0">
                {preview.servers.map((server) => (
                  <li key={server.name} className="space-y-1.5 px-3 py-2.5" data-restore-server={server.name}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold">{server.name}</span>
                      {server.exists ? <ToneBadge tone="warn">Already here</ToneBadge> : <Chip>New</Chip>}
                      {server.oauth ? <Chip>Signs in again</Chip> : null}
                      <Select
                        aria-label={`What to do with ${server.name}`}
                        className="ml-auto"
                        controlSize="sm"
                        disabled={server.problem !== undefined}
                        value={servers[server.name] ?? 'skip'}
                        onChange={(event) =>
                          setServers({ ...servers, [server.name]: event.target.value as RestoreServerChoice })
                        }
                      >
                        {(server.exists ? serverChoicesHere(server.renameTo) : SERVER_CHOICES_NEW).map(
                          (choice) => (
                            <option key={choice.value} value={choice.value}>
                              {choice.label}
                            </option>
                          ),
                        )}
                      </Select>
                    </div>
                    <p className="text-muted-foreground wrap-anywhere m-0 font-mono text-xs">
                      {server.summary}
                    </p>
                    {server.problem ? (
                      <p className="text-tone-bad-text m-0 text-xs">Cannot be restored: {server.problem}</p>
                    ) : null}
                    {server.commandMissing ? (
                      <p className="text-tone-warn-text m-0 text-xs">
                        <span className="font-mono">{server.commandMissing}</span> is not found on this
                        computer.
                      </p>
                    ) : null}
                    {server.foreignPaths?.map(({ field, value }) => (
                      <p key={field} className="text-tone-warn-text wrap-anywhere m-0 text-xs">
                        Still a Windows path: <span className="font-mono">{value}</span>
                      </p>
                    ))}
                    {server.paths.length > 0 ? (
                      <ul
                        className="text-faint m-0 list-none space-y-0.5 p-0 text-xs"
                        aria-label={`Paths moved for ${server.name}`}
                      >
                        {server.paths.map((change) => (
                          <li key={change.field} className="wrap-anywhere">
                            {change.field}: <span className="font-mono">{change.to}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
            {preview.secrets.some((secret) => secret.exists && secret.included) ? (
              <section aria-label="Secrets already here" className="space-y-2">
                <h3 className="m-0 text-sm font-semibold">Secrets already here</h3>
                <ul className="m-0 list-none divide-y rounded-lg border p-0">
                  {preview.secrets
                    .filter((secret) => secret.exists && secret.included)
                    .map((secret) => (
                      <li key={secret.name} className="flex flex-wrap items-center gap-2 px-3 py-2">
                        <span className="font-mono">{secret.name}</span>
                        <span className="text-faint text-xs">used by {secret.usedBy.join(', ')}</span>
                        <Select
                          aria-label={`What to do with the secret ${secret.name}`}
                          className="ml-auto"
                          controlSize="sm"
                          value={secrets[secret.name] ?? 'keep'}
                          onChange={(event) =>
                            setSecrets({
                              ...secrets,
                              [secret.name]: event.target.value as RestoreSecretChoice,
                            })
                          }
                        >
                          <option value="keep">Keep the value here</option>
                          <option value="overwrite">Overwrite with the backup's</option>
                        </Select>
                      </li>
                    ))}
                </ul>
              </section>
            ) : null}
            {preview.skills?.length ? (
              <section aria-label="Your skills" className="space-y-2">
                <h3 className="m-0 text-sm font-semibold">Your skills</h3>
                <ul className="m-0 list-none divide-y rounded-lg border p-0">
                  {preview.skills.map(({ name, exists, same, finding, problem }) => (
                    <li key={name} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <span className="font-mono">{name}</span>
                      <span className="text-muted-foreground text-xs">
                        {problem
                          ? `Cannot be restored: ${problem}`
                          : same
                            ? 'Here already, the same'
                            : finding
                              ? 'Off until you switch it on: the firewall finds something in it'
                              : ''}
                      </span>
                      {exists && !same && !problem ? (
                        <Select
                          aria-label={`What to do with the skill ${name}`}
                          className="ml-auto"
                          controlSize="sm"
                          value={skills[name] ?? 'keep'}
                          onChange={(event) =>
                            setSkills({ ...skills, [name]: event.target.value as RestoreSkillChoice })
                          }
                        >
                          <option value="keep">Keep the one here</option>
                          <option value="replace">Replace with the backup's</option>
                        </Select>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {preview.settings ? (
              <label className="flex items-start gap-2">
                <Checkbox
                  checked={settings}
                  onCheckedChange={(on) => setSettings(on === true)}
                  aria-label="Restore settings"
                />
                <span>
                  Restore settings (all but the port)
                  {preview.settingsPaths.length > 0
                    ? `; ${preview.settingsPaths.length} extra PATH ${preview.settingsPaths.length === 1 ? 'folder moves' : 'folders move'} to this user folder`
                    : ''}
                </span>
              </label>
            ) : null}
            {preview.foreignSettingsPaths?.map(({ field, value }) => (
              <p key={field} className="text-tone-warn-text wrap-anywhere m-0 text-xs">
                Extra PATH folder: Still a Windows path: <span className="font-mono">{value}</span>
              </p>
            ))}
            {settings && preview.metaTexts?.length ? (
              <section aria-label="Texts for the model" className="space-y-2">
                <h3 className="m-0 text-sm font-semibold">Changes these texts for the model:</h3>
                <ul className="m-0 list-none divide-y rounded-lg border p-0">
                  {preview.metaTexts.map(({ name, text }) => (
                    <li key={name} className="space-y-1 px-3 py-2">
                      <span className="font-mono font-semibold">{name}</span>
                      <p className="text-muted-foreground wrap-anywhere m-0 text-xs whitespace-pre-wrap">
                        {text === undefined ? "back to MCPier's own" : revealHidden(text)}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {preview.profiles.length > 0 ? (
              <p className="text-muted-foreground m-0 text-xs">
                Profiles:{' '}
                {preview.profiles
                  .map((profile) => `${profile.name}${profile.exists ? ' (merged)' : ''}`)
                  .join(', ')}
                .
              </p>
            ) : null}
            {missing.length > 0 ? (
              <p className="text-tone-warn-text m-0 text-xs" role="status">
                Not in the backup and not here: {missing.map((secret) => secret.name).join(', ')}. Add{' '}
                {missing.length === 1 ? 'it' : 'them'} on the Secrets page.
              </p>
            ) : null}
            {signIn.length > 0 ? (
              <p className="text-muted-foreground m-0 text-xs">
                Sign-ins are not in backups: {signIn.map((server) => server.name).join(', ')} will ask you to
                sign in.
              </p>
            ) : null}
          </div>
        )}
        {error ? (
          <ErrorMessage error={error} title={preview ? 'Nothing was restored' : 'Cannot open the backup'} />
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {preview ? (
            <Button
              type="button"
              disabled={busy || (restoring.length === 0 && !settings && restoredSkills === 0)}
              onClick={() => void restore()}
            >
              <ArchiveRestoreIcon aria-hidden="true" />
              {busy
                ? 'Restoring…'
                : restoring.length === 0
                  ? restoredSkills > 0
                    ? 'Restore skills'
                    : 'Restore settings'
                  : `Restore ${restoring.length} ${restoring.length === 1 ? 'server' : 'servers'}`}
            </Button>
          ) : (
            <Button
              type="submit"
              form="restore-open"
              disabled={busy || !file || (file.backup.secrets !== undefined && !passphrase)}
            >
              <FileUpIcon aria-hidden="true" />
              {busy ? 'Opening…' : 'Preview'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The Settings panel: Back up… and Restore…. */
export function BackupPanel() {
  const [dialog, setDialog] = useState<'backup' | 'restore' | undefined>();
  return (
    <Panel aria-label="Backup and restore">
      <PanelHeader
        title="Backup & restore"
        info="Move your servers to another computer: their profiles, settings if you like, and their secrets encrypted with a passphrase. Sign-ins stay on this computer."
      />
      <PanelBody className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => setDialog('backup')}>
          <DownloadIcon aria-hidden="true" />
          Back up…
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setDialog('restore')}>
          <ArchiveRestoreIcon aria-hidden="true" />
          Restore…
        </Button>
      </PanelBody>
      {dialog === 'backup' ? <BackupDialog onClose={() => setDialog(undefined)} /> : null}
      {dialog === 'restore' ? <RestoreDialog onClose={() => setDialog(undefined)} /> : null}
    </Panel>
  );
}

// `mcpier backup [file]` and `mcpier restore <file>`: the same backup and restore as Settings →
// Backup & restore. A passphrase is never a command-line argument (it would end up in shell
// history): it is read from a hidden prompt, or from standard input when piped.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  API_PATHS,
  BACKUP_API_PATHS,
  BACKUP_PASSPHRASE_MIN_LENGTH,
  backupFileName,
  backupFileProblem,
  OWN_SKILLS_API_PATHS,
  revealHidden,
  revealName,
  type BackupFile,
  type BackupPreview,
  type BackupRestoreResponse,
  type OwnSkillsResponse,
  type RestoreSecretChoice,
  type RestoreSkillChoice,
  type RestoreServerChoice,
  type SecretListResponse,
  type ServerListResponse,
  typedInCredentials,
} from '@mcpier/shared';
import { connectApi } from '../api.js';
import { CliError } from '../errors.js';
import { printJson, printJsonSafe, table } from '../format.js';
import { isInteractive, readHidden, readStdin, terminalPrompter, type Prompter } from '../prompt.js';

export interface PassphraseReader {
  /** Asks without echoing (a terminal), or reads standard input once (piped). */
  read(question: string): Promise<string>;
  interactive: boolean;
}

const defaultReader = (): PassphraseReader => ({
  interactive: Boolean(process.stdin.isTTY),
  read: (question) => (process.stdin.isTTY ? readHidden(question) : readStdin()),
});

export interface BackupOptions {
  server?: string[];
  settings?: boolean;
  skills?: boolean;
  /** `--no-secrets` makes it false. */
  secrets?: boolean;
  force?: boolean;
  json?: boolean;
}

export async function backupCommand(
  file: string | undefined,
  options: BackupOptions,
  reader: PassphraseReader = defaultReader(),
): Promise<number> {
  const target = resolve(file ?? backupFileName());
  if (existsSync(target) && !options.force) {
    throw new CliError(`${target} already exists; nothing was written.`, {
      hint: 'Give another file name, or add --force to replace it.',
    });
  }
  const api = await connectApi();
  const [servers, secrets] = await Promise.all([
    api.request<ServerListResponse>('GET', API_PATHS.servers),
    api.request<SecretListResponse>('GET', API_PATHS.secrets),
  ]);
  const known = servers.servers.map((server) => server.name);
  for (const name of options.server ?? []) {
    if (!known.includes(name)) throw new CliError(`No server named "${name}".`);
  }
  const chosen = options.server?.length ? options.server : known;
  const used = secrets.secrets.filter((secret) => secret.usedBy.some((server) => chosen.includes(server)));
  let passphrase: string | undefined;
  const withSecrets = options.secrets !== false;
  if (withSecrets && used.length > 0) {
    console.error(
      `${used.length === 1 ? 'One secret goes' : `${used.length} secrets go`} with these servers (${used
        .map((secret) => secret.name)
        .join(', ')}), encrypted with a passphrase. Restoring asks for it; it cannot be recovered.`,
    );
    passphrase = await reader.read('Passphrase (input hidden): ');
    if (passphrase.length < BACKUP_PASSPHRASE_MIN_LENGTH) {
      throw new CliError(`The passphrase must be at least ${BACKUP_PASSPHRASE_MIN_LENGTH} characters long.`);
    }
    if (reader.interactive && (await reader.read('Passphrase again: ')) !== passphrase) {
      throw new CliError('The two passphrases differ; nothing was written.');
    }
  }
  const backup = await api.request<BackupFile>('POST', BACKUP_API_PATHS.export, {
    ...(options.server?.length ? { servers: options.server } : {}),
    settings: options.settings === true,
    ...(options.skills ? { skills: true } : {}),
    ...(withSecrets ? {} : { secrets: false }),
    ...(passphrase ? { passphrase } : {}),
  });
  writeFileSync(target, `${JSON.stringify(backup, null, 2)}\n`);
  const typedIn = withSecrets ? [] : typedInCredentials(backup).map(revealName);
  if (options.json) {
    printJson({
      file: target,
      servers: backup.servers.length,
      secrets: backup.secrets?.names ?? [],
      ...(withSecrets ? {} : { typedIn }),
    });
    return 0;
  }
  console.log(
    `Backup saved to ${target}: ${backup.servers.length} ${backup.servers.length === 1 ? 'server' : 'servers'}` +
      `${backup.profiles.length > 0 ? `, ${backup.profiles.length} ${backup.profiles.length === 1 ? 'profile' : 'profiles'}` : ''}` +
      `${backup.settings ? ', settings' : ''}` +
      `${backup.skills ? `, ${backup.skills.length} of your skills` : ''}` +
      `${backup.secrets ? `, ${backup.secrets.names.length} encrypted ${backup.secrets.names.length === 1 ? 'secret' : 'secrets'}` : ''}.`,
  );
  if (!withSecrets && used.length > 0) {
    console.log(
      `Secrets are named without their values: ${used.map((secret) => secret.name).join(', ')}. After a restore, add them with: mcpier secret set <name>`,
    );
  }
  if (!withSecrets) {
    console.log(
      "Addresses, arguments and everything else typed into a server's entry are in the file as they are.",
    );
  }
  if (typedIn.length > 0) {
    console.log(
      `These look like credentials: ${typedIn.join('; ')}. Keep them as secrets before you give the file to anybody.`,
    );
  }
  if (backup.missingSecrets?.length) {
    console.log(`Not stored here, so not in the backup: ${backup.missingSecrets.join(', ')}.`);
  }
  if (options.server?.length && !options.skills) {
    const own = await api.request<OwnSkillsResponse>('GET', OWN_SKILLS_API_PATHS.list);
    const left = own.skills.filter((skill) => skill.server === undefined).length;
    if (left > 0)
      console.log(
        `Left out: ${left} of your skills ${left === 1 ? 'that belongs' : 'that belong'} to no server (add --skills to include ${left === 1 ? 'it' : 'them'}).`,
      );
  }
  console.log('Sign-ins are not included: OAuth servers sign in again after a restore.');
  return 0;
}

export interface RestoreOptions {
  replace?: string[];
  keepBoth?: string[];
  skip?: string[];
  /** What to do with every server already here that no other option names. */
  onConflict?: string;
  overwriteSecret?: string[];
  overwriteSecrets?: boolean;
  replaceSkill?: string[];
  settings?: boolean;
  dryRun?: boolean;
  yes?: boolean;
  json?: boolean;
}

const CONFLICT_CHOICES: Record<string, RestoreServerChoice> = {
  skip: 'skip',
  replace: 'replace',
  'keep-both': 'rename',
};

/** The choice for each server: named options first, then --on-conflict, then add or skip. */
export function restoreChoices(
  preview: BackupPreview,
  options: RestoreOptions,
): {
  servers: Record<string, RestoreServerChoice>;
  secrets: Record<string, RestoreSecretChoice>;
  skills: Record<string, RestoreSkillChoice>;
} {
  const conflict = options.onConflict ?? 'skip';
  if (!(conflict in CONFLICT_CHOICES)) {
    throw new CliError(`--on-conflict must be skip, replace or keep-both (got "${conflict}").`);
  }
  const names = new Set(preview.servers.map((server) => server.name));
  const named = new Map<string, RestoreServerChoice>();
  for (const [list, choice] of [
    [options.replace, 'replace'],
    [options.keepBoth, 'rename'],
    [options.skip, 'skip'],
  ] as const) {
    for (const name of list ?? []) {
      if (!names.has(name)) throw new CliError(`The backup has no server named "${name}".`);
      named.set(name, choice);
    }
  }
  const servers: Record<string, RestoreServerChoice> = {};
  for (const server of preview.servers) {
    servers[server.name] =
      named.get(server.name) ??
      (server.problem ? 'skip' : server.exists ? CONFLICT_CHOICES[conflict]! : 'add');
  }
  const overwrite = new Set(options.overwriteSecret ?? []);
  const secrets: Record<string, RestoreSecretChoice> = {};
  for (const secret of preview.secrets) {
    if (secret.exists) {
      secrets[secret.name] = options.overwriteSecrets || overwrite.has(secret.name) ? 'overwrite' : 'keep';
    }
  }
  const skills: Record<string, RestoreSkillChoice> = {};
  for (const name of options.replaceSkill ?? []) {
    if (!preview.skills?.some((skill) => skill.name === name))
      throw new CliError(`The backup has no skill named "${name}".`);
    skills[name] = 'replace';
  }
  return { servers, secrets, skills };
}

const CHOICE_LABELS: Record<RestoreServerChoice, string> = {
  add: 'restore',
  skip: 'skip',
  replace: 'replace',
  rename: 'keep both',
};

function printPreview(
  preview: BackupPreview,
  choices: ReturnType<typeof restoreChoices>,
  settings: boolean,
): void {
  console.log(
    `Backup made ${new Date(preview.createdAt).toLocaleString()} by MCPier ${preview.mcpierVersion}.`,
  );
  if (preview.home) console.log(`Paths under ${preview.home.from} move to ${preview.home.to}.`);
  console.log(
    table(
      ['SERVER', 'HERE', 'DO', 'NOTES'],
      preview.servers.map((server) => {
        const choice = choices.servers[server.name]!;
        const notes = [
          server.problem ? `cannot be restored: ${server.problem}` : '',
          choice === 'rename' ? `as ${server.renameTo}` : '',
          server.commandMissing ? `${server.commandMissing} not found here` : '',
          server.paths.length > 0 ? `${server.paths.length} paths moved` : '',
          ...(server.foreignPaths ?? []).map(({ value }) => `Still a Windows path: ${value}`),
          server.oauth ? 'signs in again' : '',
        ].filter(Boolean);
        return [server.name, server.exists ? 'yes' : 'no', CHOICE_LABELS[choice], notes.join('; ') || '-'];
      }),
    ),
  );
  for (const { value } of preview.foreignSettingsPaths ?? []) {
    console.log(`Extra PATH folder: Still a Windows path: ${value}`);
  }
  const existing = preview.secrets.filter((secret) => secret.exists && secret.included);
  if (existing.length > 0) {
    console.log(
      `Secrets already here: ${existing
        .map(
          (secret) =>
            `${secret.name} (${choices.secrets[secret.name] === 'overwrite' ? 'overwrite' : 'keep'})`,
        )
        .join(', ')}`,
    );
  }
  const missing = preview.secrets.filter((secret) => !secret.included && !secret.exists);
  if (missing.length > 0) {
    console.log(`Not in the backup and not here: ${missing.map((secret) => secret.name).join(', ')}`);
  }
  if (preview.profiles.length > 0) {
    console.log(
      `Profiles: ${preview.profiles.map((profile) => `${profile.name}${profile.exists ? ' (merged)' : ''}`).join(', ')}`,
    );
  }
  for (const { name, exists, same, finding, problem } of preview.skills ?? []) {
    const doing = problem
      ? `cannot be restored: ${problem}`
      : !exists
        ? 'restore'
        : same
          ? 'here already, the same'
          : choices.skills[name] === 'replace'
            ? 'replace'
            : `keep the one here (--replace-skill ${name} to replace it)`;
    console.log(
      `Your skill ${name}: ${doing}${finding ? '; off until you switch it on: the firewall finds something in it' : ''}`,
    );
  }
  if (preview.settings) {
    console.log(
      settings
        ? 'Settings: restored (all but the port).'
        : 'Settings: in the backup; add --settings to restore them.',
    );
  }
  if (preview.metaTexts?.length) {
    console.log(settings ? 'Texts for the model:' : 'Texts for the model that --settings would change:');
    // Every line indented, so that no text can look like a line of this preview.
    for (const { name, text } of preview.metaTexts) {
      console.log(`  ${name}${text === undefined ? ": back to MCPier's own" : ''}`);
      if (text !== undefined) for (const line of revealHidden(text).split('\n')) console.log(`    ${line}`);
    }
  }
}

export async function restoreCommand(
  file: string,
  options: RestoreOptions,
  reader: PassphraseReader = defaultReader(),
  prompter?: Prompter,
): Promise<number> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(resolve(file), 'utf8'));
  } catch (error) {
    throw new CliError(
      (error as NodeJS.ErrnoException).code === 'ENOENT'
        ? `No file at ${resolve(file)}.`
        : `${resolve(file)} is not an MCPier backup (it is not JSON).`,
    );
  }
  const problem = backupFileProblem(parsed);
  if (problem) throw new CliError(problem);
  const backup = parsed as BackupFile;
  let passphrase: string | undefined;
  if (backup.secrets) passphrase = await reader.read('Passphrase of the backup (input hidden): ');
  const api = await connectApi();
  const preview = await api.request<BackupPreview>('POST', BACKUP_API_PATHS.preview, {
    backup,
    ...(passphrase ? { passphrase } : {}),
  });
  const choices = restoreChoices(preview, options);
  if (options.json && options.dryRun) {
    printJsonSafe({ preview, choices });
    return 0;
  }
  if (!options.json) printPreview(preview, choices, options.settings === true);
  if (options.dryRun) {
    console.log('Dry run: nothing was changed.');
    return 0;
  }
  const count = Object.values(choices.servers).filter((choice) => choice !== 'skip').length;
  const skillCount = (preview.skills ?? []).filter(
    ({ name, exists, problem }) => !problem && (!exists || choices.skills[name] === 'replace'),
  ).length;
  if (count === 0 && skillCount === 0 && !options.settings) {
    console.log('Nothing to restore: every server is skipped.');
    return 0;
  }
  if (!options.yes) {
    if (!prompter && !isInteractive()) {
      throw new CliError('Nothing was changed: confirming needs a terminal.', {
        hint: 'Run it in a terminal, or add --yes to confirm without a question.',
      });
    }
    const go = await (prompter ?? terminalPrompter()).confirm(
      `Restore ${count} ${count === 1 ? 'server' : 'servers'}${skillCount > 0 ? ` and ${skillCount} ${skillCount === 1 ? 'skill' : 'skills'}` : ''}?`,
      false,
    );
    if (!go) {
      console.log('Nothing was changed.');
      return 1;
    }
  }
  const result = await api.request<BackupRestoreResponse>('POST', BACKUP_API_PATHS.restore, {
    backup,
    ...(passphrase ? { passphrase } : {}),
    servers: choices.servers,
    secrets: choices.secrets,
    ...(Object.keys(choices.skills).length > 0 ? { skills: choices.skills } : {}),
    settings: options.settings === true,
  });
  if (options.json) {
    printJsonSafe(result);
    return 0;
  }
  const lines = [
    result.added.length ? `Added: ${result.added.join(', ')}` : '',
    result.replaced.length ? `Replaced: ${result.replaced.join(', ')}` : '',
    result.renamed.length
      ? `Kept both: ${result.renamed.map((entry) => `${entry.from} as ${entry.to}`).join(', ')}`
      : '',
    result.skipped.length ? `Skipped: ${result.skipped.join(', ')}` : '',
    result.secretsStored.length ? `Secrets stored: ${result.secretsStored.join(', ')}` : '',
    result.secretsKept.length ? `Secrets kept as they were: ${result.secretsKept.join(', ')}` : '',
    result.secretsMissing.length
      ? `Still missing (set them with mcpier secret set <name>): ${result.secretsMissing.join(', ')}`
      : '',
    result.profilesCreated.length ? `Profiles added: ${result.profilesCreated.join(', ')}` : '',
    result.profilesUpdated.length ? `Profiles updated: ${result.profilesUpdated.join(', ')}` : '',
    result.skillsRestored?.length ? `Your skills: ${result.skillsRestored.join(', ')}` : '',
    result.skillsKept?.length ? `Your skills kept as they were: ${result.skillsKept.join(', ')}` : '',
    result.settings ? 'Settings restored (the port stays as it is).' : '',
    result.signIn.length
      ? `Sign in again: ${result.signIn.map((name) => `mcpier auth login ${name}`).join(', ')}`
      : '',
    result.restarted.length ? `Restarted: ${result.restarted.join(', ')}` : '',
  ].filter(Boolean);
  for (const line of lines) console.log(line);
  return 0;
}

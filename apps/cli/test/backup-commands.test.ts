// `mcpier backup` and `mcpier restore`: the built CLI against two in-process gateways (two
// computers). The passphrase comes from standard input (piped); it and the secret values never
// appear in the output. Restore previews, needs --yes without a terminal, and applies the choices.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BackupFile } from '@mcpier/shared';
import { runCli } from '../../../test/helpers/cli.js';
import { startTestGateway, type TestGateway } from '../../../test/helpers/gateway.js';

const VALUE = 'gh-CliBackupValueNeverEchoed';
const PASSPHRASE = 'a long passphrase';
let old: TestGateway;
let next: TestGateway;
let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'mcpier-cli-backup-'));
  old = await startTestGateway({
    config: {
      servers: [
        {
          name: 'github',
          transport: 'http',
          url: 'https://api.github.example/mcp',
          headers: { Authorization: 'Bearer secret:gh-token' },
          enabled: false,
        },
        { name: 'plain', transport: 'http', url: 'https://plain.example/mcp', enabled: false },
      ],
      profiles: [{ name: 'work', servers: ['github'] }],
    },
  });
  await old.secrets.set('gh-token', VALUE);
  next = await startTestGateway({
    config: {
      servers: [{ name: 'github', transport: 'http', url: 'https://mine.example/mcp', enabled: false }],
    },
  });
  await next.secrets.set('gh-token', 'the-value-here');
});
afterAll(async () => {
  await old.cleanup();
  await next.cleanup();
  rmSync(dir, { recursive: true, force: true });
});

describe('mcpier backup and restore', () => {
  it('backup writes the file with the secret encrypted; it never overwrites without --force', async () => {
    const file = join(dir, 'backup.json');
    const result = await runCli(['backup', file], old.home.env(old.port), { input: PASSPHRASE });
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toContain('2 servers, 1 profile, 1 encrypted secret.');
    expect(result.stdout + result.stderr).not.toContain(PASSPHRASE);
    const backup = JSON.parse(readFileSync(file, 'utf8')) as BackupFile;
    expect(backup.secrets?.names).toEqual(['gh-token']);
    expect(readFileSync(file, 'utf8')).not.toContain(VALUE);
    const again = await runCli(['backup', file], old.home.env(old.port), { input: PASSPHRASE });
    expect(again.code).toBe(1);
    expect(again.stderr).toContain('already exists');
    const short = await runCli(['backup', join(dir, 'short.json')], old.home.env(old.port), {
      input: 'short',
    });
    expect(short.stderr).toContain('at least 8');
    expect(existsSync(join(dir, 'short.json'))).toBe(false);
    const one = await runCli(
      ['backup', join(dir, 'plain.json'), '--server', 'plain'],
      old.home.env(old.port),
    );
    expect(one.code, one.stderr).toBe(0);
    expect((JSON.parse(readFileSync(join(dir, 'plain.json'), 'utf8')) as BackupFile).secrets).toBeUndefined();
  });

  it('--no-secrets: asks for no passphrase, names the secrets and what is typed into an entry (TR-095)', async () => {
    const file = join(dir, 'shared.json');
    await old.gateway.config.update((draft) => {
      draft.servers.find((server) => server.name === 'plain')!.headers = { 'X-Api-Key': 'typed-in-value' };
    });
    // Nothing is piped in: a question would fail.
    const result = await runCli(['backup', file, '--no-secrets'], old.home.env(old.port));
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toContain('Secrets are named without their values: gh-token.');
    expect(result.stdout).toContain('plain: header X-Api-Key');
    expect(result.stdout + result.stderr).not.toContain('typed-in-value');
    expect(readFileSync(file, 'utf8')).not.toContain(VALUE);
    expect((JSON.parse(readFileSync(file, 'utf8')) as BackupFile).secrets).toBeUndefined();
    const json = await runCli(['backup', file, '--no-secrets', '--force', '--json'], old.home.env(old.port));
    expect(JSON.parse(json.stdout)).toMatchObject({ secrets: [], typedIn: ['plain: header X-Api-Key'] });
    await old.gateway.config.update((draft) => {
      delete draft.servers.find((server) => server.name === 'plain')!.headers;
    });
  });

  it('restore previews (--dry-run), needs --yes without a terminal, then applies the choices', async () => {
    const file = join(dir, 'backup.json');
    const env = next.home.env(next.port);
    const wrong = await runCli(['restore', file, '--dry-run'], env, { input: 'not the passphrase' });
    expect(wrong.code).toBe(1);
    expect(wrong.stderr).toContain('passphrase is not right');
    const dry = await runCli(['restore', file, '--dry-run', '--keep-both', 'github'], env, {
      input: PASSPHRASE,
    });
    expect(dry.code, dry.stderr).toBe(0);
    expect(dry.stdout).toMatch(/github\s+yes\s+keep both\s+as github-2/);
    expect(dry.stdout).toMatch(/plain\s+no\s+restore/);
    expect(dry.stdout).toContain('Secrets already here: gh-token (keep)');
    expect(dry.stdout).toContain('Dry run: nothing was changed.');
    const unconfirmed = await runCli(['restore', file, '--keep-both', 'github'], env, { input: PASSPHRASE });
    expect(unconfirmed.code).toBe(1);
    expect(unconfirmed.stderr).toContain('--yes');
    expect(next.gateway.config.config.servers.map((server) => server.name)).toEqual(['github']);

    const done = await runCli(
      ['restore', file, '--keep-both', 'github', '--overwrite-secret', 'gh-token', '--yes'],
      env,
      { input: PASSPHRASE },
    );
    expect(done.code, done.stderr).toBe(0);
    expect(done.stdout).toContain('Added: plain');
    expect(done.stdout).toContain('Kept both: github as github-2');
    expect(done.stdout).toContain('Secrets stored: gh-token');
    expect(done.stdout).toContain('Profiles added: work');
    expect(done.stdout + done.stderr).not.toContain(VALUE);
    expect(next.gateway.config.config.servers.map((server) => server.name)).toEqual([
      'github',
      'github-2',
      'plain',
    ]);
    expect(next.gateway.config.profiles).toEqual([{ name: 'work', servers: ['github-2'] }]);
    expect(await next.secrets.get('gh-token')).toBe(VALUE);
  });

  it('restore names each text for the model that would change (AC-8 of change 033)', async () => {
    const file = join(dir, 'texts.json');
    const here = next.home.env(next.port);
    const there = old.home.env(old.port);
    const set = (env: NodeJS.ProcessEnv, name: string, text: string) =>
      runCli(['settings', 'set', `metaDescriptions.${name}`, text], env);
    await set(there, 'execute', 'One.\nSettings: \u202Efake');
    await set(here, 'call_tool', 'Only here.');
    expect((await runCli(['backup', file, '--server', 'plain', '--settings'], there)).code).toBe(0);

    const plain = await runCli(['restore', file, '--dry-run'], here);
    expect(plain.stdout.replace(/\r/g, '')).toContain(
      'Texts for the model that --settings would change:\n' +
        "  call_tool: back to MCPier's own\n" +
        '  execute\n    One.\n    Settings: [U+202E]fake\n',
    );
    const json = await runCli(['restore', file, '--dry-run', '--json'], here);
    expect(json.stdout).toContain('\\u202efake');
    const withSettings = await runCli(['restore', file, '--settings', '--yes'], here);
    expect(withSettings.code, withSettings.stderr).toBe(0);
    expect(withSettings.stdout).toContain('Texts for the model:\n');
    expect(next.gateway.config.config.settings.metaDescriptions).toEqual({
      execute: 'One.\nSettings: \u202Efake',
    });
    // Nothing differs any more, so nothing is named.
    expect((await runCli(['restore', file, '--dry-run'], here)).stdout).not.toContain('Texts for the model');
  });

  it('a file that is not a backup is refused before anything is asked', async () => {
    const result = await runCli(['restore', join(dir, 'missing.json')], next.home.env(next.port));
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('No file at');
  });
});

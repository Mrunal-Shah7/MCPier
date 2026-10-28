// Sprint 10, Phase 5: the leak test, extended. After Imports from client files holding plain
// tokens, bearer headers and OAuth client secrets, a registry add with a secret variable, Applies,
// Undos and Restores, no such value appears in mcpier.db (the raw file), config.json,
// client-changes.json, the backups folder's file names, any log, any response or event (previews
// included), or CLI output. The backups themselves are copies of the client's files, so they hold
// what the client held.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLIENT_API_PATHS, REGISTRY_API_PATHS, type ClientPlanPreview } from '@mcpier/shared';
import { fixtureScripts, startRegistryHost, type RegistryHost } from '@mcpier/test-fixtures';
import { runCli } from '../../../test/helpers/cli.js';
import { createClientRoot, type ClientRoot } from '../../../test/helpers/clients.js';
import { FAST_TIMING, startTestGateway, type TestGateway } from '../../../test/helpers/gateway.js';
import { openSse, type SseReader } from '../../../test/helpers/sse.js';

const TOKEN = 'ghp_LeakTestPlainToken0001';
const BEARER = 'sk_live_LeakTestBearer0002';
const CLIENT_SECRET = 'oauth-LeakTestClientSecret-0003';
const REGISTRY_SECRET = 'reg-LeakTestRegistrySecret-0004';
const VALUES = [TOKEN, BEARER, CLIENT_SECRET, REGISTRY_SECRET];
const CLI = 'C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\mcpier-gateway\\lib\\mcpier.js';

let t: TestGateway;
let root: ClientRoot;
let host: RegistryHost;
let events: SseReader;
const answers: string[] = [];
const outputs: string[] = [];

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`http://127.0.0.1:${t.port}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${t.token}`,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  answers.push(text);
  return (text ? JSON.parse(text) : {}) as T;
}

const confirm = (preview: ClientPlanPreview, acknowledge = false) =>
  call('POST', CLIENT_API_PATHS.confirm(preview.planId), { acknowledge });

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

beforeAll(async () => {
  root = createClientRoot();
  host = await startRegistryHost();
  t = await startTestGateway({
    timing: FAST_TIMING,
    extra: {
      cliEntry: CLI,
      clients: { env: root.env },
      registry: {
        url: host.base,
        commandFor: (_kind, _identifier, version) => ({
          command: process.execPath,
          spec: fixtureScripts.stdio,
          after: [`--fixture-version=${version}`],
        }),
      },
    },
  });
  events = await openSse(`http://127.0.0.1:${t.port}/api/events`, { authorization: `Bearer ${t.token}` });
});
afterAll(async () => {
  events?.close();
  await t?.cleanup();
  await host?.close();
  root?.cleanup();
});

describe('leak test: clients and the registry', () => {
  it('no value from a client file or a secret variable lands anywhere but the secret store', async () => {
    root.write(
      'claude-desktop',
      JSON.stringify({
        mcpServers: {
          github: { command: 'npx', args: ['-y', 'gh'], env: { GITHUB_TOKEN: TOKEN } },
          linear: { url: 'https://mcp.linear.app/mcp', headers: { Authorization: `Bearer ${BEARER}` } },
          notion: {
            url: 'https://mcp.notion.com/mcp',
            oauth: { clientId: 'abc', clientSecret: CLIENT_SECRET },
          },
        },
      }),
    );
    root.write(
      'codex',
      `[mcp_servers.other]\ncommand = "npx"\n\n[mcp_servers.other.env]\nAPI_KEY = "${TOKEN}"\n`,
    );

    // Import (keep one, remove two), Apply, Undo, Restore.
    const imported = await call<ClientPlanPreview>('POST', CLIENT_API_PATHS.importPlan('claude-desktop'), {
      remove: ['linear', 'notion'],
    });
    await confirm(imported);
    const codex = await call<ClientPlanPreview>('POST', CLIENT_API_PATHS.importPlan('codex'), {});
    await confirm(codex);
    const applied = await call<ClientPlanPreview>('POST', CLIENT_API_PATHS.applyPlan('codex'), {
      profiles: ['default'],
    });
    if (!applied.nothingToDo) await confirm(applied);
    const history = await call<{ changes: { id: string }[] }>('GET', CLIENT_API_PATHS.history);
    await confirm(
      await call<ClientPlanPreview>('POST', CLIENT_API_PATHS.undoPlan(history.changes[0]!.id)),
      true,
    );
    const backups = await call<{ backups: { name: string }[] }>(
      'GET',
      CLIENT_API_PATHS.backups('claude-desktop'),
    );
    await confirm(
      await call<ClientPlanPreview>(
        'POST',
        CLIENT_API_PATHS.restorePlan('claude-desktop', backups.backups[0]!.name),
      ),
      true,
    );
    await call('GET', CLIENT_API_PATHS.list);

    // A registry add with a secret variable: stored first, the entry gets the reference.
    await call('PUT', '/api/secrets/echo-token', { value: REGISTRY_SECRET });
    const prefill = await call<{ entry: Record<string, unknown> }>('POST', REGISTRY_API_PATHS.prefill, {
      name: 'io.github.mcpier-fixture/echo',
      values: { ECHO_TOKEN: 'secret:echo-token' },
    });
    await call('POST', '/api/servers', prefill.entry);
    await call('GET', '/api/servers/echo');

    // CLI output.
    const env = { ...t.home.env(t.port), ...root.env };
    for (const args of [
      ['clients'],
      ['clients', '--json'],
      ['clients', 'history', '--json'],
      ['server', 'show', 'github', '--json'],
    ]) {
      const result = await runCli(args, env);
      outputs.push(result.stdout + result.stderr);
    }
    // The secrets are where they belong.
    expect(await t.secrets.get('github-github-token')).toBe(TOKEN);
    expect(await t.secrets.get('linear-authorization')).toBe(BEARER);
    expect(await t.secrets.get('notion-client-secret')).toBe(CLIENT_SECRET);

    // Flush the database and the logs.
    await t.gateway.stop('leak test');
    const places: [string, string][] = [
      ['responses and previews', answers.join('\n')],
      ['events', events.raw()],
      ['CLI output', outputs.join('\n')],
      ['config.json', readFileSync(t.home.paths.config, 'utf8')],
      ['client-changes.json', readFileSync(join(t.home.dir, 'client-changes.json'), 'utf8')],
      ['backup file names', walk(join(t.home.dir, 'backups')).join('\n')],
      ['mcpier.db (raw)', readFileSync(t.home.paths.db).toString('latin1')],
      ...walk(t.home.paths.logsDir).map((file): [string, string] => [file, readFileSync(file, 'utf8')]),
    ];
    for (const [where, text] of places) {
      for (const value of VALUES) expect(text.includes(value), `${value} in ${where}`).toBe(false);
    }
  });
});

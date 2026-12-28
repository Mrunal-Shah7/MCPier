// Sprint 10, Phase 3: `mcpier clients`, `apply`, `import-client` and `clients history / undo /
// restore` (decision 18). The built CLI against an in-process gateway with temporary client
// folders: --json and --dry-run, refusal without --yes when standard input is not a terminal,
// import-client with --remove and --remove-all, history, undo and restore. The confirmation prompt
// itself is exercised in this process with a scripted prompter.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CLIENT_IDS } from '@mcpier/shared';
import { runCli, type CliResult } from '../../../test/helpers/cli.js';
import { systemWords } from '../src/context.js';
import { JSON_CLIENT, createClientRoot, type ClientRoot } from '../../../test/helpers/clients.js';
import { startTestGateway, type TestGateway } from '../../../test/helpers/gateway.js';
import { applyCommand } from '../src/commands/clients.js';
import type { Prompter } from '../src/prompt.js';

const TOKEN = 'ghp_CliImportToken24680';
const CLI = 'C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\mcpier-gateway\\lib\\mcpier.js';
let t: TestGateway;
let root: ClientRoot;
const outputs: string[] = [];

beforeAll(async () => {
  root = createClientRoot();
  t = await startTestGateway({ extra: { cliEntry: CLI, clients: { env: root.env } } });
});
afterAll(async () => {
  await t.cleanup();
  root.cleanup();
});

async function cli(args: string[]): Promise<CliResult> {
  const result = await runCli(args, {
    ...t.home.env(t.port),
    ...root.env,
    MCPIER_HOME: t.home.dir,
    MCPIER_PORT: String(t.port),
  });
  outputs.push(result.stdout + result.stderr);
  return result;
}

describe('mcpier clients and apply', () => {
  it('clients lists every client, also as JSON', async () => {
    root.write(
      'cursor',
      JSON.stringify({ mcpServers: { github: { command: 'npx', env: { GITHUB_TOKEN: TOKEN } } } }),
    );
    const text = await cli(['clients']);
    expect(text.code).toBe(0);
    expect(text.stdout).toMatch(/^CLIENT\s+MCPIER ENTRIES\s+FILE/);
    expect(text.stdout).toMatch(/cursor\s+mcpier: missing/);
    expect(text.stdout).toMatch(/vscode\s+not found/);
    if (process.platform === 'linux') expect(text.stdout).toMatch(/claude-desktop\s+not available on Linux/);
    const json = JSON.parse((await cli(['clients', '--json'])).stdout) as { clients: { client: string }[] };
    expect(json.clients.map((client) => client.client)).toEqual([...CLIENT_IDS]);
    expect(json.clients).toHaveLength(9);
  });

  it('apply --dry-run prints the preview and writes nothing; --json too', async () => {
    const before = root.read('cursor');
    const dry = await cli(['apply', 'cursor', '--dry-run']);
    expect(dry.code).toBe(0);
    expect(dry.stdout).toContain('Apply to Grok Build (formerly Cursor)');
    expect(dry.stdout).toContain('Added: mcpier');
    expect(dry.stdout).toContain(`"mcpier": {"url":"http://127.0.0.1:${t.port}/mcp"}`);
    const json = JSON.parse((await cli(['apply', 'cursor', '--dry-run', '--json'])).stdout) as {
      written: boolean;
      preview: { added: string[] };
    };
    expect(json).toMatchObject({ written: false, preview: { added: ['mcpier'] } });
    expect(root.read('cursor')).toBe(before);
  });

  it('without a terminal and without --yes, nothing is written', async () => {
    const before = root.read('cursor');
    const refused = await cli(['apply', 'cursor']);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('confirming needs a terminal');
    expect(refused.stderr).toContain('--yes');
    expect(root.read('cursor')).toBe(before);
  });

  it('the confirmation prompt: no writes nothing, yes writes', async () => {
    const env = { MCPIER_HOME: process.env.MCPIER_HOME, MCPIER_PORT: process.env.MCPIER_PORT };
    process.env.MCPIER_HOME = t.home.dir;
    process.env.MCPIER_PORT = String(t.port);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const questions: string[] = [];
      const answer = (yes: boolean): Prompter => ({
        confirm: async (question) => {
          questions.push(question);
          return yes;
        },
        ask: async (_question, fallback) => fallback,
      });
      const before = root.read('cursor');
      expect(await applyCommand('cursor', {}, answer(false))).toBe(1);
      expect(root.read('cursor')).toBe(before);
      expect(questions[0]).toContain('Write this change to');
      expect(await applyCommand('cursor', {}, answer(true))).toBe(0);
      expect(JSON.parse(root.read('cursor')).mcpServers.mcpier).toEqual({
        url: `http://127.0.0.1:${t.port}/mcp`,
      });
    } finally {
      log.mockRestore();
      for (const [key, value] of Object.entries(env)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('apply --yes writes, and history, undo and restore work', async () => {
    root.install('vscode');
    const done = await cli(['apply', 'vscode', '--yes']);
    expect(done.code).toBe(0);
    expect(done.stdout).toContain('VS Code picks this up by itself');
    const id = /To undo: mcpier clients undo (\S+)/.exec(done.stdout)![1]!;
    const history = await cli(['clients', 'history']);
    expect(history.stdout).toMatch(new RegExp(`${id}.*vscode\\s+apply\\s+\\+mcpier`));
    expect((await cli(['clients', 'history', 'vscode', '--json'])).stdout).toContain(id);
    const undone = await cli(['clients', 'undo', id, '--yes']);
    expect(undone.code).toBe(0);
    // Apply made the file, so undoing it takes the file away again (change 025, bug 52).
    expect(() => root.read('vscode')).toThrow();

    const historyJson = JSON.parse((await cli(['clients', 'history', 'vscode', '--json'])).stdout) as {
      backups: { name: string }[];
    };
    const backup = historyJson.backups[0]!.name;
    expect((await cli(['clients', 'restore', 'vscode', backup])).code).toBe(1);
    const restored = await cli(['clients', 'restore', 'vscode', backup, '--yes']);
    expect(restored.code).toBe(0);
    expect(JSON.parse(root.read('vscode')).servers.mcpier).toBeDefined();
  });
});

describe('mcpier import-client', () => {
  it('--dry-run lists the servers; --remove and --remove-all remove them from the client', async () => {
    root.write(
      JSON_CLIENT,
      JSON.stringify({
        mcpServers: {
          github: { command: 'npx', args: ['-y', 'gh'], env: { GITHUB_TOKEN: TOKEN } },
          linear: { url: 'https://mcp.linear.app/mcp' },
          notes: { command: 'notes-mcp' },
        },
      }),
    );
    const dry = await cli(['import-client', JSON_CLIENT, '--dry-run']);
    expect(dry.code, dry.stderr).toBe(0);
    expect(dry.stdout).toContain(
      `github: into MCPier as "github"; stdio; kept in the client; secrets will be stored in ${systemWords().secrets}`,
    );
    expect(dry.stdout).toContain('twice');
    const one = await cli([
      'import-client',
      JSON_CLIENT,
      '--server',
      'github',
      '--remove',
      'github',
      '--yes',
    ]);
    expect(one.code, one.stderr).toBe(0);
    expect(one.stdout).toContain('Added to MCPier: github.');
    // The import also added MCPier's own entry.
    expect(Object.keys(JSON.parse(root.read(JSON_CLIENT)).mcpServers).sort()).toEqual([
      'linear',
      'mcpier',
      'notes',
    ]);
    expect(await t.secrets.get('github-github-token')).toBe(TOKEN);
    const all = await cli(['import-client', JSON_CLIENT, '--remove-all', '--yes', '--json']);
    expect(all.code, all.stderr).toBe(0);
    expect(JSON.parse(all.stdout)).toMatchObject({ written: true, servers: ['linear', 'notes'] });
    expect(Object.keys(JSON.parse(root.read(JSON_CLIENT)).mcpServers)).toEqual(['mcpier']);
  });

  it('never printed a value from a client file', () => {
    expect(outputs.join('\n')).not.toContain(TOKEN);
  });
});

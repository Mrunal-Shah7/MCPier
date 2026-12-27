// Temporary client config locations for tests (Sprint 10): a folder standing in for the user's
// folders (MCPIER_TEST_CLIENT_ROOT, honoured only under the test guard), and the clients' files
// under it. No test ever reads or writes a real client file.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { CLIENT_ROOT_ENV, clientFolders, clientLocations } from '@mcpier/core';
import { CLIENT_IDS, clientUnavailable, type ClientId } from '@mcpier/shared';

const system = process.platform === 'win32' ? 'windows' : 'linux';
/** The clients that exist on this system. */
export const CLIENTS_HERE = CLIENT_IDS.filter((client) => !clientUnavailable(client, system));
/** The member of a JSON client's file that holds servers. */
export const containerOf = (client: ClientId) =>
  client === 'vscode' ? 'servers' : client === 'opencode' ? 'mcp' : 'mcpServers';
/** One whose file is plain JSON with `mcpServers`. */
export const JSON_CLIENT: ClientId = system === 'windows' ? 'claude-desktop' : 'claude-code';

export interface ClientRoot {
  root: string;
  /** Environment pointing every client lookup at the stand-in folders. */
  env: NodeJS.ProcessEnv;
  file(client: ClientId): string;
  folder(client: ClientId): string;
  /** Creates the client's folder (the client is then "found"). */
  install(client: ClientId): void;
  write(client: ClientId, text: string | Buffer): string;
  read(client: ClientId): string;
  cleanup(): void;
}

export function createClientRoot(): ClientRoot {
  const root = mkdtempSync(join(tmpdir(), 'mcpier-clients-'));
  const env: NodeJS.ProcessEnv = { ...process.env, [CLIENT_ROOT_ENV]: root };
  const locations = clientLocations(clientFolders(env)!).filter(
    (location) => !location.id.endsWith('-store') && !location.id.endsWith('-jsonc'),
  );
  const location = (client: ClientId) => locations.find((entry) => entry.client === client)!;
  return {
    root,
    env,
    file: (client) => location(client).file,
    folder: (client) => location(client).folder,
    install(client) {
      mkdirSync(location(client).folder, { recursive: true });
    },
    write(client, text) {
      const file = location(client).file;
      mkdirSync(dirname(file), { recursive: true });
      mkdirSync(location(client).folder, { recursive: true });
      writeFileSync(file, text);
      return file;
    },
    read: (client) => readFileSync(location(client).file, 'utf8'),
    cleanup() {
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

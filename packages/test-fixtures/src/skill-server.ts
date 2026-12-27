// Fake server that publishes skills (the MCP Skills extension) and usage instructions, for change 028. A
// test sets both, and can make it lie: entries no server should send, and files that are not what the
// list says. Answers both protocols.
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import {
  skillEntry,
  SKILLS_EXTENSION_ID,
  SKILLS_LIST_METHOD,
  type Skill,
} from '@modelcontextprotocol/server/ext/skills';
import { z } from 'zod';
import { listenFixture, notFound, type RunningFixture } from './http-common.js';

/** Files by path; the folder that holds a `SKILL.md` is a skill: `acme/triage/SKILL.md`. */
export type SkillFileMap = Record<string, string | Uint8Array>;

/** A `SKILL.md`. The last folder of its path has to be `name`. */
export const skillMd = (name: string, description: string, body = `# ${name}\n`, more = ''): string =>
  `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n${more}---\n${body}`;

export interface SkillServerOptions {
  name?: string;
  skills?: SkillFileMap;
  /** Sent when a client connects. */
  instructions?: string;
  /** How long a listing of skills stays fresh. */
  ttlMs?: number;
  /** Without the extension: a server that has only tools and instructions. */
  plain?: boolean;
  port?: number;
}

export interface SkillFixture extends RunningFixture {
  /** Replaces every skill. Nobody is told; `announce` does that. */
  setSkills(files: SkillFileMap): void;
  setInstructions(text: string | undefined): void;
  /** Entries sent as they are after the real ones, valid or not. */
  setRawEntries(entries: unknown[]): void;
  /** What a file answers in place of what is listed; undefined repairs it. */
  tamper(path: string, content: string | Uint8Array | undefined): void;
  /** What a file's read does instead of answering: nothing at all, or an error with this text. */
  spoil(path: string, how: 'hang' | { error: string } | undefined): void;
  /** Announces a change while it answers each `skills/list`, as a server that never settles does. */
  announceAlways(on: boolean): void;
  /** `skills/list` answers an error while true. */
  failListing(on: boolean): void;
  /** Tells subscribed clients that the resources changed. */
  announce(): void;
  listings(): number;
  /** Paths read so far, oldest first. */
  reads(): string[];
}

/** The path in an address, however the client or the SDK spelled it. */
const pathOf = (uri: string) => decodeURIComponent(new URL(uri).href.slice('skill://'.length));

async function entriesOf(files: SkillFileMap): Promise<Skill[]> {
  const folders = Object.keys(files)
    .filter((path) => path.endsWith('/SKILL.md'))
    .map((path) => path.slice(0, -'/SKILL.md'.length));
  return Promise.all(
    folders.map((folder) =>
      skillEntry(
        folder,
        Object.fromEntries(
          Object.entries(files)
            .filter(([path]) => path.startsWith(`${folder}/`))
            .map(([path, content]) => [path.slice(folder.length + 1), content]),
        ),
      ),
    ),
  );
}

export async function startSkillServer(options: SkillServerOptions = {}): Promise<SkillFixture> {
  let files = options.skills ?? {};
  let instructions = options.instructions;
  let raw: unknown[] = [];
  let failing = false;
  let listings = 0;
  const reads: string[] = [];
  const tampered = new Map<string, string | Uint8Array>();
  const spoiled = new Map<string, 'hang' | { error: string }>();
  let restless = false;

  const create = ({ era }: { era: 'legacy' | 'modern' }) => {
    const hint = era === 'modern' ? { ttlMs: options.ttlMs ?? 0, cacheScope: 'private' as const } : {};
    const server = new McpServer(
      { name: options.name ?? 'fake-skills', version: '1.0.0' },
      {
        ...(instructions !== undefined ? { instructions } : {}),
        capabilities: {
          tools: { listChanged: false },
          ...(options.plain
            ? {}
            : { resources: { listChanged: true }, extensions: { [SKILLS_EXTENSION_ID]: {} } }),
        },
      },
    );
    server.registerTool(
      'create_issue',
      { description: 'Creates an issue.', inputSchema: z.object({ title: z.string() }) },
      async ({ title }) => ({ content: [{ type: 'text', text: `Created "${title}"` }] }),
    );
    if (options.plain) return server;
    server.server.setRequestHandler(SKILLS_LIST_METHOD, { params: z.looseObject({}) }, async () => {
      listings++;
      if (restless) handler.notify.resourcesChanged();
      if (failing) throw new Error('The skills cannot be listed now');
      return { skills: [...(await entriesOf(files)), ...raw], ...hint } as never;
    });
    server.server.setRequestHandler('resources/list', () => ({ resources: [] }));
    server.server.setRequestHandler('resources/read', (request) => {
      const { uri } = request.params;
      const path = pathOf(uri);
      if (files[path] === undefined) throw new Error(`No such file: ${uri}`);
      reads.push(path);
      const how = spoiled.get(path);
      if (how === 'hang') return new Promise<never>(() => {});
      if (how) throw new Error(how.error);
      const content = tampered.get(path) ?? files[path];
      return {
        contents: [
          typeof content === 'string'
            ? { uri, mimeType: 'text/markdown', text: content }
            : { uri, mimeType: 'image/png', blob: Buffer.from(content).toString('base64') },
        ],
      };
    });
    return server;
  };
  const handler = createMcpHandler(create, { legacy: 'stateless' });
  const fixture = await listenFixture(
    (request) => (new URL(request.url).pathname === '/mcp' ? handler.fetch(request) : notFound()),
    options.port,
  );
  return {
    ...fixture,
    setSkills: (next) => {
      files = next;
    },
    setInstructions: (text) => {
      instructions = text;
    },
    setRawEntries: (entries) => {
      raw = entries;
    },
    tamper: (path, content) => {
      if (content === undefined) tampered.delete(path);
      else tampered.set(path, content);
    },
    spoil: (path, how) => {
      if (how === undefined) spoiled.delete(path);
      else spoiled.set(path, how);
    },
    announceAlways: (on) => {
      restless = on;
    },
    failListing: (on) => {
      failing = on;
    },
    announce: () => handler.notify.resourcesChanged(),
    listings: () => listings,
    reads: () => [...reads],
    close: async () => {
      await handler.close();
      await fixture.close();
    },
  };
}

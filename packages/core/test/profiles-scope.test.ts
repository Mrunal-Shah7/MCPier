// Sprint 8: what a client on a profile sees, over a stub manager. A named profile sees only its
// servers; a tool outside it is answered exactly as a tool that does not exist; filtering
// happens before ranking and `limit`; requestState is bound to the profile it was issued on.
import { randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { defaultConfig, type ServerStatusInfo, type ServerSummary, type ToolInfo } from '@mcpier/shared';
import {
  ArgumentValidator,
  callTool,
  listServers,
  MemoryRecorder,
  NotFoundError,
  profileScope,
  profileView,
  RequestStateSigner,
  SearchIndex,
  searchCandidates,
  searchTools,
  type Caller,
  type CallEvent,
  type CallOutcome,
  type CallToolResult,
  type ManagerCallOptions,
  type MetaToolContext,
  type ServerManager,
} from '@mcpier/core';

interface StubServer {
  name: string;
  enabled?: boolean;
  description?: string;
  status?: Omit<ServerStatusInfo, 'since'>;
  tools: (Partial<ToolInfo> & { name: string })[];
}

/** Just enough of ServerManager for the meta-tools. */
class StubManager {
  constructor(public servers: StubServer[]) {}
  handler: (
    tool: string,
    args: Record<string, unknown>,
    options: ManagerCallOptions,
  ) => Promise<CallOutcome> = async () => ({
    kind: 'result',
    result: { content: [{ type: 'text', text: 'ok' }] },
    durationMs: 1,
  });

  private find(name: string): StubServer {
    const server = this.servers.find((entry) => entry.name === name);
    if (!server) throw new NotFoundError(`No server named "${name}".`);
    return server;
  }
  has(name: string) {
    return this.servers.some((entry) => entry.name === name);
  }
  status(name: string): ServerStatusInfo {
    return { since: '2026-01-01T00:00:00.000Z', ...(this.find(name).status ?? { state: 'ready' }) };
  }
  summary(name: string): ServerSummary {
    const server = this.find(name);
    const tools = this.tools(name);
    return {
      name,
      transport: 'stdio',
      enabled: server.enabled ?? true,
      status: this.status(name),
      tools: { total: tools.length, enabled: tools.filter((tool) => tool.enabled).length },
      ...(server.description ? { description: server.description } : {}),
    };
  }
  summaries() {
    return this.servers.map((server) => this.summary(server.name));
  }
  tools(server?: string): ToolInfo[] {
    return this.servers
      .filter((entry) => !server || entry.name === server)
      .flatMap((entry) =>
        entry.tools.map((tool) => ({
          fullName: `${entry.name}__${tool.name}`,
          server: entry.name,
          inputSchema: { type: 'object' },
          ...tool,
          enabled: (entry.enabled ?? true) && (tool.enabled ?? true),
          available: (entry.status?.state ?? 'ready') === 'ready',
        })),
      );
  }
  tool(fullName: string): ToolInfo {
    const found = this.tools().find((tool) => tool.fullName === fullName);
    if (!found) throw new NotFoundError(`No tool named "${fullName}".`);
    return found;
  }
  async callTool(tool: string, args: Record<string, unknown>, options: ManagerCallOptions = {}) {
    return this.handler(tool, args, options);
  }
  redactFor(_server: string, text: string) {
    return text;
  }
}

// Seven "file" tools on alpha make a profile-free search for "file" fill its limit with alpha.
const fileTools = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index) => ({
    name: `${prefix}_file_${index}`,
    description: 'A file tool',
  }));

function servers(): StubServer[] {
  return [
    { name: 'alpha', description: 'Alpha files', tools: [...fileTools('read', 7), { name: 'echo' }] },
    { name: 'beta', description: 'Beta notes', tools: [...fileTools('note', 3), { name: 'confirm' }] },
    { name: 'gamma', description: 'Gamma tasks', tools: [{ name: 'list_tasks' }, { name: 'echo' }] },
    { name: 'delta', enabled: false, tools: [{ name: 'echo' }] },
  ];
}

const PROFILES: Record<string, string[]> = {
  work: ['beta', 'gamma', 'delta'],
  solo: ['gamma'],
  empty: [],
};

function context(manager: StubManager, profiles = PROFILES) {
  const asManager = manager as unknown as ServerManager;
  const recorder = new MemoryRecorder();
  const search = new SearchIndex({
    candidates: () => searchCandidates(asManager),
    weights: () => defaultConfig().settings.searchWeights,
  });
  const ctx: MetaToolContext = {
    manager: asManager,
    search,
    validator: new ArgumentValidator(),
    signer: new RequestStateSigner(KEY, () => 1_800_000_000_000),
    recorder,
    settings: () => defaultConfig().settings,
    profiles: (name) => (profiles[name] ? { servers: profiles[name]! } : undefined),
  };
  return { ctx, recorder };
}

const KEY = randomBytes(32);
const on = (profile?: string): Caller => ({
  era: 'modern',
  client: { name: 'profile-client', version: '1' },
  elicitation: { form: {} },
  ...(profile ? { profile } : {}),
});
const textOf = (result: unknown) =>
  ((result as CallToolResult).content ?? [])
    .map((block) => (block.type === 'text' ? block.text : ''))
    .join('\n');
const names = (result: CallToolResult) =>
  ((result.structuredContent as { results: { name: string }[] }).results ?? []).map((match) => match.name);
const serverNames = (result: CallToolResult) =>
  (result.structuredContent as { servers: { name: string }[] }).servers.map((server) => server.name);

let manager: StubManager;
let ctx: MetaToolContext;
let recorder: MemoryRecorder;
beforeEach(() => {
  manager = new StubManager(servers());
  ({ ctx, recorder } = context(manager));
});

describe('profileScope and profileView', () => {
  it('the default profile sees every enabled server; a named one only its own', () => {
    expect(profileScope(ctx.profiles).servers).toBeUndefined();
    expect(profileScope(ctx.profiles, 'default').includes('alpha')).toBe(true);
    expect([...profileScope(ctx.profiles, 'solo').servers!]).toEqual(['gamma']);
    // A profile that does not exist (deleted mid-request) reaches nothing.
    expect(profileScope(ctx.profiles, 'gone').includes('alpha')).toBe(false);

    const all = profileView(ctx.manager, ctx.profiles);
    expect(all.servers.map((server) => server.name)).toEqual(['alpha', 'beta', 'gamma']);
    const work = profileView(ctx.manager, ctx.profiles, 'work');
    expect(work.servers.map((server) => server.name)).toEqual(['beta', 'gamma']);
    expect(new Set(work.tools.map((tool) => tool.server))).toEqual(new Set(['beta', 'gamma']));
  });
});

describe('list_servers', () => {
  it("lists only the profile's enabled servers; /mcp and default list every enabled server", () => {
    expect(serverNames(listServers(ctx))).toEqual(['alpha', 'beta', 'gamma']);
    expect(serverNames(listServers(ctx, { profile: 'default' }))).toEqual(['alpha', 'beta', 'gamma']);
    expect(serverNames(listServers(ctx, { profile: 'work' }))).toEqual(['beta', 'gamma']);
    expect(serverNames(listServers(ctx, { profile: 'solo' }))).toEqual(['gamma']);
    expect(textOf(listServers(ctx, { profile: 'work' }))).not.toMatch(/alpha|delta/);
  });

  it('an empty profile lists nothing and tells the user to add servers to it in MCPier', () => {
    const result = listServers(ctx, { profile: 'empty' });
    expect(serverNames(result)).toEqual([]);
    expect(textOf(result)).toMatch(/No servers are in the MCPier profile "empty" yet/);
    expect(textOf(result)).toMatch(/add servers to this profile in MCPier/);
  });
});

describe('search_tools', () => {
  it("searches only the profile's tools, and fills `limit` from them", () => {
    // Unscoped, "file" matches alpha's seven tools and beta's three.
    const everything = searchTools(ctx, { query: 'file', limit: 3 }, on());
    expect(names(everything)).toHaveLength(3);
    const work = searchTools(ctx, { query: 'file', limit: 3 }, on('work'));
    expect(names(work)).toEqual(
      expect.arrayContaining(['beta__note_file_0', 'beta__note_file_1', 'beta__note_file_2']),
    );
    expect(names(work)).toHaveLength(3);
    // Nothing from outside the profile, whatever the limit.
    const wide = searchTools(ctx, { query: 'file echo task', limit: 20 }, on('work'));
    expect(names(wide).every((name) => name.startsWith('beta__') || name.startsWith('gamma__'))).toBe(true);
    expect(textOf(wide)).not.toMatch(/alpha|delta/);
  });

  it("a server filter outside the profile gets the unknown-server error, listing only the profile's names", () => {
    const outside = searchTools(ctx, { query: '', server: 'alpha' }, on('work'));
    expect(outside.isError).toBe(true);
    expect(textOf(outside)).toBe('There is no server named "alpha". Valid server names: beta, gamma.');
    // A disabled server outside the profile is not revealed as disabled either.
    manager.servers.push({ name: 'omega', enabled: false, tools: [] });
    expect(textOf(searchTools(ctx, { query: '', server: 'omega' }, on('work')))).toBe(
      'There is no server named "omega". Valid server names: beta, gamma.',
    );
    // In the profile, the filter works as before.
    expect(names(searchTools(ctx, { query: '', server: 'gamma' }, on('work')))).toEqual([
      'gamma__echo',
      'gamma__list_tasks',
    ]);
    // A disabled server in the profile is hidden from search, and said to be disabled.
    expect(textOf(searchTools(ctx, { query: '', server: 'delta' }, on('work')))).toMatch(/is disabled/);
  });

  it('records the profile with each search; the default profile records none', () => {
    searchTools(ctx, { query: 'file' }, on('work'));
    searchTools(ctx, { query: 'file' }, on());
    expect(recorder.searches.map((search) => search.profile)).toEqual(['work', undefined]);
  });
});

describe('call_tool', () => {
  it('runs a tool in the profile', async () => {
    const result = await callTool(ctx, { name: 'gamma__echo', arguments: {} }, on('solo'));
    expect(textOf(result)).toBe('ok');
    expect(recorder.calls[0]).toMatchObject({ tool: 'gamma__echo', server: 'gamma', profile: 'solo' });
  });

  it('a tool outside the profile gets exactly the answer a tool that does not exist gets', async () => {
    // The same profile on a gateway where alpha does not exist at all.
    const without = new StubManager(servers().filter((server) => server.name !== 'alpha'));
    const other = context(without);

    const outside = await callTool(ctx, { name: 'alpha__echo', arguments: {} }, on('solo'));
    const nonexistent = await callTool(other.ctx, { name: 'alpha__echo', arguments: {} }, on('solo'));
    expect(outside).toEqual(nonexistent);
    expect(textOf(outside)).toMatch(/^There is no tool named "alpha__echo"\./);
    // The suggestion comes from the profile (gamma__echo), never from alpha.
    expect(textOf(outside)).toMatch(/Did you mean: gamma__echo/);

    // Recorded alike: no server, outcome not_found.
    const strip = ({ at: _at, durationMs: _duration, ...rest }: CallEvent) => rest;
    expect(strip(recorder.calls[0]!)).toEqual(strip(other.recorder.calls[0]!));
    expect(recorder.calls[0]).not.toHaveProperty('server');
    expect(recorder.calls[0]!.outcome).toBe('not_found');
  });

  it('a disabled server outside the profile is not revealed as disabled', async () => {
    const result = await callTool(ctx, { name: 'delta__echo', arguments: {} }, on('solo'));
    expect(textOf(result)).toMatch(/^There is no tool named "delta__echo"\./);
    // In a profile that lists it, it is said to be disabled, as on /mcp.
    expect(textOf(await callTool(ctx, { name: 'delta__echo', arguments: {} }, on('work')))).toMatch(
      /disabled/,
    );
    expect(textOf(await callTool(ctx, { name: 'delta__echo', arguments: {} }, on()))).toMatch(/disabled/);
  });

  it('suggestions are drawn only from the profile', async () => {
    const result = await callTool(ctx, { name: 'read_file_0', arguments: {} }, on('work'));
    expect(textOf(result)).not.toMatch(/alpha/);
    const open = await callTool(ctx, { name: 'read_file_0', arguments: {} }, on());
    expect(textOf(open)).toMatch(/alpha__read_file_0/);
  });

  it('a requestState is bound to the profile it was issued on', async () => {
    manager.handler = async (_tool, _args, options) =>
      options.requestState === undefined
        ? {
            kind: 'input_required',
            inputRequired: {
              resultType: 'input_required',
              inputRequests: { q: { method: 'elicitation/create', params: { message: 'Sure?' } } },
              requestState: 'upstream-state',
            },
            durationMs: 1,
          }
        : { kind: 'result', result: { content: [{ type: 'text', text: 'done' }] }, durationMs: 1 };
    const first = (await callTool(ctx, { name: 'beta__confirm', arguments: {} }, on('work'))) as {
      requestState: string;
    };
    expect(first.requestState).toMatch(/^mcpier1\./);
    const retry = (profile?: string) =>
      callTool(
        ctx,
        { name: 'beta__confirm', arguments: {} },
        { ...on(profile), requestState: first.requestState, inputResponses: { q: { action: 'accept' } } },
      );
    // On another path (the default profile sees beta too) the state is foreign.
    expect(textOf(await retry())).toMatch(/requestState/);
    expect(textOf(await retry('default'))).toMatch(/requestState/);
    expect(textOf(await retry('work'))).toBe('done');

    // A state from /mcp is not accepted on a named profile, but /mcp/p/default accepts it.
    const fromDefault = (await callTool(ctx, { name: 'beta__confirm', arguments: {} }, on())) as {
      requestState: string;
    };
    const again = (profile?: string) =>
      callTool(
        ctx,
        { name: 'beta__confirm', arguments: {} },
        {
          ...on(profile),
          requestState: fromDefault.requestState,
          inputResponses: { q: { action: 'accept' } },
        },
      );
    expect(textOf(await again('work'))).toMatch(/requestState/);
    expect(textOf(await again('default'))).toBe('done');
  });
});

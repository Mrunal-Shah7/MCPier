// Change 026 (TR-067), the four debug-run bugs that change behaviour, on real gateways: an approval
// covers one account; a server whose own sign-in is missing lists its tools through its default
// account; and a pasted server that holds a placeholder is left out. (The firewall's rules are in
// firewall.test.ts.)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApprovalService,
  argumentsHash,
  APPROVAL_INPUT_KEY,
  callTool,
  FakeSecretStore,
  listServers,
  searchTools,
  type CallToolResult,
  type Caller,
  type MetaToolContext,
} from '@mcpier/core';
import {
  ACCOUNT_API_PATHS,
  APPROVAL_API_PATHS,
  AUTH_API_PATHS,
  type ApprovalListResponse,
  type ImportResponse,
  type ServerDetailResponse,
  type ToolInfo,
} from '@mcpier/shared';
import { fixtureScripts } from '@mcpier/test-fixtures';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  type TestGateway,
} from '../../../test/helpers/gateway.js';
import { OAUTH_SERVER, startOAuthWorld, type OAuthWorld } from '../../../test/helpers/oauth.js';

const CHAT: Caller = {
  era: 'modern',
  client: { name: 'test-client', version: '1.0' },
  elicitation: { form: {} },
};
const NO_CHAT: Caller = { era: 'legacy', client: { name: 'old-client', version: '0.9' } };
type Asked = {
  resultType?: string;
  inputRequests: Record<
    string,
    {
      params: {
        message: string;
        requestedSchema: { properties: { decision: { oneOf: { title: string }[] } } };
      };
    }
  >;
  requestState: string;
};
const textOf = (result: unknown) =>
  (result as CallToolResult).content.map((block) => (block.type === 'text' ? block.text : '')).join('\n');
const accept = (decision: string) => ({
  [APPROVAL_INPUT_KEY]: { action: 'accept', content: { decision } },
});

describe('approvals cover one account (3)', () => {
  let t: TestGateway;
  let ctx: MetaToolContext;
  let approvals: ApprovalService;
  const echo = (account?: string, server = 'files') => ({
    name: `${server}__echo`,
    arguments: { text: 'hi' },
    ...(account ? { account } : {}),
  });
  const ask = async (account?: string, server?: string) =>
    (await callTool(ctx, echo(account, server), CHAT)) as unknown as Asked;
  const both = [
    ['work', 'default'],
    ['default', 'work'],
  ] as const;

  beforeAll(async () => {
    const entry = { transport: 'stdio' as const, command: process.execPath, args: [fixtureScripts.stdio] };
    t = await startTestGateway({
      timing: FAST_TIMING,
      config: {
        settings: { approvals: { mode: 'all', waitSeconds: 0 } },
        servers: [
          {
            name: 'files',
            ...entry,
            env: { WHO: 'own' },
            accounts: [{ name: 'work', env: { WHO: 'work' } }],
          },
          { name: 'solo', ...entry },
        ],
      },
    });
    await waitForStatus(t.gateway, 'files', 'ready');
    await waitForStatus(t.gateway, 'solo', 'ready');
    t.gateway.meta.refresh();
  });
  afterAll(() => t.cleanup());
  beforeEach(() => {
    approvals = new ApprovalService();
    ctx = { ...t.gateway.meta, approvals };
  });

  it.each(both)('in the dashboard: approved for %s, not for %s', async (approved, other) => {
    const waiting = await callTool(ctx, echo(approved), NO_CHAT);
    expect(textOf(waiting)).toContain('with the same arguments and account.');
    const [pending] = approvals.list().pending;
    expect(pending).toMatchObject({ tool: 'files__echo', account: approved });
    // The same call with the other account is a request of its own.
    await callTool(ctx, echo(other), NO_CHAT);
    expect(approvals.list().pending.map((entry) => entry.account)).toEqual([approved, other]);
    expect(approvals.decide(pending!.id, 'approve')).toBe(true);
    expect(((await callTool(ctx, echo(other), NO_CHAT)) as CallToolResult).isError).toBe(true);
    expect(textOf(await callTool(ctx, echo(approved), NO_CHAT))).toBe('hi');
  });

  it.each(both)('in the chat: asked about %s, a retry with %s is refused', async (approved, other) => {
    const asked = await ask(approved);
    const question = asked.inputRequests[APPROVAL_INPUT_KEY]!.params;
    expect(question.message).toContain(`Allow test-client to run files / echo (account ${approved})?`);
    expect(question.requestedSchema.properties.decision.oneOf.map((choice) => choice.title)).toContain(
      `Always approve files__echo with account ${approved}`,
    );
    const answer = { ...CHAT, requestState: asked.requestState, inputResponses: accept('approve') };
    const swapped = (await callTool(ctx, echo(other), answer)) as CallToolResult;
    expect(swapped.isError).toBe(true);
    expect(textOf(swapped)).toContain('requestState');
    expect(textOf(await callTool(ctx, echo(approved), answer))).toBe('hi');
  });

  it.each(both)('"Always approve" for %s still asks for %s', async (approved, other) => {
    const asked = await ask(approved);
    await callTool(ctx, echo(approved), {
      ...CHAT,
      requestState: asked.requestState,
      inputResponses: accept('always'),
    });
    expect(textOf(await callTool(ctx, echo(approved), CHAT))).toBe('hi');
    expect((await ask(other)).resultType).toBe('input_required');
    // The same from the dashboard's button.
    await callTool(ctx, echo(other), NO_CHAT);
    approvals.decide(approvals.list().pending[0]!.id, 'always');
    expect(textOf(await callTool(ctx, echo(other), CHAT))).toBe('hi');
    expect(approvals.list().always.map((entry) => entry.account)).toEqual([approved, other]);
    expect(approvals.revokeAlways(undefined, 'files__echo', approved)).toBe(true);
    expect(approvals.list().always.map((entry) => entry.account)).toEqual([other]);
  });

  it("a server's own question after the approval is answered with the same account only", async () => {
    const upstream = vi
      .spyOn(t.gateway.manager, 'callTool')
      .mockImplementation(async (_name, _args, options) =>
        options?.requestState === undefined
          ? {
              kind: 'input_required',
              inputRequired: {
                resultType: 'input_required',
                inputRequests: { confirm: { method: 'elicitation/create', params: { message: 'Sure?' } } },
                requestState: 'up',
              } as never,
              durationMs: 1,
            }
          : { kind: 'result', result: { content: [{ type: 'text', text: 'done' }] }, durationMs: 1 },
      );
    try {
      const asked = await ask('work');
      const round = (await callTool(ctx, echo('work'), {
        ...CHAT,
        requestState: asked.requestState,
        inputResponses: accept('approve'),
      })) as unknown as Asked;
      const answer = {
        ...CHAT,
        requestState: round.requestState,
        inputResponses: { confirm: { action: 'accept', content: {} } },
      };
      expect(((await callTool(ctx, echo('default'), answer)) as CallToolResult).isError).toBe(true);
      // The refused retry did not use the approved round up.
      expect(textOf(await callTool(ctx, echo('work'), answer))).toBe('done');
    } finally {
      upstream.mockRestore();
    }
  });

  it('a question asked before the upgrade (no account in it) is asked again', async () => {
    const requestState = ctx.signer.sign({
      server: 'files',
      tool: 'files__echo',
      approval: { args: argumentsHash({ text: 'hi' }), approved: false },
    });
    const result = await callTool(ctx, echo('work'), {
      ...CHAT,
      requestState,
      inputResponses: accept('approve'),
    });
    expect(textOf(result)).toContain('requestState');
  });

  it('a server with one account is asked about as before', async () => {
    const asked = await ask(undefined, 'solo');
    const question = asked.inputRequests[APPROVAL_INPUT_KEY]!.params;
    expect(question.message).toBe(
      'Allow test-client to run solo / echo?\n\nArguments:\n{\n  "text": "hi"\n}',
    );
    expect(question.requestedSchema.properties.decision.oneOf[1]!.title).toBe('Always approve solo__echo');
    const waiting = await callTool(ctx, echo(undefined, 'solo'), NO_CHAT);
    expect(textOf(waiting)).toContain('with the same arguments. The request stays open');
    expect(approvals.list().pending[0]).not.toHaveProperty('account');
    approvals.decide(approvals.list().pending[0]!.id, 'always');
    expect(approvals.list().always).toEqual([{ tool: 'solo__echo', since: expect.any(String) }]);
  });

  it('the admin API lists the account, and revokes for it only', async () => {
    const service = t.gateway.meta.approvals!;
    service.allowAlways(undefined, 'files__echo', 'work');
    service.allowAlways(undefined, 'files__echo', 'default');
    const revoke = (query: Record<string, string>) =>
      fetch(`${t.gateway.url}${APPROVAL_API_PATHS.always}?${new URLSearchParams(query)}`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${t.token}` },
      });
    const answer = await revoke({ tool: 'files__echo', account: 'work' });
    expect(answer.status).toBe(200);
    const { always } = (await answer.json()) as ApprovalListResponse;
    expect(always.map((entry) => entry.account)).toEqual(['default']);
    expect((await revoke({ tool: 'files__echo', account: 'work' })).status).toBe(404);
    service.revokeAlways(undefined, 'files__echo', 'default');
  });
});

describe('tools through the default account (17)', () => {
  const KEY = { header: 'X-Api-Key', value: 'mcpiertest-key-0123456789' };
  const ACCOUNT_SECRET = 'mcpiertest-key-account';
  let world: OAuthWorld | undefined;
  afterEach(async () => {
    await world?.close();
    world = undefined;
  });

  /** An OAuth server nobody signed in to, whose default account "key" uses an API key. */
  async function start(server: Record<string, unknown> = {}): Promise<OAuthWorld> {
    const secrets = new FakeSecretStore();
    await secrets.set(ACCOUNT_SECRET, KEY.value);
    world = await startOAuthWorld({
      fixture: { apiKey: KEY },
      secrets,
      server: {
        accounts: [
          { name: 'key', auth: 'none', headers: { [KEY.header]: `secret:${ACCOUNT_SECRET}` } },
          { name: 'other', auth: 'oauth' },
        ],
        defaultAccount: 'key',
        ...server,
      },
    });
    return world;
  }
  const manager = (w: OAuthWorld) => w.t.gateway.manager;
  const keyReady = (w: OAuthWorld) =>
    vi.waitFor(() => expect(manager(w).accountStatus(OAUTH_SERVER, 'key').state).toBe('ready'), 10_000);
  const refreshed = (w: OAuthWorld) => {
    w.t.gateway.meta.refresh();
    return w.t.gateway.meta;
  };

  it('its tools are listed as available and run, with no sign-in link; the page still asks', async () => {
    const w = await start();
    await waitForStatus(w.t.gateway, OAUTH_SERVER, 'needs_auth');
    // Connected without any call having used it.
    await keyReady(w);
    const meta = refreshed(w);

    const listed = listServers(meta);
    expect(textOf(listed)).toContain('- notion (ready) — ');
    expect(textOf(listed)).not.toContain('sign-in link');
    expect((listed.structuredContent as { servers: object[] }).servers[0]).not.toHaveProperty('signInUrl');

    const found = textOf(searchTools(meta, { query: 'echo' }, NO_CHAT));
    expect(found).toContain('notion__echo');
    expect(found).not.toContain('unavailable');
    expect(textOf(await w.callTool('notion__echo', { text: 'by key' }))).toBe('by key');

    // The dashboard: tools to use, and the server's own sign-in still asked for.
    const detail = await w.api<ServerDetailResponse>('GET', `/api/servers/${OAUTH_SERVER}`);
    expect(detail.body.server).toMatchObject({ status: { state: 'needs_auth' }, toolsFrom: 'key' });
    expect(detail.body.tools.length).toBeGreaterThan(0);
    expect(detail.body.tools.every((tool) => tool.available)).toBe(true);
    await manager(w).refreshTools(OAUTH_SERVER);

    // Signed in later: the own list again.
    await w.signIn();
    expect(manager(w).summary(OAUTH_SERVER).toolsFrom).toBeUndefined();
    expect(
      manager(w)
        .tools(OAUTH_SERVER)
        .every((tool) => tool.available),
    ).toBe(true);
  });

  it('nothing is connected for a server the user stopped, or whose own account is the default', async () => {
    const w = await start({ defaultAccount: undefined });
    await waitForStatus(w.t.gateway, OAUTH_SERVER, 'needs_auth');
    expect(manager(w).accountStatus(OAUTH_SERVER, 'key').state).toBe('stopped');
    expect(manager(w).tools(OAUTH_SERVER)).toEqual([]);
    expect(textOf(listServers(refreshed(w)))).toContain('sign-in link');

    // Choosing the other account as the default connects it at once.
    const chosen = await w.api('PUT', ACCOUNT_API_PATHS.defaultAccount(OAUTH_SERVER), { account: 'key' });
    expect(chosen.status, chosen.text).toBe(200);
    await keyReady(w);
    expect(manager(w).summary(OAUTH_SERVER).toolsFrom).toBe('key');

    await manager(w).stop(OAUTH_SERVER);
    expect(manager(w).status(OAUTH_SERVER).state).toBe('stopped');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(manager(w).accountStatus(OAUTH_SERVER, 'key').state).toBe('stopped');
    expect(manager(w).summary(OAUTH_SERVER).toolsFrom).toBeUndefined();
  });

  it("the default account's connection drops: its tools stay, unavailable, only without an own list", async () => {
    const w = await start();
    await waitForStatus(w.t.gateway, OAUTH_SERVER, 'needs_auth');
    await keyReady(w);
    const names = () =>
      manager(w)
        .tools(OAUTH_SERVER)
        .map((tool: ToolInfo) => tool.name);
    const own = names();
    const key = await manager(w).useAccount(OAUTH_SERVER, 'key');
    // The account lists a tool of its own, to tell the two lists apart.
    (key as unknown as { lastTools: object[] }).lastTools = [
      ...key.tools,
      { name: 'only_key', inputSchema: { type: 'object' } },
    ];
    await key.stop();
    expect(names()).toContain('only_key');
    expect(
      manager(w)
        .tools(OAUTH_SERVER)
        .some((tool) => tool.available),
    ).toBe(false);
    expect(textOf(listServers(refreshed(w)))).toContain('needs_auth');

    // With an own list (signed in, then out), that one is shown.
    await w.signIn();
    expect((await w.api('POST', AUTH_API_PATHS.logout(OAUTH_SERVER))).status).toBe(200);
    await waitForStatus(w.t.gateway, OAUTH_SERVER, 'needs_auth');
    await keyReady(w);
    await key.stop();
    expect(names().sort()).toEqual(own.sort());
    expect(
      manager(w)
        .tools(OAUTH_SERVER)
        .some((tool) => tool.available),
    ).toBe(false);
  });

  it('a card is left out while another account stands in, a card-only tool stays hidden', async () => {
    const w = await start();
    await waitForStatus(w.t.gateway, OAUTH_SERVER, 'needs_auth');
    await keyReady(w);
    const key = await manager(w).useAccount(OAUTH_SERVER, 'key');
    const ui = { resourceUri: 'ui://notion/card', visibility: ['app'] };
    (key as unknown as { lastTools: object[] }).lastTools = [
      { name: 'card', inputSchema: { type: 'object' }, _meta: { ui } },
    ];
    expect(manager(w).tools(OAUTH_SERVER)[0]!.ui).toEqual({ visibility: ['app'] });
  });

  it('a profile sees the state of the account its calls use, and its limit still holds (AC-7)', async () => {
    const w = await start();
    await waitForStatus(w.t.gateway, OAUTH_SERVER, 'needs_auth');
    await keyReady(w);
    const meta = refreshed(w);
    const as = (rule: { default?: string; only?: string[] }) => ({
      ...meta,
      profiles: () => ({ servers: [OAUTH_SERVER], accounts: { [OAUTH_SERVER]: rule } }),
    });
    const onProfile = { ...NO_CHAT, profile: 'p' };

    const own = as({ only: ['default'] });
    expect(textOf(listServers(own, onProfile))).toContain('sign-in link');
    const refused = (await callTool(
      own,
      { name: 'notion__echo', arguments: { text: 'x' }, account: 'key' },
      onProfile,
    )) as CallToolResult;
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toContain('is not available through this profile');

    // A third account that needs its own sign-in: the server does not read as ready.
    expect(textOf(listServers(as({ default: 'other' }), onProfile))).not.toContain('(ready)');
    expect(textOf(listServers(as({ only: ['key'] }), onProfile))).toContain('(ready)');
  });
});

describe('placeholders in an imported block (39)', () => {
  it('POST /api/import leaves the server out, stores no secret for it, and adds the others', async () => {
    const t = await startTestGateway({ timing: FAST_TIMING, config: { servers: [] } });
    try {
      const response = await fetch(`${t.gateway.url}/api/import`, {
        method: 'POST',
        headers: { authorization: `Bearer ${t.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          source: {
            mcpServers: {
              held: {
                url: 'https://held.example/mcp',
                oauth: { clientId: 'app', clientSecret: '${input:secret}' },
                disabled: true,
              },
              fine: {
                url: 'https://fine.example/mcp',
                oauth: { clientId: 'app', clientSecret: 'a-real-value' },
                disabled: true,
              },
            },
          },
        }),
      });
      expect(response.ok).toBe(true);
      const body = (await response.json()) as ImportResponse;
      expect(body.errors).toEqual([
        {
          key: 'held',
          message:
            'OAuth client secret holds the placeholder ${input:secret}: put the real value in its place.',
        },
      ]);
      expect(body.created).toEqual(['fine']);
      expect(await t.secrets.listNames()).toEqual(['fine-client-secret']);
      expect(t.gateway.manager.has('held')).toBe(false);
    } finally {
      await t.cleanup();
    }
  });
});

// In-chat sign-in: list_servers and call_tool hand the model a one-time link for an OAuth server
// that needs sign-in; opening it starts that server's sign-in. A client that can open URLs
// (URL-mode elicitation) is asked directly, and its retry runs the call once the user signed in.
import { afterEach, describe, expect, it } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { MODERN_PROTOCOL_VERSION } from '@mcpier/core';
import { AUTH_API_PATHS } from '@mcpier/shared';
import { waitForStatus } from '../../../test/helpers/gateway.js';
import { OAUTH_SERVER, startOAuthWorld, type OAuthWorld } from '../../../test/helpers/oauth.js';

let world: OAuthWorld | undefined;
const clients: Client[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close().catch(() => {})));
  await world?.close();
  world = undefined;
});

const LINK = /http:\/\/127\.0\.0\.1:\d+\/auth\/connect\?code=[\w-]+/;

async function connect(w: OAuthWorld, onUrl?: (url: string) => Promise<void>): Promise<Client> {
  const client = new Client(
    { name: 'chat-client', version: '1.0' },
    {
      capabilities: onUrl ? { elicitation: { form: {}, url: {} } } : {},
      versionNegotiation: { mode: { pin: MODERN_PROTOCOL_VERSION } } as never,
    },
  );
  if (onUrl) {
    client.setRequestHandler('elicitation/create', async (request) => {
      const params = request.params as { mode?: string; url?: string };
      if (params.mode !== 'url' || !params.url) return { action: 'decline' } as never;
      await onUrl(params.url);
      return { action: 'accept' } as never;
    });
  }
  await client.connect(new StreamableHTTPClientTransport(new URL(`${w.t.gateway.url}/mcp`)));
  clients.push(client);
  return client;
}

/** What a browser does with the link: the redirect to the authorization server, then consent. */
async function openLink(w: OAuthWorld, link: string): Promise<{ status: number; html: string }> {
  const first = await fetch(link, { redirect: 'manual' });
  if (first.status !== 302) return { status: first.status, html: await first.text() };
  expect(first.headers.get('cache-control')).toBe('no-store');
  expect(first.headers.get('referrer-policy')).toBe('no-referrer');
  const page = await w.finish(first.headers.get('location')!);
  return { status: page.status, html: page.html };
}

const textOf = (result: unknown) =>
  ((result as { content: { type: string; text?: string }[] }).content ?? [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n');

describe('in-chat sign-in', () => {
  it('list_servers gives a link that signs the server in, once', async () => {
    world = await startOAuthWorld();
    const w = world;
    await waitForStatus(w.t.gateway, OAUTH_SERVER, 'needs_auth');
    const client = await connect(w);
    const listed = await client.callTool({ name: 'list_servers', arguments: {} });
    const server = (listed.structuredContent as { servers: { name: string; signInUrl?: string }[] })
      .servers[0]!;
    expect(server.signInUrl).toMatch(LINK);
    expect(textOf(listed)).toContain(`- notion: ${server.signInUrl}`);

    const page = await openLink(w, server.signInUrl!);
    expect(page.status).toBe(200);
    expect(page.html).toContain('Signed in to');
    await waitForStatus(w.t.gateway, OAUTH_SERVER, 'ready');
    w.t.gateway.meta.refresh();
    expect(textOf(await w.callTool('notion__echo', { text: 'hello' }))).toContain('hello');

    // Used up: the same link now shows the "no longer valid" page.
    const again = await fetch(server.signInUrl!, { redirect: 'manual' });
    expect(again.status).toBe(400);
    expect(await again.text()).toContain('This sign-in link is no longer valid');
    // Ready servers get no link.
    const after = await client.callTool({ name: 'list_servers', arguments: {} });
    expect(JSON.stringify(after)).not.toContain('/auth/connect');
  });

  it('an unknown or missing code gets the no-longer-valid page', async () => {
    world = await startOAuthWorld();
    for (const path of ['/auth/connect?code=nope', '/auth/connect']) {
      const response = await fetch(`${world.t.gateway.url}${path}`, { redirect: 'manual' });
      expect(response.status).toBe(400);
      expect(await response.text()).toContain('This sign-in link is no longer valid');
    }
  });

  it('a client that opens URLs is asked to sign in, and its retry runs the call', async () => {
    world = await startOAuthWorld();
    const w = world;
    // Signed in once (so the tools are known), then signed out.
    await w.signIn();
    w.t.gateway.meta.refresh();
    await w.api('POST', AUTH_API_PATHS.logout(OAUTH_SERVER));
    await waitForStatus(w.t.gateway, OAUTH_SERVER, 'needs_auth');

    const opened: string[] = [];
    const client = await connect(w, async (url) => {
      opened.push(url);
      expect((await openLink(w, url)).status).toBe(200);
      await waitForStatus(w.t.gateway, OAUTH_SERVER, 'ready');
    });
    const result = await client.callTool({
      name: 'call_tool',
      arguments: { name: 'notion__echo', arguments: { text: 'after sign-in' } },
    });
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatch(LINK);
    expect(textOf(result)).toContain('after sign-in');
  });

  it('a client without URL elicitation gets the link in the error', async () => {
    world = await startOAuthWorld();
    const w = world;
    await w.signIn();
    w.t.gateway.meta.refresh();
    await w.api('POST', AUTH_API_PATHS.logout(OAUTH_SERVER));
    await waitForStatus(w.t.gateway, OAUTH_SERVER, 'needs_auth');
    const text = textOf(await w.callTool('notion__echo', { text: 'x' }));
    expect(text).toMatch(LINK);
    expect(text).toContain('Do not open the link yourself.');
  });
});

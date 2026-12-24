// TR-055: a server that publishes no protected-resource metadata (the hosted Microsoft 365 server,
// whose metadata URL answers 404) gets no `resource` parameter: not in the authorization request,
// not in the code exchange, not in a refresh. Microsoft refuses the server URL as a resource
// (AADSTS9010010), and the MCP SDK's own selectResourceURL leaves it out too.
import { afterEach, describe, expect, it } from 'vitest';
import { startOAuthWorld, type OAuthWorld } from '../../../test/helpers/oauth.js';

let world: OAuthWorld | undefined;
afterEach(async () => {
  await world?.close();
  world = undefined;
});

const text = (result: { content: { text?: string }[] }) => result.content[0]?.text;

describe('a server without protected-resource metadata', () => {
  it('signs in, calls and refreshes without a resource parameter', async () => {
    world = await startOAuthWorld({ fixture: { protectedResourceMetadata: false } });
    const w = world;
    const metadata = await fetch(new URL('/.well-known/oauth-protected-resource/mcp', w.fixture.mcpUrl));
    expect(metadata.status).toBe(404);

    await w.signIn();
    expect(w.fixture.log.authorizations.at(-1)).not.toHaveProperty('resource');
    expect(w.fixture.log.tokenRequests.at(-1)?.grant_type).toBe('authorization_code');
    expect(w.fixture.log.tokenRequests.at(-1)).not.toHaveProperty('resource');
    expect(text(await w.callTool('notion__echo', { text: 'signed in' }))).toBe('signed in');

    w.fixture.expireAccessTokens();
    expect(text(await w.callTool('notion__echo', { text: 'refreshed' }))).toBe('refreshed');
    expect(w.fixture.log.refreshes).toBe(1);
    expect(w.fixture.log.tokenRequests.at(-1)?.grant_type).toBe('refresh_token');
    expect(w.fixture.log.tokenRequests.at(-1)).not.toHaveProperty('resource');
  });

  it('a server with metadata still sends the resource it names', async () => {
    world = await startOAuthWorld();
    await world.signIn();
    expect(world.fixture.log.authorizations.at(-1)?.resource).toBe(world.fixture.resource);
    expect(world.fixture.log.tokenRequests.at(-1)?.resource).toBe(world.fixture.resource);
  });
});

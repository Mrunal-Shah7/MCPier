// TR-081: a server that announces changes of its tools is heard on 2026-07-28 too, where notices come
// only to a client that subscribed; and a subscription that fails or drops never costs the connection.
import { afterEach, describe, expect, it } from 'vitest';
import { startChangingServer, type ChangingFixture, type ChangingServerOptions } from '@mcpier/test-fixtures';
import {
  FAST_TIMING,
  startTestGateway,
  waitForStatus,
  waitUntil,
  type TestGateway,
} from '../../../test/helpers/gateway.js';

let server: ChangingFixture;
let t: TestGateway;
afterEach(async () => {
  await t.cleanup();
  await server.close();
});

const names = () => t.gateway.manager.tools('s').map((tool) => tool.name);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** No health checks here: on this protocol each one is a `tools/list` too. */
async function start(notices?: ChangingServerOptions['notices'], timing: object = {}): Promise<void> {
  server = await startChangingServer({ tools: [{ name: 'one' }], ...(notices ? { notices } : {}) });
  t = await startTestGateway({
    timing: { ...FAST_TIMING, healthIntervalMs: 60_000, ...timing },
    config: { servers: [{ name: 's', transport: 'http', url: server.url }] } as never,
  });
  await waitForStatus(t.gateway, 's', 'ready');
  expect(t.gateway.manager.summary('s').protocolVersion).toBe('2026-07-28');
}

describe('a 2026-07-28 server that announces changes of its tools', () => {
  it('is listed again at once, and only once', async () => {
    await start('serve');
    expect(names()).toEqual(['one']);
    expect(server.listings()).toBe(1);
    server.setTools([{ name: 'one' }, { name: 'two' }]);
    await waitUntil(() => names().includes('two'));
    await pause(300);
    expect(server.listings()).toBe(2);
    expect(server.subscriptions()).toEqual({ asked: 1, open: 1 });
  });

  it('is subscribed to again when the subscription drops, and what changed meanwhile is found', async () => {
    await start('serve');
    server.dropSubscriptions();
    expect(server.subscriptions().open).toBe(0);
    server.setTools([{ name: 'while_away' }]);
    await waitUntil(() => names().includes('while_away'));
    expect(server.subscriptions()).toEqual({ asked: 2, open: 1 });
    server.setTools([{ name: 'after' }]);
    await waitUntil(() => names().includes('after'));
    expect(t.gateway.manager.status('s').state).toBe('ready');
  });

  it('loses its subscription when the server is stopped', async () => {
    await start('serve');
    expect(server.subscriptions().open).toBe(1);
    await t.gateway.manager.stop('s');
    await waitUntil(() => server.subscriptions().open === 0);
    await pause(1500);
    expect(server.subscriptions().asked).toBe(1);
  });
});

describe('a server without working notices stays usable', () => {
  it('one that refuses the subscription is asked once', async () => {
    await start('refuse', { healthIntervalMs: 200 });
    await pause(1500);
    expect(server.subscriptions().asked).toBe(1);
    expect(t.gateway.manager.status('s').state).toBe('ready');
    await t.gateway.manager.callTool('s__one', {});
    server.setTools([{ name: 'two' }]);
    await t.gateway.manager.refreshTools('s');
    expect(names()).toEqual(['two']);
  });

  it('one that never answers it does not hold up the start, a call or a health check', async () => {
    const before = Date.now();
    await start('ignore', { healthIntervalMs: 200 });
    expect(Date.now() - before).toBeLessThan(8000);
    await pause(800);
    await t.gateway.manager.callTool('s__one', {});
    expect(t.gateway.manager.status('s').state).toBe('ready');
  });

  it('one that does not announce changes is not asked', async () => {
    await start();
    await pause(300);
    expect(server.subscriptions().asked).toBe(0);
    expect(server.listings()).toBe(1);
  });
});

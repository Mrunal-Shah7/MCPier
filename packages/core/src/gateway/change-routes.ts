// Tool changes in the admin API (change 029): what changed in a server's tools since the owner last
// looked, and marking it as seen. Under /api, so the Host/Origin and token checks run first.
import type { Hono } from 'hono';
import { MarkSeenRequestSchema, type MarkSeenResponse, type ServerChangesResponse } from '@mcpier/shared';
import { InvalidRequestError } from '../manager/errors.js';
import type { AppServices } from './app.js';

export function registerChangeRoutes(app: Hono, services: AppServices): void {
  const { manager } = services;

  app.get('/api/servers/:name/changes', (c) =>
    c.json(manager.changes(c.req.param('name')) satisfies ServerChangesResponse),
  );

  app.post('/api/servers/:name/changes/seen', async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    const parsed = MarkSeenRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new InvalidRequestError('Send { "revision": <the revision of the list that was shown> }.');
    }
    return c.json(
      manager.markChangesSeen(c.req.param('name'), parsed.data.revision) satisfies MarkSeenResponse,
    );
  });
}

// What MCPier's own tools tell the model now, for Settings (change 033). Editing goes through
// PATCH /api/settings. Under /api, so the Host/Origin and token checks run first.
import type { Hono } from 'hono';
import { DASHBOARD_API_PATHS, type MetaTextsResponse } from '@mcpier/shared';
import type { Logger } from '../logger.js';
import { metaTexts } from '../meta/mcp-server.js';
import type { AppServices } from './app.js';

export function registerMetaTextRoutes(app: Hono, services: AppServices, logger: Logger): void {
  app.get(DASHBOARD_API_PATHS.metaTexts, async (c) =>
    c.json((await metaTexts(services.meta, services.status().version, logger)) satisfies MetaTextsResponse),
  );
}

// The MCP registry over the admin API (Sprint 10, decision record D-121). Everything is under
// /api, so the Host/Origin and token (or session) checks run first. The gateway fetches; the
// dashboard never contacts the registry itself (the CSP is unchanged).
import type { Context, Hono } from 'hono';
import {
  REGISTRY_API_PATHS,
  type RegistryPrefillRequest,
  type RegistryUpdateRequest,
  type ServerResponse,
} from '@mcpier/shared';
import { ConflictError, InvalidRequestError, NotFoundError } from '../manager/errors.js';
import type { ServerManager } from '../manager/manager.js';
import type { RegistryService } from '../registry/service.js';
import { REGISTRY_ICON_WAIT_MS } from '../registry/icons.js';

async function body(c: Context): Promise<Record<string, unknown>> {
  const text = await c.req.text();
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
      return parsed as Record<string, unknown>;
  } catch {
    // Falls through to the error below.
  }
  throw new InvalidRequestError('The request body must be a JSON object.');
}

const text = (value: unknown, field: string): string | undefined => {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length === 0 || value.length > 300) {
    throw new InvalidRequestError(`"${field}" must be a non-empty string.`);
  }
  return value;
};

function values(value: unknown): Record<string, string> | undefined {
  if (value === undefined) return undefined;
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.values(value).some((item) => typeof item !== 'string')
  ) {
    throw new InvalidRequestError('"values" must be an object of strings.');
  }
  return value as Record<string, string>;
}

export function registerRegistryRoutes(
  app: Hono,
  services: { registry: RegistryService; manager: ServerManager },
): void {
  const { registry, manager } = services;
  const name = (c: Context) => {
    const value = c.req.query('name');
    if (!value) throw new InvalidRequestError('Give the registry name: ?name=<namespace>/<name>.');
    return value;
  };

  app.get(REGISTRY_API_PATHS.search, async (c) =>
    c.json(
      await registry.search(c.req.query('q') ?? '', c.req.query('cursor') || undefined, {
        recent: c.req.query('recent') === '1',
      }),
    ),
  );

  // The gateway fetches registry icons (the CSP's img-src 'self' allows them from here only).
  app.get(REGISTRY_API_PATHS.icon, async (c) => {
    const theme = c.req.query('theme');
    if (theme !== undefined && theme !== 'light' && theme !== 'dark') {
      throw new InvalidRequestError('"theme" must be "light" or "dark".');
    }
    const version = text(c.req.query('version'), 'version') ?? 'latest';
    let timer: NodeJS.Timeout | undefined;
    const icon = await Promise.race([
      registry.icon(name(c), version, {
        ...(theme ? { theme } : {}),
        website: c.req.query('website') === '1',
      }),
      new Promise<'pending'>((resolve) => {
        timer = setTimeout(() => resolve('pending'), REGISTRY_ICON_WAIT_MS);
      }),
    ]).finally(() => clearTimeout(timer));
    if (icon === 'pending') {
      // Still fetching (and cached once found): ask again in a moment.
      return c.body(null, 503, { 'retry-after': '3', 'cache-control': 'no-store' });
    }
    if (!icon) throw new NotFoundError('No icon for that registry server.');
    const headers: Record<string, string> = {
      'content-type': icon.contentType,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, max-age=3600',
      etag: icon.etag,
      'x-icon-source': icon.source,
    };
    // An SVG opened on its own can never run script in MCPier's origin.
    if (icon.contentType === 'image/svg+xml') {
      headers['content-security-policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
    }
    if (c.req.header('if-none-match') === icon.etag) return c.body(null, 304, headers);
    return c.body(new Uint8Array(icon.bytes), 200, headers);
  });

  app.get(REGISTRY_API_PATHS.server, async (c) =>
    c.json(await registry.server(name(c), c.req.query('version') || 'latest')),
  );

  app.get(REGISTRY_API_PATHS.versions, async (c) => c.json(await registry.versions(name(c))));

  app.post(REGISTRY_API_PATHS.prefill, async (c) => {
    const request = await body(c);
    const prefill: RegistryPrefillRequest = {
      name:
        text(request.name, 'name') ??
        (() => {
          throw new InvalidRequestError('"name" is required.');
        })(),
      ...(text(request.version, 'version') ? { version: request.version as string } : {}),
      ...(text(request.option, 'option')
        ? { option: request.option as RegistryPrefillRequest['option'] }
        : {}),
      ...(text(request.as, 'as') ? { as: request.as as string } : {}),
      ...(values(request.values) ? { values: request.values as Record<string, string> } : {}),
    };
    return c.json(await registry.prefill(prefill));
  });

  app.get(REGISTRY_API_PATHS.updates, (c) => c.json(registry.status()));

  app.post(REGISTRY_API_PATHS.checkUpdates, async (c) => {
    if (!registry.status().enabled) {
      throw new ConflictError(
        'Update checks are off. Turn them on in Settings (updateCheck) to check now.',
        'conflict',
      );
    }
    return c.json(await registry.check());
  });

  app.post('/api/servers/:name/update/plan', async (c) => {
    const request = await body(c);
    return c.json(await registry.planUpdate(c.req.param('name') ?? '', text(request.to, 'to')));
  });

  app.post('/api/servers/:name/update', async (c) => {
    const request = await body(c);
    const update: RegistryUpdateRequest = {
      ...(text(request.to, 'to') ? { to: request.to as string } : {}),
      ...(values(request.values) ? { values: request.values as Record<string, string> } : {}),
    };
    const saved = await registry.update(c.req.param('name') ?? '', update);
    return c.json({ server: manager.summary(saved.name) } satisfies ServerResponse);
  });
}

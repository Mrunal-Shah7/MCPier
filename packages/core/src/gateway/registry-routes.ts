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
import { ConflictError, InvalidRequestError } from '../manager/errors.js';
import type { ServerManager } from '../manager/manager.js';
import type { RegistryService } from '../registry/service.js';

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
    c.json(await registry.search(c.req.query('q') ?? '', c.req.query('cursor') || undefined)),
  );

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

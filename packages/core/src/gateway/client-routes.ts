// Apply to client, Import, Undo and Restore over the admin API (Sprint 10, decision record D-114).
// Everything is under /api, so the Host/Origin and token (or session) checks run first. Answers
// carry paths, entry names and MCPier's own entries only, never a value from a client's file.
// The patterns match CLIENT_API_PATHS in shared.
import type { Context, Hono } from 'hono';
import {
  apiError,
  CLIENT_API_PATHS,
  isClientId,
  type ApplyPlanRequest,
  type ClientBackupsResponse,
  type ClientHistoryResponse,
  type ClientPlanPreview,
  type ClientsResponse,
  type ConfirmPlanResponse,
  type ImportPlanRequest,
} from '@mcpier/shared';
import { ClientError, type ClientService } from '../clients/service.js';
import { ClientGuardError } from '../clients/targets.js';
import type { ConfigService } from '../config-service.js';
import { InvalidRequestError, NotFoundError } from '../manager/errors.js';

async function body(c: Context): Promise<Record<string, unknown>> {
  const text = await c.req.text();
  if (!text.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new InvalidRequestError('The request body must be JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new InvalidRequestError('The request body must be a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

function names(value: unknown, field: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new InvalidRequestError(`"${field}" must be a list of names.`);
  }
  return value as string[];
}

const STATUS: Record<ClientError['code'], 400 | 404 | 409 | 500> = {
  not_found: 404,
  invalid: 400,
  not_installed: 409,
  unreadable: 409,
  blocked: 409,
  plan_expired: 409,
  file_changed: 409,
  confirmation_required: 409,
  write_failed: 500,
};

/** A ClientError as the standard error shape; a changed file also carries the fresh preview. */
export function clientErrorResponse(c: Context, error: ClientError): Response {
  const code =
    error.code === 'not_found' ? 'not_found' : error.code === 'invalid' ? 'invalid_request' : error.code;
  return c.json(
    { ...apiError(code, error.message), ...(error.preview ? { preview: error.preview } : {}) },
    STATUS[error.code],
  );
}

export function registerClientRoutes(
  app: Hono,
  services: { clients: ClientService; config: ConfigService },
): void {
  const { clients, config } = services;
  const guarded = async <T>(c: Context, run: () => Promise<T> | T): Promise<Response> => {
    try {
      return c.json((await run()) as object);
    } catch (error) {
      if (error instanceof ClientError) return clientErrorResponse(c, error);
      if (error instanceof ClientGuardError) return c.json(apiError('blocked', error.message), 409);
      throw error;
    }
  };
  const client = (c: Context) => {
    const name = c.req.param('client') ?? '';
    if (!isClientId(name)) throw new NotFoundError(`MCPier does not know a client named "${name}".`);
    return name;
  };

  app.get(CLIENT_API_PATHS.list, (c) =>
    guarded(c, (): ClientsResponse => ({
      clients: clients.list(),
      profiles: config.profiles.map((profile) => profile.name),
    })),
  );

  app.get(CLIENT_API_PATHS.history, (c) =>
    guarded(c, (): ClientHistoryResponse => {
      const filter = c.req.query('client');
      if (filter !== undefined && !isClientId(filter))
        throw new NotFoundError(`MCPier does not know a client named "${filter}".`);
      return { changes: clients.history(filter) };
    }),
  );

  app.post('/api/clients/:client/apply/plan', async (c) => {
    const name = client(c);
    const request = await body(c);
    const plan: ApplyPlanRequest = {
      ...(names(request.profiles, 'profiles') ? { profiles: names(request.profiles, 'profiles')! } : {}),
      ...(names(request.entries, 'entries') ? { entries: names(request.entries, 'entries')! } : {}),
    };
    return guarded(c, (): Promise<ClientPlanPreview> => clients.planApply(name, plan));
  });

  app.post('/api/clients/:client/import/plan', async (c) => {
    const name = client(c);
    const request = await body(c);
    const plan: ImportPlanRequest = {
      ...(names(request.servers, 'servers') ? { servers: names(request.servers, 'servers')! } : {}),
      ...(names(request.remove, 'remove') ? { remove: names(request.remove, 'remove')! } : {}),
      ...(names(request.profiles, 'profiles') ? { profiles: names(request.profiles, 'profiles')! } : {}),
    };
    return guarded(c, (): Promise<ClientPlanPreview> => clients.planImport(name, plan));
  });

  app.post('/api/clients/plans/:planId/confirm', async (c) => {
    const request = await body(c);
    if (request.acknowledge !== undefined && typeof request.acknowledge !== 'boolean') {
      throw new InvalidRequestError('"acknowledge" must be true or false.');
    }
    const planId = c.req.param('planId') ?? '';
    return guarded(c, async (): Promise<ConfirmPlanResponse> => {
      const done = await clients.confirm(planId, { acknowledge: request.acknowledge === true });
      return {
        change: done.change,
        restart: clients.target(done.change.client).restart,
        ...(done.servers ? { servers: done.servers } : {}),
      };
    });
  });

  app.post('/api/clients/changes/:changeId/undo/plan', (c) =>
    guarded(c, (): Promise<ClientPlanPreview> => clients.planUndo(c.req.param('changeId') ?? '')),
  );

  app.get('/api/clients/:client/backups', (c) => {
    const name = client(c);
    return guarded(c, (): ClientBackupsResponse => ({ client: name, backups: clients.backups(name) }));
  });

  app.post('/api/clients/:client/backups/:backup/restore/plan', (c) => {
    const name = client(c);
    const backup = c.req.param('backup') ?? '';
    if (!/^[\w.-]+$/.test(backup)) throw new InvalidRequestError('That is not a backup name.');
    return guarded(c, (): Promise<ClientPlanPreview> => clients.planRestore(name, backup));
  });
}

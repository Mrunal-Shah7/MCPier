// Backup and restore over the admin API. Everything is under /api, so the Host/Origin and token
// (or session) checks run first. A passphrase arrives in the body only and is never logged.
import type { Context, Hono } from 'hono';
import { BACKUP_API_PATHS, type BackupExportRequest, type BackupRestoreRequest } from '@mcpier/shared';
import type { BackupService } from '../backup/service.js';
import { InvalidRequestError } from '../manager/errors.js';

async function body(c: Context): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = JSON.parse((await c.req.text()) || '{}');
  } catch {
    throw new InvalidRequestError('The request body must be a JSON object.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new InvalidRequestError('The request body must be a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

const optionalString = (value: unknown, field: string): string | undefined => {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string') throw new InvalidRequestError(`"${field}" must be text.`);
  return value;
};

function stringMap(value: unknown, field: string): Record<string, string> | undefined {
  if (value === undefined) return undefined;
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.values(value).some((item) => typeof item !== 'string')
  ) {
    throw new InvalidRequestError(`"${field}" must be an object of text values.`);
  }
  return value as Record<string, string>;
}

export function registerBackupRoutes(app: Hono, services: { backup: BackupService }): void {
  const { backup } = services;

  app.post(BACKUP_API_PATHS.export, async (c) => {
    const request = await body(c);
    if (
      request.servers !== undefined &&
      (!Array.isArray(request.servers) || request.servers.some((name) => typeof name !== 'string'))
    ) {
      throw new InvalidRequestError('"servers" must be a list of server names.');
    }
    if (request.secrets !== undefined && typeof request.secrets !== 'boolean') {
      throw new InvalidRequestError('"secrets" must be true or false.');
    }
    const passphrase = optionalString(request.passphrase, 'passphrase');
    const exportRequest: BackupExportRequest = {
      ...(request.servers ? { servers: request.servers as string[] } : {}),
      settings: request.settings === true,
      ...(typeof request.skills === 'boolean' ? { skills: request.skills } : {}),
      ...(request.secrets === false ? { secrets: false } : {}),
      ...(passphrase ? { passphrase } : {}),
    };
    c.header('cache-control', 'no-store');
    return c.json(await backup.export(exportRequest));
  });

  const openRequest = async (c: Context): Promise<BackupRestoreRequest> => {
    const request = await body(c);
    const passphrase = optionalString(request.passphrase, 'passphrase');
    return {
      backup: request.backup as BackupRestoreRequest['backup'],
      ...(passphrase ? { passphrase } : {}),
      ...(stringMap(request.servers, 'servers')
        ? { servers: request.servers as BackupRestoreRequest['servers'] }
        : {}),
      ...(stringMap(request.secrets, 'secrets')
        ? { secrets: request.secrets as BackupRestoreRequest['secrets'] }
        : {}),
      ...(stringMap(request.skills, 'skills')
        ? { skills: request.skills as BackupRestoreRequest['skills'] }
        : {}),
      settings: request.settings === true,
    };
  };

  app.post(BACKUP_API_PATHS.preview, async (c) => c.json(await backup.preview(await openRequest(c))));

  app.post(BACKUP_API_PATHS.restore, async (c) => c.json(await backup.restore(await openRequest(c))));
}

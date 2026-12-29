// Admin API routes added for the dashboard (Sprint 4). Everything here is under /api, so the
// Host/Origin and token (or admin cookie) checks run first.
import { dirname } from 'node:path';
import type { Context, Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import {
  AUTH_PATHS,
  AUTOSTART_API_PATH,
  connectSnippets,
  DASHBOARD_API_PATHS,
  DEFAULT_PROFILE,
  mcpierCommand,
  PACKAGE_NAME,
  HANDOFF_CODE_TTL_SECONDS,
  mcpEndpointUrl,
  MoveToSecretRequestSchema,
  parseSecretRef,
  splitScheme,
  validateConfig,
  type AutostartResponse,
  type ConnectResponse,
  type MoveToSecretResponse,
  type GatewayEvent,
  type SessionCodeResponse,
  type SettingsResponse,
  type SettingsUpdateResponse,
  UPDATE_PATHS,
  type UpdateStatus,
  bridgeOverrides,
  SYSTEM_WORDS,
  withBridge,
} from '@mcpier/shared';
import type { Logger } from '../logger.js';
import { ConflictError, InvalidRequestError, NotFoundError } from '../manager/errors.js';
import { AUTOSTART_COMMANDS } from '../autostart.js';
import { checkSecretName, checkSecretValue, getPlatform } from '../platform/index.js';
import type { AppServices } from './app.js';
import { sessionOf } from './request-session.js';

/** Shown instead of real paths when the CLI did not start this gateway (tests, in-process). */
export const PLACEHOLDER_PATHS =
  process.platform === 'win32'
    ? {
        nodePath: 'C:\\Program Files\\nodejs\\node.exe',
        cliEntry: '<MCPier repository>\\apps\\cli\\dist\\mcpier.js',
      }
    : { nodePath: '/usr/bin/node', cliEntry: '<MCPier repository>/apps/cli/dist/mcpier.js' };

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new InvalidRequestError('The request body must be JSON.');
  }
}

/**
 * The owner's texts for the model are the one setting merged text by text: one that is sent is set,
 * `null` removes it, and one that is not sent stays, so two pages editing different texts keep both.
 */
function mergeTexts(settings: Record<string, unknown>, sent: unknown): void {
  if (typeof sent !== 'object' || sent === null || Array.isArray(sent)) {
    settings.metaDescriptions = sent; // refused by the schema
    return;
  }
  const texts: Record<string, unknown> = { ...(settings.metaDescriptions as object | undefined) };
  for (const [name, text] of Object.entries(sent)) {
    if (text === null) delete texts[name];
    else texts[name] = text;
  }
  if (Object.keys(texts).length > 0) settings.metaDescriptions = texts;
  else delete settings.metaDescriptions;
}

export function registerDashboardRoutes(app: Hono, services: AppServices, logger: Logger): void {
  const { manager, config, events, handoff, closing, secrets } = services;

  // ---- Sign-in hand-off code (the CLI asks with the token; the code goes in the browser URL)

  app.post(DASHBOARD_API_PATHS.sessionCode, (c) => {
    const code = handoff.issue();
    const body: SessionCodeResponse = {
      code,
      path: `${AUTH_PATHS.handoff}?code=${encodeURIComponent(code)}`,
      expiresInSeconds: HANDOFF_CODE_TTL_SECONDS,
    };
    c.header('cache-control', 'no-store');
    return c.json(body);
  });

  // ---- Live events

  app.get(DASHBOARD_API_PATHS.events, (c) => {
    c.header('cache-control', 'no-store');
    // A browser's stream ends when its session is signed out; its reconnect then gets 401.
    const session = sessionOf(c)?.id;
    return streamSSE(c, async (stream) => {
      const send = (event: GatewayEvent) =>
        void stream.writeSSE({ event: event.type, data: JSON.stringify(event.data) }).catch(() => {});
      // A reconnecting page is correct at once: gateway status and every server's status.
      await stream.writeSSE({
        event: 'snapshot',
        data: JSON.stringify({ status: services.status(), servers: manager.summaries() }),
      });
      events.on('event', send);
      const heartbeat = setInterval(
        () => void stream.write(': heartbeat\n\n').catch(() => {}),
        services.heartbeatMs,
      );
      const signedOut = (change: { removed: string[] }) => {
        if (session !== undefined && change.removed.includes(session)) endStream();
      };
      let endStream = () => {};
      await new Promise<void>((resolve) => {
        endStream = resolve;
        stream.onAbort(resolve);
        if (closing.aborted) resolve();
        closing.addEventListener('abort', () => resolve(), { once: true });
        services.sessions.on('changed', signedOut);
      });
      services.sessions.off('changed', signedOut);
      clearInterval(heartbeat);
      events.off('event', send);
    });
  });

  // ---- Connection test (nothing is saved)

  app.post(DASHBOARD_API_PATHS.connectionTest, async (c) => {
    const body = await readJson(c);
    const result = validateConfig({ servers: [body] });
    if (!result.ok) {
      throw new InvalidRequestError(
        'The server entry is invalid.',
        result.problems.map((problem) => problem.replace(/^servers\[0\]\.?/, '') || problem),
      );
    }
    const entry = result.config.servers[0]!;
    const outcome = await manager.testConnection(entry);
    // The name only: never the entry's values.
    logger.info({ server: entry.name, ok: outcome.ok, durationMs: outcome.durationMs }, 'Connection test');
    return c.json(outcome);
  });

  // ---- Move a plain env or header value into Credential Manager

  app.post(DASHBOARD_API_PATHS.moveToSecret(':name'), async (c) => {
    const name = c.req.param('name') ?? '';
    const request = MoveToSecretRequestSchema.safeParse(await readJson(c));
    if (!request.success) {
      throw new InvalidRequestError(
        'The body must be { "location": "env" | "header", "key": …, "secretName": …, "replace"?: true }.',
      );
    }
    const { location, key, secretName, replace } = request.data;
    checkSecretName(secretName);
    const stored = config.config.servers.find((server) => server.name === name);
    if (!stored) throw new NotFoundError(`No server named "${name}".`);
    const map =
      (location === 'env'
        ? (stored as { env?: Record<string, string> }).env
        : (stored as { headers?: Record<string, string> }).headers) ?? {};
    const raw = map[key];
    if (raw === undefined)
      throw new NotFoundError(
        `Server "${name}" has no ${location === 'env' ? 'env variable' : 'header'} "${key}".`,
      );
    if (parseSecretRef(raw, location).kind === 'secret') {
      throw new ConflictError(`"${key}" already refers to a secret.`, 'conflict');
    }
    // Headers keep their scheme in config (D-031): "Bearer secret:<name>".
    const { scheme, token } = location === 'header' ? splitScheme(raw) : { scheme: undefined, token: raw };
    const reference = `${scheme ? `${scheme} ` : ''}secret:${secretName}`;
    const existed = (await secrets.get(secretName)) !== undefined;
    if (existed && replace !== true) {
      throw new ConflictError(
        `A secret named "${secretName}" already exists. Choose another name, or replace it.`,
        'exists',
      );
    }
    checkSecretValue(token);
    await secrets.set(secretName, token);
    try {
      await config.update((draft) => {
        const entry = draft.servers.find((server) => server.name === name) as unknown as Record<
          string,
          Record<string, string>
        >;
        entry[location === 'env' ? 'env' : 'headers']![key] = reference;
      });
    } catch (error) {
      // Keep Credential Manager and config in step: drop a secret this request created.
      if (!existed) await secrets.delete(secretName).catch(() => {});
      throw error;
    }
    logger.info({ server: name, location, key, secret: secretName }, 'Value moved to a secret');
    events.secretsChanged(await secrets.listNames());
    return c.json({
      server: manager.summary(name),
      reference,
      secret: secretName,
    } satisfies MoveToSecretResponse);
  });

  // ---- Settings

  app.get(DASHBOARD_API_PATHS.settings, (c) =>
    c.json({ settings: config.config.settings } satisfies SettingsResponse),
  );

  app.patch(DASHBOARD_API_PATHS.settings, async (c) => {
    const patch = await readJson(c);
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new InvalidRequestError('The body must be an object of settings to change.');
    }
    const previousPort = config.config.settings.port;
    const updated = await config.update((draft) => {
      // Unknown keys already in the file are kept; `null` removes an optional setting.
      const merged: Record<string, unknown> = { ...(draft.settings as unknown as Record<string, unknown>) };
      for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
        if (value === null) delete merged[key];
        else if (key === 'metaDescriptions') mergeTexts(merged, value);
        else merged[key] = value;
      }
      draft.settings = merged as unknown as typeof draft.settings;
    });
    const restartRequired = updated.settings.port !== previousPort;
    const notes = restartRequired
      ? [
          `The port change is saved. MCPier keeps listening on ${services.port} until it restarts ` +
            '(mcpier stop, then mcpier start); then update your clients with mcpier connect.',
        ]
      : [];
    return c.json({ settings: updated.settings, restartRequired, notes } satisfies SettingsUpdateResponse);
  });

  // ---- Autostart (read-only: the CLI changes it)

  app.get(AUTOSTART_API_PATH, async (c) =>
    c.json({ status: await services.autostart(), commands: AUTOSTART_COMMANDS } satisfies AutostartResponse),
  );

  // ---- The update notice (D-091): the gateway asks npm; the dashboard only reads the result.

  app.get(UPDATE_PATHS.status, (c) => c.json(services.updates.status() satisfies UpdateStatus));

  app.post(UPDATE_PATHS.check, async (c) => {
    const current = services.updates.status();
    if (!current.enabled) {
      throw new ConflictError(
        current.note ?? 'Update checks are off. Turn them on in Settings (updateCheck) to check now.',
        'conflict',
      );
    }
    return c.json((await services.updates.check('manual')) satisfies UpdateStatus);
  });

  app.post(UPDATE_PATHS.dismiss, async (c) => {
    const body = (await readJson(c)) as { version?: unknown };
    if (typeof body?.version !== 'string' || body.version.length === 0 || body.version.length > 64) {
      throw new InvalidRequestError('The body must be { "version": "<the version to dismiss>" }.');
    }
    return c.json(services.updates.dismiss(body.version) satisfies UpdateStatus);
  });

  // Installs the version MCPier found, and no other, then restarts (change 049). Answers at once: how it
  // goes is in the status and its event.
  app.post(UPDATE_PATHS.install, async (c) => {
    const body = (await readJson(c)) as { version?: unknown };
    const current = services.updates.status();
    if (typeof body?.version !== 'string' || body.version.length === 0) {
      throw new InvalidRequestError('The body must be { "version": "<the version to install>" }.');
    }
    if (!current.available || body.version !== current.latest) {
      throw new ConflictError(
        current.available
          ? `MCPier found version ${current.latest}. Look at it again before you update.`
          : 'There is no newer version of MCPier.',
        'conflict',
      );
    }
    services.selfUpdate.start(body.version);
    return c.json(services.updates.status() satisfies UpdateStatus, 202);
  });

  // ---- Connect snippets

  app.get(DASHBOARD_API_PATHS.connect, (c) => {
    const { system } = getPlatform();
    const placeholder = services.launch === undefined;
    const paths = services.launch ?? PLACEHOLDER_PATHS;
    // `?profile=<name>`: every snippet points at that profile (decision 14).
    const requested = c.req.query('profile');
    const profile = requested && requested !== DEFAULT_PROFILE ? requested : undefined;
    if (profile && !config.profile(profile)) throw new NotFoundError(`No profile named "${profile}".`);
    const body: ConnectResponse = {
      url: mcpEndpointUrl(services.port, profile),
      ...(profile ? { profile } : {}),
      port: services.port,
      placeholder,
      ...(placeholder
        ? {
            note:
              `This gateway was not started by the mcpier command, so the ${SYSTEM_WORDS[system].node} and script paths ` +
              'below are placeholders. Run "mcpier connect <client>" for the real ones.',
          }
        : {}),
      installMode: services.install.mode,
      // npx runs from a temporary cache: its snippets use npx, and the page suggests installing.
      ...(services.install.mode === 'npx'
        ? {
            hint: `MCPier is running through npx. Install it globally for a stable command: npm install -g ${PACKAGE_NAME}`,
          }
        : {}),
      clients: connectSnippets({
        system,
        nodePath: paths.nodePath,
        cliEntry: paths.cliEntry,
        port: services.port,
        ...withBridge(bridgeOverrides(process.env, dirname(services.logsDir), services.port)),
        ...(profile ? { profile } : {}),
        ...(services.install.mode === 'npx' ? { launcher: mcpierCommand(services.install) } : {}),
      }),
    };
    return c.json(body);
  });
}

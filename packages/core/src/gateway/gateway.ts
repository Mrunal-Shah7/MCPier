import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createAdaptorServer } from '@hono/node-server';
import {
  PACKAGE_NAME,
  accountConnectionName,
  DEFAULT_ACCOUNT,
  accountAuth,
  findAccount,
  AUTH_PATHS,
  connectSnippet,
  EVENT_HEARTBEAT_MS,
  mcpierCommand,
  type StatusResponse,
  bridgeOverrides,
  withBridge,
} from '@mcpier/shared';
import { SignInLinks } from '../oauth/sign-in-links.js';
import { ClientService } from '../clients/service.js';
import { join } from 'node:path';
import { buildChildEnv } from '../platform/env.js';
import { findCommand } from '../find-command.js';
import { RegistryClient } from '../registry/client.js';
import type { CommandFor } from '../registry/mapping.js';
import { RegistryService } from '../registry/service.js';
import { RegistryIcons } from '../registry/icons.js';
import { BackupService } from '../backup/service.js';
import { createClientImporter } from '../clients/import.js';
import { AdminClient, gatewayUrl, probeHealth } from '../admin-client.js';
import { readAdminToken, readStateKey } from '../admin-token.js';
import { readAutostartStatus } from '../autostart.js';
import { ConfigService } from '../config-service.js';
import { ConfigError } from '../config-store.js';
import { ensureDataDir } from '../data-dir.js';
import { createGatewayLogger, type GatewayLogger, type Logger } from '../logger.js';
import { ServerManager } from '../manager/manager.js';
import { GitHubSkills, type GitHubOptions } from '../skills/github.js';
import { OwnSkills } from '../skills/own.js';
import { SkillService } from '../skills/service.js';
import { createMetaService, type MetaService } from '../meta/service.js';
import type { ManagerTiming } from '../manager/runtime.js';
import { OAuthService } from '../oauth/service.js';
import { OAuthStore } from '../oauth/store.js';
import { openGatewayStore, type CallLog, type DatabaseOpener } from '../store/index.js';
import type { ChildGuard, Platform, SecretStore } from '../platform/index.js';
import { readPidFile, removePidFile, writePidFile } from '../pid-file.js';
import { effectivePort, PORT_ENV } from '../port.js';
import { defaultWebRoot, projectVersion } from '../version.js';
import { installInfo } from '../install.js';
import {
  defaultUpdateFetcher,
  UpdateChecker,
  type UpdateCheckerOptions,
  type UpdateFetcher,
} from '../update.js';
import { NPM_REGISTRY_ENV, nodeRunner, SelfUpdate, type SelfUpdateOptions } from '../self-update.js';
import { FORBIDDEN_HOME_ENV } from '../data-dir.js';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { GatewayEventHub } from './events.js';
import { HandoffCodes } from './handoff.js';
import type { SandboxOptions } from '../code/sandbox.js';
import { BrowserSessions } from '../sessions.js';
import { IconFetcher, type IconFetch } from '../icons/fetcher.js';
import { IconService } from '../icons/service.js';
import { McpEndpoint, type SessionLimits } from './mcp-endpoint.js';

/** Test-only: the fixture registry a gateway under the test guard reads (manual runs in .dev-home). */
export const REGISTRY_URL_ENV = 'MCPIER_TEST_REGISTRY_URL';
/** Test-only: the stand-in for GitHub (`<url>/api` and `<url>/raw`) of a gateway under the test guard. */
export const GITHUB_URL_ENV = 'MCPIER_TEST_GITHUB_URL';

/** The only address the gateway ever binds to. */
export const BIND_ADDRESS = '127.0.0.1';

export interface GatewayOptions {
  dataDir: string;
  /** Tests point the skills from GitHub at a stand-in. */
  github?: Partial<GitHubOptions>;
  platform: Platform;
  /** Source of `MCPIER_PORT`. Defaults to `process.env`. */
  env?: NodeJS.ProcessEnv;
  /** Folder with the built dashboard. Defaults to `apps/web/dist` in the repository. */
  webRoot?: string;
  /** Mirror log lines to stdout (foreground mode). */
  consoleLog?: boolean;
  /** How long in-flight requests get to finish on shutdown. Default 5 seconds. */
  shutdownGraceMs?: number;
  /** Secret store. Defaults to the platform's (Credential Manager); tests pass a fake. */
  secrets?: SecretStore;
  /** Lifecycle thresholds (tests shorten them). */
  timing?: Partial<ManagerTiming>;
  /**
   * Start the child guard, so server processes cannot outlive a gateway killed by force.
   * On for the real gateway process; off for most in-process tests.
   */
  childGuard?: boolean;
  /** Debounce for config.json hand edits. Default 250 ms. */
  configDebounceMs?: number;
  /** Legacy /mcp session limits (tests shorten them). */
  sessionLimits?: Partial<SessionLimits>;
  /**
   * The CLI entry script that started this gateway (`node <cliEntry> run-gateway`). The
   * dashboard's connect snippets use it; without it they show placeholder paths.
   */
  cliEntry?: string;
  /** Event-stream heartbeat interval. Default 25 seconds. */
  eventHeartbeatMs?: number;
  /** Clock for hand-off code and pending sign-in expiry (tests). */
  now?: () => number;
  /** OAuth tuning (tests): when a refresh is due before expiry. */
  oauth?: { refreshMarginMs?: number };
  /** Call log tuning (tests): flush and sweep intervals, a failing database opener. */
  callLog?: { flushIntervalMs?: number; sweepIntervalMs?: number; opener?: DatabaseOpener };
  /**
   * Icon fetching (tests only): a fake network, shorter timeouts, and plain `http` to loopback
   * fixture hosts. The real gateway process never sets any of these.
   */
  icons?: { fetchFn?: IconFetch; allowLoopbackHttp?: boolean; timeoutMs?: number };
  /**
   * The daily update check (D-091). `true` for the real gateway process (it never reaches the
   * registry under the test guard); an object for tests (a fixture registry, a clock); absent: no
   * check is ever made (in-process gateways).
   */
  updates?: boolean | Pick<UpdateCheckerOptions, 'fetcher' | 'registryUrl' | 'now' | 'timers'>;
  /** Tests: a stand-in for npm and for the helper that restarts MCPier. */
  selfUpdate?: Partial<SelfUpdateOptions>;
  /** The code-mode sandbox's limits (tests shorten the time limit and the queue). */
  codeMode?: SandboxOptions;
  /**
   * Client config files (Sprint 10): where the client folders are (tests pass a stand-in through
   * MCPIER_TEST_CLIENT_ROOT; default: this process's environment), and a test-only fault hook.
   */
  clients?: { env?: NodeJS.ProcessEnv; faults?: { afterWrite?: (file: string) => void } };
  /**
   * The MCP registry (tests: a fixture host, a fetcher, a clock, and what a package runs). The real
   * gateway reads the official registry; under the test guard only `MCPIER_TEST_REGISTRY_URL`.
   */
  registry?: { url?: string; fetcher?: UpdateFetcher; now?: () => number; commandFor?: CommandFor };
}

export interface RunningGateway {
  readonly port: number;
  readonly url: string;
  readonly pid: number;
  readonly dataDir: string;
  readonly startedAt: Date;
  /** Every route the app registered (method and path pattern), for the security review test. */
  readonly routes: readonly { method: string; path: string }[];
  readonly logger: Logger;
  readonly manager: ServerManager;
  readonly config: ConfigService;
  readonly secrets: SecretStore;
  /** The meta-tools' index, validator, signer and recorder. */
  readonly meta: MetaService;
  /** Skills and instructions of the servers. */
  readonly skills: SkillService;
  /** The client endpoint (/mcp). */
  readonly mcp: McpEndpoint;
  /** The dashboard's live events. */
  readonly events: GatewayEventHub;
  /** One-time sign-in codes. */
  readonly handoff: HandoffCodes;
  /** Browser sign-in sessions (sessions.json). */
  readonly sessions: BrowserSessions;
  /** OAuth sign-in for remote servers. */
  readonly oauth: OAuthService;
  /** The call and search log (absent when `mcpier.db` could not be used). */
  readonly callLog: CallLog | undefined;
  /** Server logos: discovery, the cache and the files the icon route serves. */
  readonly icons: IconService;
  /** The daily update check. */
  readonly updates: UpdateChecker;
  /** Apply to client, Import, Undo and Restore. */
  readonly clients: ClientService;
  /** The MCP registry and pinned updates of registry servers. */
  readonly registry: RegistryService;
  /** The address the server is bound to. */
  address(): AddressInfo;
  /** Stops the gateway cleanly: every server first, then the HTTP server. Safe to call twice. */
  stop(reason?: string): Promise<void>;
  /** Resolves once the gateway has stopped, whatever stopped it. */
  readonly stopped: Promise<void>;
}

/** Why the gateway refused to start. `message` is meant for the user, as is. */
export class GatewayStartError extends Error {
  constructor(
    message: string,
    readonly code: 'already_running' | 'port_in_use' | 'invalid_config' | 'other',
    readonly pid?: number,
  ) {
    super(message);
    this.name = 'GatewayStartError';
  }
}

function listen(server: Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => {
      server.removeListener('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, BIND_ADDRESS);
  });
}

/** Explains who holds the port: this data directory's gateway, another MCPier, or something else. */
async function describePortConflict(
  port: number,
  tokenFile: string,
  configFile: string,
): Promise<GatewayStartError> {
  const probe = await probeHealth(port);
  if (probe.kind === 'mcpier') {
    try {
      const status = await new AdminClient(port, readAdminToken(tokenFile)).status();
      return new GatewayStartError(
        `MCPier is already running (pid ${status.pid}) on ${gatewayUrl(port)}.`,
        'already_running',
        status.pid,
      );
    } catch {
      return new GatewayStartError(
        `Another MCPier gateway (using a different data directory) is already running on port ${port}.`,
        'already_running',
      );
    }
  }
  return new GatewayStartError(
    `Port ${port} on ${BIND_ADDRESS} is already in use by another program. ` +
      `Change "settings.port" in ${configFile}, or set the ${PORT_ENV} environment variable.`,
    'port_in_use',
  );
}

/**
 * Starts the gateway: first-run setup, config, single-instance check, the HTTP server on
 * 127.0.0.1, then every enabled server (in the background; none can block the gateway).
 * Throws `GatewayStartError` (already logged) when it refuses to start.
 */
export async function startGateway(options: GatewayOptions): Promise<RunningGateway> {
  const { paths } = await ensureDataDir(options.dataDir, options.platform);
  // The log exists before anything can fail, so a failed background start can be explained
  // from the log alone.
  const log: GatewayLogger = createGatewayLogger({ file: paths.gatewayLog, console: options.consoleLog });
  const { logger } = log;

  const refuse = (error: GatewayStartError): never => {
    logger.error({ reason: error.code }, `Gateway not started: ${error.message}`);
    log.close();
    throw error;
  };

  try {
    const configService = await ConfigService.load(paths.config, logger, options.configDebounceMs).catch(
      (error: unknown) => {
        if (error instanceof ConfigError) refuse(new GatewayStartError(error.message, 'invalid_config'));
        throw error;
      },
    );
    const port = effectivePort(configService.config, options.env ?? process.env);
    const token = readAdminToken(paths.adminToken);
    const version = projectVersion();
    // Without a CLI entry (in-process gateways) the mode still comes from where this code runs.
    const install = installInfo(options.cliEntry ?? fileURLToPath(import.meta.url), { version });

    // Single instance per data directory.
    const recorded = readPidFile(paths.pidFile);
    if (recorded) {
      const answering =
        options.platform.processes.isAlive(recorded.pid) &&
        (await probeHealth(recorded.port)).kind === 'mcpier';
      if (answering) {
        refuse(
          new GatewayStartError(
            `MCPier is already running (pid ${recorded.pid}) on ${gatewayUrl(recorded.port)}.`,
            'already_running',
            recorded.pid,
          ),
        );
      }
      logger.warn({ stalePid: recorded.pid }, 'Replacing stale pid file');
    }

    const secrets = options.secrets ?? options.platform.secretsFor(paths.dir);
    // The store key is read from the internal store on first use only, so a gateway that has
    // no OAuth server never touches it.
    const oauth = new OAuthService({
      store: new OAuthStore(paths.oauthDir, secrets.internal(), logger),
      secrets,
      logger,
      port,
      config: () => configService.config,
      ...(options.now ? { now: options.now } : {}),
      ...(options.oauth?.refreshMarginMs !== undefined
        ? { refreshMarginMs: options.oauth.refreshMarginMs }
        : {}),
    });
    await oauth
      .reconcile(configService.config)
      .catch((error: unknown) =>
        logger.warn({ err: { message: (error as Error).message } }, 'Could not tidy the OAuth records'),
      );
    // Calls, searches and the tool cache. Without a usable database, the gateway log records
    // calls and searches instead, and the gateway runs on.
    const store = openGatewayStore({
      file: paths.db,
      logger,
      settings: () => configService.config.settings,
      ...(options.now ? { now: options.now } : {}),
      ...options.callLog,
    });
    const guard: ChildGuard | undefined = options.childGuard
      ? await options.platform.processes.startChildGuard()
      : undefined;
    const manager = new ServerManager({
      platform: options.platform,
      secrets,
      logsDir: paths.logsDir,
      logger,
      timing: options.timing,
      guard,
      oauth,
      ...(store.toolCache ? { toolCache: store.toolCache } : {}),
      ...(store.toolChanges ? { toolChanges: store.toolChanges } : {}),
    });

    // Skills from GitHub: under the test guard only from the stand-in, and without one from nowhere.
    const standIn = process.env[GITHUB_URL_ENV]?.trim() || 'http://127.0.0.1:9';
    const ownSkills = await OwnSkills.load({
      config: configService,
      dir: paths.skillsDir,
      stateFile: paths.skillsCheckFile,
      security: options.platform.files,
      github: new GitHubSkills({
        version,
        logger,
        ...(process.env[FORBIDDEN_HOME_ENV] ? { apiUrl: `${standIn}/api`, rawUrl: `${standIn}/raw` } : {}),
        ...options.github,
      }),
      logger,
      ...(options.now ? { now: options.now } : {}),
    });
    const skills = new SkillService({
      manager,
      own: ownSkills,
      config: () => configService.config,
      profiles: (name) => configService.profile(name),
      ...(store.skillStore ? { store: store.skillStore } : {}),
    });
    manager.setSkills(skills);

    // In-chat sign-in: links the model hands to the user, for connections that use OAuth only.
    const signInLinks = new SignInLinks(options.now);
    const signInLink = (server: string, account: string = DEFAULT_ACCOUNT): string | undefined => {
      if (!manager.has(server)) return undefined;
      const entry = manager.entry(server);
      if (account !== DEFAULT_ACCOUNT && !findAccount(entry, account)) return undefined;
      // Change 022: an account may sign in with OAuth on a header server, or with headers on an OAuth one.
      if (accountAuth(entry, account) !== 'oauth') return undefined;
      // An account signs in on its own: the link names its connection (`server@account`).
      const code = signInLinks.issue(accountConnectionName(server, account));
      return `http://127.0.0.1:${port}${AUTH_PATHS.connect}?${new URLSearchParams({ code })}`;
    };
    const meta = createMetaService({
      skills,
      signInLink,
      port,
      manager,
      settings: () => configService.config.settings,
      logger,
      stateKey: readStateKey(paths.stateKey),
      recorder: store.recorder,
      profiles: (name) => configService.profile(name),
      ...(options.codeMode ? { sandbox: options.codeMode } : {}),
    });
    const mcp = new McpEndpoint({
      meta,
      version,
      logger,
      limits: options.sessionLimits,
      profileExists: (name) => configService.profile(name) !== undefined,
    });
    const events = new GatewayEventHub(manager, configService, oauth, store.callLog);
    ownSkills.onChange = () => events.ownSkillsChanged(ownSkills.info().skills.map(({ name }) => name));
    meta.approvals?.on('changed', (pending) => events.approvalsChanged(pending));
    const handoff = new HandoffCodes(options.now);
    // Browser sessions survive restarts; expired ones are dropped here and once a day.
    const sessions = new BrowserSessions({
      file: paths.sessionsFile,
      files: options.platform.files,
      logger,
      ...(options.now ? { now: options.now } : {}),
    });
    sessions.on('changed', (change) => events.sessionsChanged(change.ids, change.removed));

    // Server logos, fetched in the background: never with the server's headers or tokens.
    const iconFetcher = new IconFetcher({ userAgent: `MCPier/${version}`, ...options.icons });
    const icons = new IconService({
      dir: paths.iconsDir,
      fetcher: iconFetcher,
      logger,
      ...(options.now ? { now: options.now } : {}),
    });
    manager.setIconInfo((name) => icons.info(name));
    icons.on('changed', (name) => events.iconChanged(name));
    manager.on('status', (name, info) => {
      if (!manager.has(name)) return;
      const entry = manager.entry(name);
      if (info.state === 'ready') void icons.consider(entry, manager.serverInfo(name), 'ready');
      else if (info.state === 'needs_auth' || info.state === 'error')
        void icons.consider(entry, undefined, 'not_ready');
    });

    // Opt-in: only the real process (`true`) or a test with a fixture registry ever asks npm.
    const updateTuning = typeof options.updates === 'object' ? options.updates : {};
    const testRegistry = process.env[FORBIDDEN_HOME_ENV] ? process.env[NPM_REGISTRY_ENV] : undefined;
    const selfUpdate = new SelfUpdate({
      install,
      resultFile: paths.updateResultFile,
      logger,
      run: nodeRunner(install.nodePath, paths.dir, process.env),
      startHelper: (command, args) =>
        options.platform.processes.startHelper({
          command,
          args,
          cwd: paths.dir,
          // The resolved folder: a relative one would be resolved again from `cwd`.
          env: process.env.MCPIER_HOME?.trim() ? { ...process.env, MCPIER_HOME: paths.dir } : process.env,
        }),
      ...(options.cliEntry ? {} : { unavailable: 'This gateway was not started by the mcpier command.' }),
      // The terminal, container or supervisor that runs it would lose it, or start it at the same time.
      ...(options.consoleLog && !options.platform.processes.inService()
        ? { unavailable: 'MCPier runs in the foreground: whatever started it has to restart it.' }
        : {}),
      ...options.selfUpdate,
    });
    const updates = new UpdateChecker({
      file: paths.updateFile,
      version,
      mode: install.mode,
      enabled: () => configService.config.settings.updateCheck !== false,
      logger,
      install: () => selfUpdate.status(),
      ...(testRegistry ? { registryUrl: `${testRegistry.replace(/\/+$/, '')}/${PACKAGE_NAME}` } : {}),
      ...updateTuning,
      ...(options.updates === undefined || options.updates === false
        ? {
            unavailable:
              'This gateway does not check for updates (it was not started by the mcpier command).',
          }
        : options.updates === true && process.env[FORBIDDEN_HOME_ENV] && !testRegistry
          ? { unavailable: 'Update checks are off under the test guard.' }
          : {}),
    });
    updates.on('changed', (update) => events.updateStatus(update));
    selfUpdate.on('changed', () => events.updateStatus(updates.status()));

    // Apply to client (Sprint 10): MCPier's entries come from the snippet generator, with this
    // gateway's port and install. A stdio bridge entry needs the real paths, which only a gateway
    // started by the mcpier command knows.
    const clients = new ClientService({
      dataDir: paths.dir,
      env: options.clients?.env ?? process.env,
      files: options.platform.files,
      logger,
      ...(options.now ? { now: options.now } : {}),
      ...(options.clients?.faults ? { faults: options.clients.faults } : {}),
      port,
      profiles: () => configService.profiles.map((profile) => profile.name),
      expected: (client, profile) => {
        const npx = install.mode === 'npx';
        const snippet = connectSnippet(client, {
          nodePath: process.execPath,
          cliEntry: install.entry,
          port,
          ...withBridge(bridgeOverrides(process.env, paths.dir, port)),
          profile,
          ...(npx ? { launcher: mcpierCommand(install) } : {}),
        });
        if (snippet.transport === 'stdio' && !options.cliEntry && !npx) {
          return 'This gateway was not started by the mcpier command, so it does not know the paths the stdio bridge needs. Start it with: mcpier start';
        }
        return snippet.entry!;
      },
      importer: createClientImporter({
        config: configService,
        secrets,
        logger,
        secretsChanged: (names) => events.secretsChanged(names),
      }),
    });
    clients.onChange = (change) => events.clientsChanged([change.client], [change.id]);

    // The MCP registry (Sprint 10). Under the test guard, only a fixture host is ever asked.
    const guarded = Boolean(process.env[FORBIDDEN_HOME_ENV]);
    const registryUrl = options.registry?.url ?? (guarded ? process.env[REGISTRY_URL_ENV] : undefined);
    const registryReachable =
      !guarded || registryUrl !== undefined || options.registry?.fetcher !== undefined;
    const registry = new RegistryService({
      client: new RegistryClient({
        version,
        logger,
        ...(registryUrl ? { baseUrl: registryUrl } : {}),
        ...(options.registry?.now ? { now: options.registry.now } : {}),
        fetcher:
          options.registry?.fetcher ??
          (registryReachable
            ? defaultUpdateFetcher
            : async () => {
                throw new Error('the MCP registry is not reached under the test guard');
              }),
      }),
      config: configService,
      logger,
      stateFile: join(paths.dir, 'registry-check.json'),
      runtime: (command) =>
        findCommand(command, buildChildEnv(process.env, configService.config.settings.extraPath, {})),
      // The same rule as MCPier's own update check: the setting, and only where checks may run.
      enabled: () =>
        configService.config.settings.updateCheck !== false &&
        (options.registry !== undefined ||
          (options.updates === true && !guarded) ||
          registryUrl !== undefined),
      ...(options.registry?.now ? { now: options.registry.now } : {}),
      ...(options.registry?.commandFor ? { commandFor: options.registry.commandFor } : {}),
      icons: new RegistryIcons({
        fetcher: iconFetcher,
        logger,
        ...(options.now ? { now: options.now } : {}),
      }),
    });
    registry.on('changed', (names) => events.registryUpdates(names));

    const backup = new BackupService({
      ownSkills,
      config: configService,
      secrets,
      logger,
      version,
      restartReferencing: (secret) => manager.restartReferencing(secret),
      findCommand: (command, extraPath, env) =>
        findCommand(command, buildChildEnv(process.env, extraPath, env)),
    });

    const startedAt = new Date();
    let stopPromise: Promise<void> | undefined;
    let resolveStopped!: () => void;
    const stopped = new Promise<void>((resolve) => (resolveStopped = resolve));
    /** Aborted when shutdown begins, so long-lived responses (log streams) end at once. */
    const closing = new AbortController();

    const status = (): StatusResponse => {
      const config = configService.config;
      const problem = configService.problem;
      const warnings = configService.warnings;
      return {
        version,
        pid: process.pid,
        startedAt: startedAt.toISOString(),
        uptimeSeconds: Math.round((Date.now() - startedAt.getTime()) / 1000),
        port,
        dataDir: paths.dir,
        system: options.platform.system,
        servers: {
          configured: config.servers.length,
          enabled: config.servers.filter((server) => server.enabled).length,
          byStatus: manager.statusCounts(),
        },
        ...(problem ? { configProblem: problem } : {}),
        ...(warnings ? { configWarnings: warnings } : {}),
        install: {
          mode: install.mode,
          root: install.root,
          ...(options.cliEntry ? { entry: install.entry } : {}),
        },
        callLog: store.state,
      };
    };

    const app = createApp({
      port,
      version,
      token,
      webRoot: options.webRoot ?? defaultWebRoot(),
      logger,
      status,
      requestShutdown: () => void gateway.stop('admin API request'),
      services: {
        manager,
        config: configService,
        secrets,
        logsDir: paths.logsDir,
        closing: closing.signal,
        meta,
        events,
        handoff,
        signInLinks,
        oauth,
        icons,
        updates,
        selfUpdate,
        sessions,
        clients,
        registry,
        backup,
        ownSkills,
        ...(store.callLog ? { callLog: store.callLog } : {}),
        heartbeatMs: options.eventHeartbeatMs ?? EVENT_HEARTBEAT_MS,
        autostart: () => readAutostartStatus(options.platform.autostart, undefined, options.platform.service),
        port,
        status,
        ...(options.cliEntry ? { launch: { nodePath: process.execPath, cliEntry: install.entry } } : {}),
        install,
      },
      mcp,
    });
    const server = createAdaptorServer({ fetch: app.fetch }) as Server;

    try {
      await listen(server, port);
    } catch (error) {
      await guard?.release();
      await store.close();
      if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
        refuse(await describePortConflict(port, paths.adminToken, paths.config));
      }
      throw error;
    }

    writePidFile(paths.pidFile, { pid: process.pid, port, startedAt: startedAt.toISOString() });
    logger.info({ version, port, dataDir: paths.dir }, 'Gateway started');

    let retentionDays = configService.config.settings.logRetentionDays;
    let iconFields = new Map(configService.config.servers.map((entry) => [entry.name, entry.icon]));
    let profilesSeen = JSON.stringify(configService.profiles);
    let updateSetting = configService.config.settings.updateCheck;
    configService.on('applied', (config) => {
      // A profile that is gone (deleted through MCPier or by hand) ends its sessions; any other
      // profile change applies at the next request without ending anything.
      const before = JSON.parse(profilesSeen) as { name: string }[];
      const now = configService.profiles.map((profile) => profile.name);
      const removed = before.map((profile) => profile.name).filter((name) => !now.includes(name));
      for (const name of removed) void mcp.endProfile(name);
      const seen = JSON.stringify(configService.profiles);
      if (seen !== profilesSeen) events.profilesChanged(now, removed);
      profilesSeen = seen;
      if (config.settings.updateCheck !== updateSetting) {
        updateSetting = config.settings.updateCheck;
        updates.settingsChanged();
      }
      // A removed server's icons go; a changed `icon` field is fetched again at once.
      const next = new Map(config.servers.map((entry) => [entry.name, entry.icon]));
      for (const name of iconFields.keys()) if (!next.has(name)) icons.remove(name);
      for (const entry of config.servers) {
        if (iconFields.has(entry.name) && iconFields.get(entry.name) !== entry.icon) {
          void icons.consider(entry, manager.serverInfo(entry.name), 'config');
        }
      }
      iconFields = next;
      // A changed retention applies at once (a lower one purges now).
      if (config.settings.logRetentionDays !== retentionDays) {
        retentionDays = config.settings.logRetentionDays;
        void store.callLog?.purge().catch(() => {});
      }
      // First, so a server restarted by this change never sees a record of its old URL.
      void oauth
        .reconcile(config)
        .catch((error: unknown) =>
          logger.warn({ err: { message: (error as Error).message } }, 'Could not tidy the OAuth records'),
        );
      manager.applyConfig(config);
      skills.settingsApplied();
      void ownSkills.settingsApplied();
      // Descriptions, disabled tools and search weights change without a tools event.
      meta.search.invalidate();
    });
    // Servers taken out of config.json while MCPier was off: one added again later starts afresh.
    store.toolChanges?.keepOnly(configService.config.servers.map((entry) => entry.name));
    manager.applyConfig(configService.config);
    configService.watch();
    store.callLog?.startSweeps();
    sessions.startSweeps();
    updates.start();
    // Always scheduled: each check does nothing while `updateCheck` is off, so turning it on later counts.
    registry.start();
    ownSkills.start(options.updates !== undefined && options.updates !== false);

    const gateway: RunningGateway = {
      port,
      url: gatewayUrl(port),
      pid: process.pid,
      dataDir: paths.dir,
      startedAt,
      routes: app.routes.map((route) => ({ method: route.method, path: route.path })),
      logger,
      manager,
      config: configService,
      secrets,
      meta,
      skills,
      mcp,
      events,
      handoff,
      sessions,
      oauth,
      callLog: store.callLog,
      icons,
      updates,
      clients,
      registry,
      stopped,
      address: () => server.address() as AddressInfo,
      stop(reason = 'requested') {
        stopPromise ??= (async () => {
          logger.info({ reason }, 'Gateway shutting down');
          closing.abort();
          const closed = new Promise<void>((resolve) => server.close(() => resolve()));
          server.closeIdleConnections();
          // Legacy event streams would otherwise hold the server open until the grace period.
          await mcp.close();
          meta.close();
          events.close();
          icons.close();
          updates.close();
          registry.close();
          ownSkills.stop();
          await sessions.close();
          const grace = setTimeout(() => server.closeAllConnections(), options.shutdownGraceMs ?? 5000);
          configService.close();
          await manager.stopAll();
          // Calls cut off by the shutdown are recorded too, then the database is closed.
          await store.close();
          await guard?.release();
          // Streams ended by `closing` (events, logs) leave keep-alive connections that went
          // idle after the first sweep; close those too instead of waiting for the grace timer.
          server.closeIdleConnections();
          await closed;
          clearTimeout(grace);
          removePidFile(paths.pidFile, process.pid);
          logger.info('Gateway stopped');
          log.close();
          resolveStopped();
        })();
        return stopPromise;
      },
    };
    return gateway;
  } catch (error) {
    if (!(error instanceof GatewayStartError)) {
      logger.error({ err: { message: (error as Error).message } }, 'Gateway failed to start');
      log.close();
    }
    throw error;
  }
}

import { EventEmitter } from 'node:events';
import { isDeepStrictEqual } from 'node:util';
import {
  appsEnabled,
  accountEntry,
  accountNames,
  DEFAULT_ACCOUNT,
  accountAuth,
  findAccount,
  parseConnectionName,
  referencedSecretNames,
  serverDefaultAccount,
  splitFullToolName,
  type AccountSummary,
  type McpierConfig,
  type ServerEntry,
  type ServerIconInfo,
  type ServerStatus,
  type ServerStatusInfo,
  type ServerSummary,
  type Settings,
  type ToolInfo,
  type ConnectionTestResponse,
} from '@mcpier/shared';
import type { Logger } from '../logger.js';
import type { OAuthService } from '../oauth/service.js';
import type { ToolCache } from '../store/tool-cache.js';
import type { ChildGuard, Platform, SecretStore } from '../platform/index.js';
import { MODERN_PROTOCOL_VERSION } from '../upstream/client.js';
import { ServerLog, serverLogPath, type ServerLogLine } from '../upstream/server-log.js';
import {
  isInputRequired,
  type CallOptions,
  type CallToolResult,
  type InputRequiredOutcome,
  type ResourceContents,
  type UpstreamServerInfo,
} from '../upstream/types.js';
import { catalogEntries } from './catalog.js';
import { ConnectionTests } from './connection-test.js';
import { ConflictError, NotFoundError } from './errors.js';
import { DEFAULT_TIMING, ServerRuntime, type ManagerTiming } from './runtime.js';

export interface ManagerEvents {
  status: [server: string, info: ServerStatusInfo];
  /** One of a server's other accounts changed status ("default" is the server's own `status`). */
  accountStatus: [server: string, account: string, info: ServerStatusInfo];
  tools: [server: string];
  log: [line: ServerLogLine];
  retry: [server: string, delayMs: number, attempt: number];
}

export interface ServerManagerOptions {
  platform: Platform;
  secrets: SecretStore;
  logsDir: string;
  logger: Logger;
  baseEnv?: NodeJS.ProcessEnv;
  timing?: Partial<ManagerTiming>;
  guard?: ChildGuard;
  /** OAuth sign-in for `auth: "oauth"` servers. */
  oauth?: OAuthService;
  /** Each server's last listed tools, kept between runs (`mcpier.db`). */
  toolCache?: ToolCache;
}

/** Fields whose change means the server has to reconnect. */
const CONNECTION_FIELDS = [
  'transport',
  'command',
  'args',
  'env',
  'url',
  'headers',
  'auth',
  'oauth',
  'protocol',
  'startupTimeoutMs',
] as const;

function connectionOf(entry: ServerEntry): Record<string, unknown> {
  const record = entry as unknown as Record<string, unknown>;
  return Object.fromEntries(CONNECTION_FIELDS.map((field) => [field, record[field]]));
}

/** What a call returns: a tool result, or the upstream asking for input first. */
export type CallOutcome =
  | { kind: 'result'; result: CallToolResult; durationMs: number }
  | { kind: 'input_required'; inputRequired: InputRequiredOutcome; durationMs: number };

/** Per-call options beyond the arguments (all optional). */
export type ManagerCallOptions = Omit<CallOptions, 'timeoutMs'> & {
  /** The server's account to call with (default: "default", the server's own credentials). */
  account?: string;
};

const STOPPED: ServerStatusInfo = { state: 'stopped', since: new Date(0).toISOString() };

/**
 * Owns one runtime per configured server, applies config to them as differences, and holds
 * the tool catalog. One server failing never blocks the others or the gateway.
 */
export class ServerManager extends EventEmitter<ManagerEvents> {
  private readonly runtimes = new Map<string, ServerRuntime>();
  /**
   * The other accounts' connections, by server then account. One is made the first time a call
   * uses that account, and lives until the account, or its server, is removed or disabled.
   */
  private readonly accountRuntimes = new Map<string, Map<string, ServerRuntime>>();
  private settings: Settings | undefined;
  private readonly timing: ManagerTiming;
  private readonly connectionTests: ConnectionTests;
  private iconInfo: ((name: string) => ServerIconInfo | undefined) | undefined;

  constructor(private readonly options: ServerManagerOptions) {
    super();
    this.timing = { ...DEFAULT_TIMING, ...options.timing };
    this.connectionTests = new ConnectionTests({
      platform: options.platform,
      secrets: options.secrets,
      baseEnv: options.baseEnv ?? process.env,
      settings: () => this.settings!,
      guard: options.guard,
      ...(options.oauth ? { oauth: options.oauth } : {}),
    });
    // A finished sign-in restarts the server; a sign-out, an expired sign-in or a step-up
    // moves it to needs_auth.
    options.oauth?.on('changed', (name, change) => {
      const { server, account } = parseConnectionName(name);
      const runtime =
        account === DEFAULT_ACCOUNT
          ? this.runtimes.get(server)
          : this.accountRuntimes.get(server)?.get(account);
      if (!runtime) return;
      void runtime
        .authChanged(change)
        .catch((error: unknown) =>
          this.options.logger.warn(
            { server: name, err: { message: (error as Error).message } },
            'Applying a sign-in change failed',
          ),
        );
    });
  }

  /** A connection for one of a server's other accounts: its own log, status and sign-in. */
  private createAccountRuntime(server: string, account: string, entry: ServerEntry): ServerRuntime {
    const log = new ServerLog(entry.name, serverLogPath(this.options.logsDir, entry.name), (line) =>
      this.emit('log', line),
    );
    const runtime = new ServerRuntime(entry, log, {
      platform: this.options.platform,
      secrets: this.options.secrets,
      baseEnv: this.options.baseEnv ?? process.env,
      settings: () => this.settings!,
      timing: this.timing,
      logger: this.options.logger,
      guard: this.options.guard,
      ...(this.options.oauth ? { oauth: this.options.oauth } : {}),
    });
    runtime.on('status', (info) => this.emit('accountStatus', server, account, info));
    return runtime;
  }

  private createRuntime(entry: ServerEntry): ServerRuntime {
    const log = new ServerLog(entry.name, serverLogPath(this.options.logsDir, entry.name), (line) =>
      this.emit('log', line),
    );
    const runtime = new ServerRuntime(entry, log, {
      platform: this.options.platform,
      secrets: this.options.secrets,
      baseEnv: this.options.baseEnv ?? process.env,
      settings: () => this.settings!,
      timing: this.timing,
      logger: this.options.logger,
      guard: this.options.guard,
      ...(this.options.oauth ? { oauth: this.options.oauth } : {}),
    });
    runtime.on('status', (info) => this.emit('status', entry.name, info));
    runtime.on('tools', () => {
      // Only a successful listing emits `tools`: keep it for the next run.
      this.options.toolCache?.save(entry.name, runtime.tools);
      this.emit('tools', entry.name);
    });
    runtime.on('retry', (delayMs, attempt) => this.emit('retry', entry.name, delayMs, attempt));
    return runtime;
  }

  /**
   * Applies a config as a difference from the current one: new servers start, removed ones
   * stop, changed connection fields restart only that server, `enabled` starts or stops it,
   * and description / timeoutMs / disabledTools apply without a restart. A changed
   * `extraPath` restarts stdio servers. A changed cards setting restarts each ready server on an
   * older connection, which hears capabilities only when it connects (TR-040). Starts are not
   * awaited (use `settled`).
   */
  applyConfig(config: McpierConfig): void {
    const previousSettings = this.settings;
    this.settings = config.settings;
    const extraPathChanged =
      previousSettings !== undefined &&
      !isDeepStrictEqual(previousSettings.extraPath, config.settings.extraPath);
    const cardsChanged =
      previousSettings !== undefined && appsEnabled(previousSettings) !== appsEnabled(config.settings);

    const wanted = new Map(config.servers.map((entry) => [entry.name, entry]));
    this.applyAccounts(wanted, extraPathChanged, cardsChanged);
    for (const [name, runtime] of this.runtimes) {
      if (!wanted.has(name)) {
        this.runtimes.delete(name);
        this.options.toolCache?.remove(name);
        void runtime.dispose().then(() => this.emit('tools', name));
        this.options.logger.info({ server: name }, 'Server removed');
      }
    }

    for (const entry of config.servers) {
      const runtime = this.runtimes.get(entry.name);
      if (!runtime) {
        const created = this.createRuntime(entry);
        this.runtimes.set(entry.name, created);
        // Searchable at once from the last run's list, marked unavailable until ready.
        const cached = entry.enabled ? this.options.toolCache?.load(entry.name) : undefined;
        if (cached && cached.length > 0) {
          created.seedTools(cached);
          this.emit('tools', entry.name);
        }
        if (entry.enabled) void created.start();
        continue;
      }
      const previous = runtime.entry;
      runtime.entry = entry;
      const connectionChanged = !isDeepStrictEqual(connectionOf(previous), connectionOf(entry));
      if (previous.enabled !== entry.enabled) {
        void (entry.enabled ? runtime.start() : runtime.stop());
      } else if (entry.enabled && (connectionChanged || (entry.transport === 'stdio' && extraPathChanged))) {
        this.options.logger.info({ server: entry.name }, 'Server settings changed; restarting it');
        void runtime.restart();
      } else if (entry.enabled && cardsChanged && onOlderConnection(runtime)) {
        this.options.logger.info({ server: entry.name }, 'Cards setting changed; restarting it');
        void runtime.restart();
      }
      if (
        !isDeepStrictEqual(previous.disabledTools, entry.disabledTools) ||
        previous.enabled !== entry.enabled
      ) {
        this.emit('tools', entry.name);
      }
    }
  }

  /**
   * Keeps the other accounts' connections in step with the config: a removed account (or
   * server) ends, a disabled server stops them, and a changed connection restarts a running one.
   */
  private applyAccounts(
    wanted: ReadonlyMap<string, ServerEntry>,
    extraPathChanged: boolean,
    cardsChanged: boolean,
  ): void {
    for (const [server, accounts] of this.accountRuntimes) {
      const entry = wanted.get(server);
      for (const [account, runtime] of accounts) {
        if (!entry || !findAccount(entry, account)) {
          accounts.delete(account);
          void runtime.dispose();
          this.options.logger.info({ server, account }, 'Account removed');
          continue;
        }
        const previous = runtime.entry;
        const next = accountEntry(entry, account);
        runtime.entry = next;
        if (!entry.enabled) {
          void runtime.stop();
          continue;
        }
        const running = runtime.status.state !== 'stopped';
        const changed = !isDeepStrictEqual(connectionOf(previous), connectionOf(next));
        if (running && (changed || (next.transport === 'stdio' && extraPathChanged))) {
          this.options.logger.info({ server, account }, 'Account settings changed; restarting it');
          void runtime.restart();
        } else if (cardsChanged && onOlderConnection(runtime)) {
          this.options.logger.info({ server, account }, 'Cards setting changed; restarting it');
          void runtime.restart();
        }
      }
      if (accounts.size === 0) this.accountRuntimes.delete(server);
    }
  }

  /**
   * One account's connection, started if it is not running (the first call that uses an account
   * starts it), once its start has settled. "default" is the server's own.
   */
  async useAccount(server: string, account: string = DEFAULT_ACCOUNT): Promise<ServerRuntime> {
    const base = this.runtime(server);
    if (account === DEFAULT_ACCOUNT) return base;
    if (!findAccount(base.entry, account)) {
      throw new NotFoundError(`Server "${server}" has no account named "${account}".`);
    }
    if (!base.entry.enabled) {
      throw new ConflictError(`Server "${server}" is disabled. Enable it to use it.`, 'disabled');
    }
    let accounts = this.accountRuntimes.get(server);
    if (!accounts) {
      accounts = new Map();
      this.accountRuntimes.set(server, accounts);
    }
    let runtime = accounts.get(account);
    if (!runtime) {
      runtime = this.createAccountRuntime(server, account, accountEntry(base.entry, account));
      accounts.set(account, runtime);
      this.options.logger.info({ server, account }, 'Starting an account on first use');
    }
    if (runtime.status.state === 'stopped') await runtime.start();
    else await runtime.settled();
    return runtime;
  }

  /** Whether any server has accounts besides its own ("default"). */
  hasAccounts(): boolean {
    return [...this.runtimes.values()].some((runtime) => (runtime.entry.accounts?.length ?? 0) > 0);
  }

  /** An account's status; "stopped" for one no call has used yet. */
  accountStatus(server: string, account: string = DEFAULT_ACCOUNT): ServerStatusInfo {
    if (account === DEFAULT_ACCOUNT) return this.status(server);
    const base = this.runtime(server);
    if (!findAccount(base.entry, account)) {
      throw new NotFoundError(`Server "${server}" has no account named "${account}".`);
    }
    return this.accountRuntimes.get(server)?.get(account)?.status ?? STOPPED;
  }

  /** Stops one of a server's other accounts (it starts again on its next use). */
  async stopAccount(server: string, account: string): Promise<void> {
    await this.accountRuntimes.get(server)?.get(account)?.stop();
  }

  /** What the dashboard shows of each account: "default" first, then the entry's order. */
  accounts(server: string): AccountSummary[] {
    const runtime = this.runtime(server);
    const entry = runtime.entry;
    const preferred = serverDefaultAccount(entry);
    return accountNames(entry).map((name) => {
      const auth = accountAuth(entry, name);
      const settings = findAccount(entry, name);
      const overrides = Object.keys((entry.transport === 'stdio' ? settings?.env : settings?.headers) ?? {});
      return {
        name,
        ...(settings?.label ? { label: settings.label } : {}),
        default: name === preferred,
        status: name === DEFAULT_ACCOUNT ? runtime.status : this.accountStatus(server, name),
        auth,
        oauth: auth === 'oauth',
        overrides,
      };
    });
  }

  private runtime(name: string): ServerRuntime {
    const runtime = this.runtimes.get(name);
    if (!runtime) throw new NotFoundError(`No server named "${name}".`);
    return runtime;
  }

  has(name: string): boolean {
    return this.runtimes.has(name);
  }

  /** Waits until a server's current start attempt has settled. */
  async settled(name: string): Promise<void> {
    await this.runtime(name).settled();
  }

  async start(name: string): Promise<void> {
    const runtime = this.runtime(name);
    if (!runtime.entry.enabled) {
      throw new ConflictError(`Server "${name}" is disabled. Enable it to start it.`, 'disabled');
    }
    await runtime.start();
  }

  async stop(name: string): Promise<void> {
    const accounts = [...(this.accountRuntimes.get(name)?.values() ?? [])];
    await Promise.all([this.runtime(name).stop(), ...accounts.map((runtime) => runtime.stop())]);
  }

  async restart(name: string): Promise<void> {
    const runtime = this.runtime(name);
    if (!runtime.entry.enabled) {
      throw new ConflictError(`Server "${name}" is disabled. Enable it to start it.`, 'disabled');
    }
    await runtime.restart();
  }

  async refreshTools(name: string): Promise<void> {
    await this.runtime(name).refreshTools();
  }

  /**
   * Restarts every enabled server whose env or headers reference this secret, and every running
   * account connection that uses it.
   */
  async restartReferencing(secret: string): Promise<string[]> {
    const names = this.serversReferencing(secret);
    const accounts = [...this.accountRuntimes.values()].flatMap((map) =>
      [...map.values()].filter(
        (runtime) =>
          runtime.status.state !== 'stopped' &&
          runtime.entry.enabled &&
          referencedSecretNames(runtime.entry).includes(secret),
      ),
    );
    await Promise.all([
      ...names.map((name) => {
        const runtime = this.runtimes.get(name)!;
        return runtime.entry.enabled ? runtime.restart() : Promise.resolve();
      }),
      ...accounts.map((runtime) => runtime.restart()),
    ]);
    return names;
  }

  serversReferencing(secret: string): string[] {
    return [...this.runtimes.values()]
      .filter((runtime) => referencedSecretNames(runtime.entry).includes(secret))
      .map((runtime) => runtime.name)
      .sort();
  }

  status(name: string): ServerStatusInfo {
    return this.runtime(name).status;
  }

  pid(name: string): number | undefined {
    return this.runtime(name).pid;
  }

  /** The logo and website a server named when it last connected (undefined before that). */
  serverInfo(name: string): UpstreamServerInfo | undefined {
    return this.runtimes.get(name)?.serverInfo;
  }

  /** The entry a server runs with. */
  entry(name: string): ServerEntry {
    return this.runtime(name).entry;
  }

  /** Where summaries get each server's icon state from (the gateway's icon service). */
  setIconInfo(provider: (name: string) => ServerIconInfo | undefined): void {
    this.iconInfo = provider;
  }

  summary(name: string): ServerSummary {
    const runtime = this.runtime(name);
    const tools = this.toolsOf(runtime);
    const summary: ServerSummary = {
      name: runtime.name,
      transport: runtime.entry.transport,
      enabled: runtime.entry.enabled,
      status: runtime.status,
      tools: { total: tools.length, enabled: tools.filter((tool) => tool.enabled).length },
    };
    if (runtime.entry.description) summary.description = runtime.entry.description;
    const cards = tools.filter((tool) => tool.enabled && tool.ui?.resourceUri).length;
    if (cards > 0) summary.cards = cards;
    if (runtime.protocolVersion) summary.protocolVersion = runtime.protocolVersion;
    const icon = this.iconInfo?.(runtime.name);
    if (icon) summary.icon = icon;
    const uptime = runtime.uptimeSeconds;
    if (uptime !== undefined) summary.uptimeSeconds = uptime;
    if (runtime.entry.accounts?.length) summary.accounts = this.accounts(runtime.name);
    return summary;
  }

  summaries(): ServerSummary[] {
    return [...this.runtimes.keys()].sort().map((name) => this.summary(name));
  }

  /** Count of servers per status. */
  statusCounts(): Partial<Record<ServerStatus, number>> {
    const counts: Partial<Record<ServerStatus, number>> = {};
    for (const runtime of this.runtimes.values()) {
      counts[runtime.status.state] = (counts[runtime.status.state] ?? 0) + 1;
    }
    return counts;
  }

  private toolsOf(runtime: ServerRuntime): ToolInfo[] {
    return catalogEntries(runtime.entry, runtime.tools, runtime.status.state === 'ready');
  }

  /** The catalog: every known tool, optionally for one server, sorted by full name. */
  tools(server?: string): ToolInfo[] {
    const runtimes = server ? [this.runtime(server)] : [...this.runtimes.values()];
    return runtimes
      .flatMap((runtime) => this.toolsOf(runtime))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  tool(fullName: string): ToolInfo {
    const parts = splitFullToolName(fullName);
    if (!parts) throw new NotFoundError(`"${fullName}" is not a full tool name (expected server__tool).`);
    const runtime = this.runtimes.get(parts.server);
    if (!runtime) throw new NotFoundError(`No server named "${parts.server}".`);
    const tool = this.toolsOf(runtime).find((candidate) => candidate.name === parts.tool);
    if (!tool) throw new NotFoundError(`Server "${parts.server}" has no tool named "${parts.tool}".`);
    return tool;
  }

  /**
   * Calls a tool by full name. The result comes back unchanged except for secret values; an
   * upstream `input_required` answer is its own outcome, not an error.
   */
  async callTool(
    fullName: string,
    args: Record<string, unknown>,
    options: ManagerCallOptions = {},
  ): Promise<CallOutcome> {
    const tool = this.tool(fullName);
    if (!tool.enabled) {
      throw new ConflictError(`The tool "${fullName}" is disabled. Enable it to call it.`, 'disabled');
    }
    const { account, ...callOptions } = options;
    // No account named: the server's default one.
    const runtime = await this.useAccount(
      tool.server,
      account ?? serverDefaultAccount(this.runtime(tool.server).entry),
    );
    const started = performance.now();
    const result = await runtime.callTool(tool.name, args, callOptions);
    const durationMs = Math.round(performance.now() - started);
    return isInputRequired(result)
      ? { kind: 'input_required', inputRequired: result, durationMs }
      : { kind: 'result', result, durationMs };
  }

  /** Reads a resource from a server (a card's HTML, MCP Apps). */
  readResource(server: string, uri: string, signal?: AbortSignal): Promise<ResourceContents> {
    return this.runtime(server).readResource(uri, signal);
  }

  /** Secret-free text for an error raised while calling a server's tool (with that account). */
  redactFor(server: string, text: string, account: string = DEFAULT_ACCOUNT): string {
    const base = this.runtimes.get(server)?.redactText(text) ?? text;
    if (account === DEFAULT_ACCOUNT) return base;
    return this.accountRuntimes.get(server)?.get(account)?.redactText(base) ?? base;
  }

  /**
   * Connects to an unsaved entry, lists its tools and disconnects (the Add server page). One
   * test per name at a time; nothing is saved or added to the catalog.
   */
  testConnection(entry: ServerEntry): Promise<ConnectionTestResponse> {
    return this.connectionTests.run(entry);
  }

  /** Stops every server cleanly (gateway shutdown). */
  async stopAll(): Promise<void> {
    const accounts = [...this.accountRuntimes.values()].flatMap((map) => [...map.values()]);
    await Promise.all([...this.runtimes.values(), ...accounts].map((runtime) => runtime.dispose()));
  }
}

/**
 * A ready connection that stated its capabilities once, when it connected (anything but
 * 2026-07-28, which states them on every request). Servers not ready read the setting when they
 * next connect, so they are left alone.
 */
function onOlderConnection(runtime: ServerRuntime): boolean {
  return runtime.status.state === 'ready' && runtime.protocolVersion !== MODERN_PROTOCOL_VERSION;
}

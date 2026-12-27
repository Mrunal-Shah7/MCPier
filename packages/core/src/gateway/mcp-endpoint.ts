// The client endpoint, /mcp and /mcp/p/<profile> (SPEC 4.2, 7.3). 2026-07-28 requests go to a
// stateless handler that builds a server per request; 2025-era requests go to sessionful
// transports that MCPier keeps in memory (idle expiry, a cap, DELETE). Each profile has its own
// stateless handler, and each legacy session belongs to the profile it was opened on.
import { randomUUID } from 'node:crypto';
import {
  createMcpHandler,
  isInitializeRequest,
  isLegacyRequest,
  WebStandardStreamableHTTPServerTransport,
  type McpServer,
} from '@modelcontextprotocol/server';
import { DEFAULT_PROFILE, profileFromPath } from '@mcpier/shared';
import type { Logger } from '../logger.js';
import { createMetaServer, syncExposure } from '../meta/mcp-server.js';
import type { MetaToolContext } from '../meta/meta-tools.js';

export const MCP_PATH = '/mcp';
/** Every other path under /mcp (profile paths, and anything malformed there). */
export const MCP_SUBPATHS = '/mcp/*';

export interface SessionLimits {
  /** A legacy session unused this long is closed. Default 30 minutes. */
  idleMs: number;
  /** Most legacy sessions at once; the oldest idle one is evicted for a new one. Default 100. */
  maxSessions: number;
  /** How often idle sessions are swept. Default 60 seconds. */
  sweepIntervalMs: number;
}

export const DEFAULT_SESSION_LIMITS: SessionLimits = {
  idleMs: 30 * 60_000,
  maxSessions: 100,
  sweepIntervalMs: 60_000,
};

export interface McpEndpointOptions {
  meta: MetaToolContext;
  version: string;
  logger: Logger;
  limits?: Partial<SessionLimits>;
  /** Clock for idle expiry (tests). */
  now?: () => number;
  /** Whether a named profile exists in the config in use. Without it, only `default` exists. */
  profileExists?: (name: string) => boolean;
}

interface LegacySession {
  id: string;
  /** The profile the session was opened on; it answers on that profile's path only. */
  profile: string;
  transport: WebStandardStreamableHTTPServerTransport;
  server: McpServer;
  lastUsed: number;
  /** POST requests being answered right now (an open GET event stream does not count). */
  busy: number;
}

type ModernHandler = ReturnType<typeof createMcpHandler>;

const jsonRpcError = (status: number, code: number, message: string) =>
  Response.json({ jsonrpc: '2.0', error: { code, message }, id: null }, { status });

const SESSION_NOT_FOUND = () => jsonRpcError(404, -32001, 'Session not found');
const NO_SESSION = () => jsonRpcError(400, -32000, 'Bad Request: No valid session ID provided');

/**
 * A path under /mcp that is not a profile MCPier has: an unknown name, or anything that is not
 * exactly `/mcp/p/<name>`. Only a well-formed name is repeated; the path itself never is.
 */
export const noSuchProfile = (name?: string): Response =>
  jsonRpcError(
    404,
    -32000,
    `MCPier has no profile ${name ? `named "${name}"` : 'at this address'}. ` +
      'Check the MCPier URL this client is configured with on the Connect page of the MCPier dashboard.',
  );

export class McpEndpoint {
  /** One stateless handler per profile, created on the first request to a profile that exists. */
  private readonly modern = new Map<string, ModernHandler>();
  private readonly sessions = new Map<string, LegacySession>();
  private readonly limits: SessionLimits;
  private readonly now: () => number;
  private readonly sweeper: NodeJS.Timeout;
  private closed = false;

  constructor(private readonly options: McpEndpointOptions) {
    this.limits = { ...DEFAULT_SESSION_LIMITS, ...options.limits };
    this.now = options.now ?? Date.now;
    this.modernFor(DEFAULT_PROFILE);
    this.sweeper = setInterval(() => void this.sweep(), this.limits.sweepIntervalMs);
    this.sweeper.unref();
  }

  private modernFor(profile: string): ModernHandler {
    let handler = this.modern.get(profile);
    if (!handler) {
      handler = createMcpHandler(() => this.newServer('modern', profile), {
        legacy: 'reject',
        onerror: (error) =>
          this.options.logger.debug({ err: { message: error.message } }, 'MCP request rejected'),
      });
      this.modern.set(profile, handler);
    }
    return handler;
  }

  private newServer(era: 'modern' | 'legacy', profile: string): McpServer {
    return createMetaServer({
      meta: this.options.meta,
      era,
      version: this.options.version,
      logger: this.options.logger,
      ...(profile !== DEFAULT_PROFILE ? { profile } : {}),
    });
  }

  private exists(profile: string): boolean {
    return profile === DEFAULT_PROFILE || (this.options.profileExists?.(profile) ?? false);
  }

  /** Open legacy session ids (tests and status). */
  sessionIds(): string[] {
    return [...this.sessions.keys()];
  }

  /**
   * Any request under /mcp: `/mcp` and `/mcp/p/default` are the default profile, `/mcp/p/<name>`
   * a named one. Anything else, or a profile that does not exist, is a 404 JSON-RPC error. The
   * pathname is read after URL parsing, so dot segments are already resolved by then.
   */
  fetchPath(request: Request): Promise<Response> {
    let pathname: string;
    try {
      pathname = new URL(request.url).pathname;
    } catch {
      return Promise.resolve(noSuchProfile());
    }
    const found = profileFromPath(pathname);
    if ('problem' in found) return Promise.resolve(noSuchProfile());
    return this.fetch(request, found.profile);
  }

  async fetch(request: Request, profile: string = DEFAULT_PROFILE): Promise<Response> {
    if (this.closed) return jsonRpcError(503, -32000, 'MCPier is shutting down.');
    if (!this.exists(profile)) return noSuchProfile(profile);
    if (!(await isLegacyRequest(request).catch(() => true))) return this.modernFor(profile).fetch(request);
    return this.legacy(request, profile);
  }

  private async legacy(request: Request, profile: string): Promise<Response> {
    const sessionId = request.headers.get('mcp-session-id');
    if (sessionId) {
      const session = this.sessions.get(sessionId);
      // A session used on another profile's path is answered exactly like an unknown one.
      if (!session || session.profile !== profile) return SESSION_NOT_FOUND();
      if (this.isExpired(session)) {
        await this.closeSession(session, 'idle');
        return SESSION_NOT_FOUND();
      }
      return this.serve(session, request);
    }
    if (request.method !== 'POST') return NO_SESSION();
    const body: unknown = await request.json().catch(() => undefined);
    if (!isInitializeRequest(body)) return NO_SESSION();
    return this.initialize(request, body, profile);
  }

  private async serve(session: LegacySession, request: Request): Promise<Response> {
    const counts = request.method === 'POST';
    session.lastUsed = this.now();
    if (counts) session.busy++;
    // A change of Code mode or of a description applies to this session's next request.
    syncExposure(session.server);
    try {
      return await session.transport.handleRequest(request);
    } finally {
      if (counts) session.busy--;
      session.lastUsed = this.now();
    }
  }

  private async initialize(request: Request, body: unknown, profile: string): Promise<Response> {
    // The cap is shared by every profile.
    if (this.sessions.size >= this.limits.maxSessions) {
      const idle = [...this.sessions.values()].filter((session) => session.busy === 0);
      const oldest = idle.sort((a, b) => a.lastUsed - b.lastUsed)[0];
      if (!oldest) return jsonRpcError(503, -32000, 'Too many MCP sessions are busy. Try again shortly.');
      await this.closeSession(oldest, 'evicted');
    }
    const server = this.newServer('legacy', profile);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (id) => {
        this.sessions.set(id, { id, profile, transport, server, lastUsed: this.now(), busy: 0 });
        this.options.logger.info(
          {
            session: id.slice(0, 8),
            sessions: this.sessions.size,
            ...(profile !== DEFAULT_PROFILE ? { profile } : {}),
          },
          'MCP session opened',
        );
      },
      onsessionclosed: (id) => {
        const session = this.sessions.get(id);
        if (session) void this.closeSession(session, 'deleted');
      },
    });
    await server.connect(transport);
    return transport.handleRequest(request, { parsedBody: body });
  }

  private isExpired(session: LegacySession): boolean {
    return session.busy === 0 && this.now() - session.lastUsed >= this.limits.idleMs;
  }

  private async closeSession(
    session: LegacySession,
    reason: 'idle' | 'evicted' | 'deleted' | 'shutdown' | 'profile_deleted',
  ) {
    if (this.sessions.get(session.id) !== session) return;
    this.sessions.delete(session.id);
    this.options.logger.info({ session: session.id.slice(0, 8), reason }, 'MCP session closed');
    await session.server.close().catch(() => {});
  }

  /**
   * A named profile was deleted: its legacy sessions end and its stateless handler goes, so later
   * requests to its path get the 404. Editing a profile ends nothing: membership is read on
   * every request.
   */
  async endProfile(profile: string): Promise<void> {
    if (profile === DEFAULT_PROFILE) return;
    await Promise.all(
      [...this.sessions.values()]
        .filter((session) => session.profile === profile)
        .map((session) => this.closeSession(session, 'profile_deleted')),
    );
    const handler = this.modern.get(profile);
    this.modern.delete(profile);
    await handler?.close().catch(() => {});
  }

  /** Closes sessions idle for longer than the limit. */
  async sweep(): Promise<void> {
    await Promise.all(
      [...this.sessions.values()].filter((s) => this.isExpired(s)).map((s) => this.closeSession(s, 'idle')),
    );
  }

  /** Closes every session and every stateless handler (gateway shutdown). */
  async close(): Promise<void> {
    this.closed = true;
    clearInterval(this.sweeper);
    await Promise.all([...this.sessions.values()].map((session) => this.closeSession(session, 'shutdown')));
    await Promise.all([...this.modern.values()].map((handler) => handler.close()));
  }
}

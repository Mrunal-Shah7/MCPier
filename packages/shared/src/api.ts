import { z } from 'zod';

/** Identifier `/healthz` returns, so callers can tell MCPier apart from anything else on the port. */
export const SERVICE_ID = 'mcpier';

/** Public liveness endpoint, outside `/api`. */
export const HEALTH_PATH = '/healthz';

/**
 * The cookie that carried the admin token up to 1.2.0 (Sprint 4). Since 1.3.0 it is never accepted:
 * a request carrying it gets an answer that clears it (the session cookie replaced it).
 */
export const ADMIN_COOKIE_NAME = 'mcpier_admin';

/** `GET /healthz`: minimal and public. Nothing sensitive. */
export const HealthResponseSchema = z.object({
  service: z.literal(SERVICE_ID),
  version: z.string(),
  status: z.literal('ok'),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

/** `GET /api/status` (token required). */
export const StatusResponseSchema = z.object({
  version: z.string(),
  pid: z.number().int(),
  /** ISO 8601 timestamp. */
  startedAt: z.string(),
  uptimeSeconds: z.number(),
  port: z.number().int(),
  dataDir: z.string(),
  /** The system MCPier runs on (a browser may be on another). */
  system: z.enum(['windows', 'linux']).optional(),
  servers: z.object({
    configured: z.number().int(),
    enabled: z.number().int(),
    /** How many servers are in each status (statuses with none are left out). */
    byStatus: z.record(z.string(), z.number().int()).default({}),
  }),
  /** Set while config.json on disk is invalid; the gateway runs on the last good config. */
  configProblem: z.object({ file: z.string(), problems: z.array(z.string()), since: z.string() }).optional(),
  /**
   * Set while the config in use has parts MCPier ignores (a bad profile, a profile naming a
   * server that does not exist). The rest of the config applies; nothing is blocked.
   */
  configWarnings: z.object({ file: z.string(), problems: z.array(z.string()), since: z.string() }).optional(),
  /** How MCPier was installed and where it runs from (decision record D-090). */
  install: z
    .object({ mode: z.enum(['repo', 'global', 'npx']), root: z.string(), entry: z.string().optional() })
    .optional(),
  /** Where calls and searches are recorded; `log` when `mcpier.db` could not be used. */
  callLog: z.object({ store: z.enum(['sqlite', 'log']), problem: z.string().optional() }).optional(),
});
export type StatusResponse = z.infer<typeof StatusResponseSchema>;

/** `POST /api/shutdown` (token required). Sent before the gateway begins shutting down. */
export const ShutdownResponseSchema = z.object({
  status: z.literal('shutting_down'),
});
export type ShutdownResponse = z.infer<typeof ShutdownResponseSchema>;

/** Machine-readable codes used in admin API error responses. */
export type ApiErrorCode =
  /** The stored secrets cannot be opened (Linux: the key and the file do not fit). */
  | 'secret_store'
  | 'forbidden_host'
  | 'forbidden_origin'
  | 'unauthorized'
  | 'not_found'
  | 'method_not_allowed'
  | 'invalid_request'
  | 'exists'
  | 'conflict'
  | 'not_ready'
  | 'disabled'
  | 'config_invalid'
  | 'secret_in_use'
  | 'timeout'
  | 'upstream_error'
  | 'internal_error'
  // Sprint 10: client config changes and the MCP registry.
  | 'plan_expired'
  | 'file_changed'
  | 'confirmation_required'
  | 'not_installed'
  | 'unreadable'
  | 'blocked'
  | 'write_failed'
  | 'registry_unavailable';

/** The single error shape every admin API error uses. */
export const ApiErrorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    /** Validation problems, one per line, when the request was invalid. */
    problems: z.array(z.string()).optional(),
  }),
});
export interface ApiErrorResponse {
  error: {
    code: ApiErrorCode;
    message: string;
    problems?: string[];
  };
}

export function apiError(
  code: ApiErrorCode,
  message: string,
  problems?: readonly string[],
): ApiErrorResponse {
  return {
    error: { code, message, ...(problems && problems.length > 0 ? { problems: [...problems] } : {}) },
  };
}

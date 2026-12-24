// Approval before risky tools: a tool call can wait for the user's OK. A client that supports
// MCP elicitation asks the user in the chat (Approve / Always approve / Deny); any other client,
// and a script, waits for the user to answer in the dashboard.
import { z } from 'zod';

/**
 * Which tools need the user's OK before they run:
 * - `off` (default): none;
 * - `destructive`: tools that say they are destructive (`destructiveHint: true`);
 * - `writes`: every tool that does not say it is read-only (`readOnlyHint: true`);
 * - `all`: every tool.
 * `alwaysAsk` and `neverAsk` (full tool names) override the mode, `neverAsk` first.
 */
export const APPROVAL_MODES = ['off', 'destructive', 'writes', 'all'] as const;
export type ApprovalMode = (typeof APPROVAL_MODES)[number];

export const APPROVAL_DEFAULTS = { mode: 'off', waitSeconds: 50 } as const satisfies {
  mode: ApprovalMode;
  waitSeconds: number;
};

const toolNames = z.array(z.string().min(1, { error: 'must not be empty' }));

/** What `settings.approvals` accepts. Optional, so existing configs load and save unchanged. */
export const ApprovalSettingsSchema = z.looseObject({
  mode: z.enum(APPROVAL_MODES, { error: 'must be "off", "destructive", "writes" or "all"' }).optional(),
  /** Full tool names (server__tool) that always need approval. */
  alwaysAsk: toolNames.optional(),
  /** Full tool names that never need approval. */
  neverAsk: toolNames.optional(),
  /**
   * How long a call from a client that cannot ask in the chat waits for an answer in the
   * dashboard before it returns (the request stays open for 10 minutes).
   */
  waitSeconds: z
    .int({ error: 'must be a whole number' })
    .min(0, { error: 'must be between 0 and 300' })
    .max(300, { error: 'must be between 0 and 300' })
    .optional(),
});

export interface EffectiveApprovalSettings {
  mode: ApprovalMode;
  alwaysAsk: string[];
  neverAsk: string[];
  waitSeconds: number;
}

/** The effective approval settings: what is configured, else the defaults. */
export function approvalSettings(settings: {
  approvals?: { mode?: string; alwaysAsk?: string[]; neverAsk?: string[]; waitSeconds?: number };
}): EffectiveApprovalSettings {
  const mode = settings.approvals?.mode;
  return {
    mode: (APPROVAL_MODES as readonly string[]).includes(mode ?? '')
      ? (mode as ApprovalMode)
      : APPROVAL_DEFAULTS.mode,
    alwaysAsk: settings.approvals?.alwaysAsk ?? [],
    neverAsk: settings.approvals?.neverAsk ?? [],
    waitSeconds: settings.approvals?.waitSeconds ?? APPROVAL_DEFAULTS.waitSeconds,
  };
}

/** Whether a tool needs the user's OK under these settings. */
export function needsApproval(
  settings: EffectiveApprovalSettings,
  tool: { fullName: string; readOnlyHint?: boolean; destructiveHint?: boolean },
): boolean {
  if (settings.neverAsk.includes(tool.fullName)) return false;
  if (settings.alwaysAsk.includes(tool.fullName)) return true;
  switch (settings.mode) {
    case 'off':
      return false;
    case 'destructive':
      return tool.destructiveHint === true;
    case 'writes':
      return tool.readOnlyHint !== true;
    case 'all':
      return true;
  }
}

// ---- The admin API

export const APPROVAL_API_PATHS = {
  /** `GET`: pending requests and the tools approved for good while MCPier runs. */
  list: '/api/approvals',
  /** `POST { decision }`: answer a pending request. */
  decide: (id: string) => `/api/approvals/${id.startsWith(':') ? id : encodeURIComponent(id)}`,
  /** `DELETE ?tool=&profile=&account=`: stop always approving a tool (with one account of its server). */
  always: '/api/approvals/always',
} as const;

export const APPROVAL_DECISIONS = ['approve', 'always', 'deny'] as const;
export type ApprovalDecision = (typeof APPROVAL_DECISIONS)[number];

export const ApprovalDecisionRequestSchema = z.object({
  decision: z.enum(APPROVAL_DECISIONS, { error: 'must be "approve", "always" or "deny"' }),
});

/** A call waiting for the user's OK in the dashboard. */
export interface PendingApproval {
  id: string;
  /** Full tool name. */
  tool: string;
  server: string;
  /** The account the call uses, for a server with more than one; the answer counts for it only. */
  account?: string;
  /** The named profile the call came through; absent for the default profile. */
  profile?: string;
  client: { name?: string; version?: string };
  /** The arguments, redacted with the server's secret values, as JSON text (cut at 2 KB). */
  arguments: string;
  /** The tool's own description, first line. */
  description?: string;
  destructive: boolean;
  /** ISO 8601. */
  requestedAt: string;
  /** ISO 8601: unanswered requests are dropped after this. */
  expiresAt: string;
}

/** A tool the user chose to always approve (until MCPier restarts or they revoke it). */
export interface AlwaysApproved {
  tool: string;
  profile?: string;
  /** The one account it covers, for a server with more than one; absent: the server's own. */
  account?: string;
  /** ISO 8601. */
  since: string;
}

/** `GET /api/approvals` */
export interface ApprovalListResponse {
  pending: PendingApproval[];
  always: AlwaysApproved[];
}

/** `POST /api/approvals/:id` */
export interface ApprovalDecisionResponse {
  id: string;
  decision: ApprovalDecision;
}

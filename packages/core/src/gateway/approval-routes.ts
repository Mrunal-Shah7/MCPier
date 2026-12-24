// Approvals in the admin API: the calls waiting for the user's OK, the user's answer, and the
// tools they chose to always approve. Under /api, so the Host/Origin and token checks run first.
// Arguments are shown here only (redacted); the event stream carries the pending count alone.
import type { Hono } from 'hono';
import {
  APPROVAL_API_PATHS,
  ApprovalDecisionRequestSchema,
  type ApprovalDecisionResponse,
  type ApprovalListResponse,
} from '@mcpier/shared';
import type { Logger } from '../logger.js';
import { InvalidRequestError, NotFoundError } from '../manager/errors.js';
import type { AppServices } from './app.js';

export function registerApprovalRoutes(app: Hono, services: AppServices, logger: Logger): void {
  const approvals = () => {
    const service = services.meta.approvals;
    if (!service) throw new NotFoundError('Approvals are not available in this gateway.');
    return service;
  };

  app.get(APPROVAL_API_PATHS.list, (c) => c.json(approvals().list() satisfies ApprovalListResponse));

  app.delete(APPROVAL_API_PATHS.always, (c) => {
    const tool = c.req.query('tool');
    if (!tool) throw new InvalidRequestError('Name the tool to stop always approving (?tool=server__tool).');
    const profile = c.req.query('profile') || undefined;
    if (!approvals().revokeAlways(profile, tool, c.req.query('account') || undefined)) {
      throw new NotFoundError(`${tool} is not always approved.`);
    }
    logger.info({ tool }, 'Stopped always approving a tool');
    return c.json(approvals().list() satisfies ApprovalListResponse);
  });

  app.post(APPROVAL_API_PATHS.decide(':id'), async (c) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    const parsed = ApprovalDecisionRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new InvalidRequestError('Send { "decision": "approve" | "always" | "deny" }.');
    }
    const id = c.req.param('id') ?? '';
    const tool = approvals()
      .list()
      .pending.find((entry) => entry.id === id)?.tool;
    if (!approvals().decide(id, parsed.data.decision)) {
      throw new NotFoundError('This request was already answered or has expired.');
    }
    logger.info({ tool, decision: parsed.data.decision }, 'Approval answered in the dashboard');
    return c.json({ id, decision: parsed.data.decision } satisfies ApprovalDecisionResponse);
  });
}

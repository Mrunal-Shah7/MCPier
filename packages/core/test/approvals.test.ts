// The dashboard's approval store: joining, expiry, the cap, one approval per call, and "always".
import { describe, expect, it } from 'vitest';
import { approvalSettings, needsApproval } from '@mcpier/shared';
import { APPROVAL_MAX_PENDING, APPROVAL_TTL_MS, ApprovalService, argumentsHash } from '@mcpier/core';

const request = (tool = 'files__write_file', args: Record<string, unknown> = { a: 1 }) => ({
  tool,
  server: 'files',
  client: { name: 'agent' },
  arguments: args,
  argsHash: argumentsHash(args),
  destructive: true,
});

describe('argumentsHash', () => {
  it('ignores key order, not values', () => {
    expect(argumentsHash({ a: 1, b: { c: 2, d: 3 } })).toBe(argumentsHash({ b: { d: 3, c: 2 }, a: 1 }));
    expect(argumentsHash({ a: 1 })).not.toBe(argumentsHash({ a: 2 }));
  });
});

describe('needsApproval', () => {
  const tool = (hints: { readOnlyHint?: boolean; destructiveHint?: boolean } = {}) => ({
    fullName: 's__t',
    ...hints,
  });
  it.each([
    ['off', {}, false],
    ['destructive', { destructiveHint: true }, true],
    ['destructive', {}, false],
    ['writes', {}, true],
    ['writes', { readOnlyHint: true }, false],
    ['all', { readOnlyHint: true }, true],
  ] as const)('%s with %o: %s', (mode, hints, expected) => {
    expect(needsApproval(approvalSettings({ approvals: { mode } }), tool(hints))).toBe(expected);
  });
  it('neverAsk wins over alwaysAsk', () => {
    const settings = approvalSettings({
      approvals: { mode: 'all', alwaysAsk: ['s__t'], neverAsk: ['s__t'] },
    });
    expect(needsApproval(settings, tool())).toBe(false);
  });
});

describe('ApprovalService', () => {
  it('the same call joins one request; an unanswered one expires', async () => {
    let now = 0;
    const service = new ApprovalService(() => now);
    expect(await service.request(request(), 0)).toBe('timeout');
    await service.request(request(), 0);
    expect(service.list().pending).toHaveLength(1);
    await service.request(request('files__write_file', { a: 2 }), 0);
    expect(service.list().pending).toHaveLength(2);
    now += APPROVAL_TTL_MS;
    expect(service.list().pending).toHaveLength(0);
  });

  it('an approval given late keeps the full time from the approval, not from the request (TR-015)', async () => {
    let now = 0;
    const service = new ApprovalService(() => now);
    await service.request(request(), 0);
    now += APPROVAL_TTL_MS - 1_000;
    expect(service.decide(service.list().pending[0]!.id, 'approve')).toBe(true);
    now += 60_000;
    expect(service.takeApproved(undefined, 'files__write_file', argumentsHash({ a: 1 }))).toBe(true);
  });

  it('an approval runs one call, only with the same profile and arguments', async () => {
    const service = new ApprovalService();
    await service.request(request(), 0);
    expect(service.decide(service.list().pending[0]!.id, 'approve')).toBe(true);
    expect(service.takeApproved('work', 'files__write_file', argumentsHash({ a: 1 }))).toBe(false);
    expect(service.takeApproved(undefined, 'files__write_file', argumentsHash({ a: 2 }))).toBe(false);
    expect(service.takeApproved(undefined, 'files__write_file', argumentsHash({ a: 1 }))).toBe(true);
    expect(service.takeApproved(undefined, 'files__write_file', argumentsHash({ a: 1 }))).toBe(false);
  });

  it('one approval releases one waiting call; the others keep waiting (TR-012)', async () => {
    const service = new ApprovalService();
    const first = service.request(request(), 60_000);
    const second = service.request(request(), 60_000);
    expect(service.list().pending).toHaveLength(1);
    const id = service.list().pending[0]!.id;
    expect(service.decide(id, 'approve')).toBe(true);
    expect(await first).toBe('approved');
    let settled = false;
    void second.then(() => (settled = true));
    await new Promise((resolve) => setImmediate(resolve));
    expect(settled).toBe(false);
    expect(service.list().pending.map((pending) => pending.id)).toEqual([id]);
    expect(service.decide(id, 'deny')).toBe(true);
    expect(await second).toBe('denied');
  });

  it('answering twice, or an unknown id, is refused', async () => {
    const service = new ApprovalService();
    await service.request(request(), 0);
    const id = service.list().pending[0]!.id;
    expect(service.decide(id, 'deny')).toBe(true);
    expect(service.decide(id, 'approve')).toBe(false);
    expect(service.decide('nope', 'approve')).toBe(false);
  });

  it('keeps at most the cap; the oldest is denied', async () => {
    const service = new ApprovalService();
    const first = service.request(request('t__0'), 60_000);
    for (let i = 1; i <= APPROVAL_MAX_PENDING; i++) await service.request(request(`t__${i}`), 0);
    expect(await first).toBe('denied');
    expect(service.list().pending).toHaveLength(APPROVAL_MAX_PENDING);
  });

  it('announces changes with the pending count', async () => {
    const service = new ApprovalService();
    const counts: number[] = [];
    service.on('changed', (pending) => counts.push(pending));
    await service.request(request(), 0);
    service.decide(service.list().pending[0]!.id, 'always');
    expect(service.isAlwaysApproved(undefined, 'files__write_file')).toBe(true);
    expect(service.revokeAlways(undefined, 'files__write_file')).toBe(true);
    expect(counts).toEqual([1, 0, 0]);
  });
});

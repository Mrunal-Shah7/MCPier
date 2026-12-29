# Plan: Official servers first in the registry

**Status:** Merged (PR 49)
**Triage:** [TR-098](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `feature/update-and-registry` from `development`
**EGM review:** skipped (Claude, 2026-12-29): the owner asked for the fixes before the next release and left the details to Claude; a fresh reviewer reads the finished change instead

## Detailed Implementation Plan

### Files that change

| File | Change |
|---|---|
| `packages/core/src/registry/publishers.ts` | New: the list, the publisher's own name of an entry, words for products |
| `packages/core/src/registry/service.ts` | The extra questions; the order |
| `packages/core/src/registry/mapping.ts`, `packages/shared/src/registry.ts` | `official`, `publisher` |
| `apps/web/src/components/registry.tsx`, `apps/cli/src/commands/registry.ts` | Badge, "By …" |
| Tests | `registry.test.ts` (core), `registry.test.tsx` (web), the CLI's |

Migrations: none.

### Order of work

1. The list and the order, with tests.
2. Dashboard and CLI.
3. Walk against the real registry, reading only.

### Risks

- **A wrong publisher on the list:** each was looked up in the registry. Riskiest step: 1.

### Proof

Each criterion by the test its row names.

### Rejected alternatives

- **A list fetched from a server of ours:** one more service to run and trust.

## Decided while building

None.

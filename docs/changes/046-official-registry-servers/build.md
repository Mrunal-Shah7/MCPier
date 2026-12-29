# Build note: Official servers first in the registry (TR-098)

Branch `feature/update-and-registry`, from `development` at `524aca4`. Built 2026-12-29, merged (PR 53).

## Problem

A search for "github" showed servers of strangers and not GitHub's own. See [spec.md](spec.md).

## Cause

`RegistryService.ranked` read the first 300 matches, which the registry lists by name. "github" has more than 3,000, as every name
of a GitHub account holds it, and `io.github.github/…` comes after them.

## Change

- `packages/core/src/registry/publishers.ts`: the makers' namespaces, each looked up in the registry by hand, and who published an entry.
- `packages/core/src/registry/service.ts`: asks for the makers of the first four words too; their servers come first.
- `packages/shared/src/registry.ts`, `registry/mapping.ts`: `publisher` and `official` on each result.
- `apps/web/src/components/registry.tsx`, `apps/cli/src/commands/registry.ts`: the badge, "By …", "(official)".

## How it was checked

- **New tests:** three in `registry.test.ts`, one in `registry-commands.test.ts`, more in `registry.test.tsx`.
- **Hands-on**, the real registry, reading only: github, sentry, playwright, notion, jira, context7, "brave search", gitlab, vercel, filesystem and supabase show the
  maker's server first. In the dashboard, "github" shows GitHub's own at the top with the badge.
- The full runs are in the note of [change 049](../049-update-from-dashboard/build.md).

## Found while building

- Slack and Postgres have no official server in the registry: nothing gets the badge there.

## Not checked

- The list grows old: a maker who is not on it gets no badge.

## Way back

Revert the merge. Nothing is stored.

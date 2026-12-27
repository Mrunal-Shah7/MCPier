# 04. Code mode

_2026-12-10. Made from the code, SPEC.md (2.0.0, 5.3) and README.md. Marks: see [README.md](README.md)._

## Planned changes

| Change | Kind | What will change | Triage | State |
|---|---|---|---|---|
| [028](../changes/028-server-skills/spec.md) | full | `load_skill` beside the other tools in every mode; scripts find tools only | TR-071 | built (`feature/server-skills`) |
| [033](../changes/033-meta-tool-texts/spec.md) | full | Settings shows the texts of the current Code mode; an edited one is the same in every mode | TR-078, TR-080 | built (on `development`) |

## What it is for

The `execute` meta-tool: the model writes one short JavaScript or TypeScript script that calls several tools and
returns only what it needs, so large results stay out of its context.

## Who uses it, and where

- **People:** the model (through `execute`); the user in the Tester's Script mode and with `mcpier exec`.
- **Screens:** Try a tool → Script on `/tools` (`apps/web/src/pages/tester.tsx`); scripts in the Call log and
  Usage (module 06) [code]
- **CLI:** `mcpier exec [file] [--profile] [--json]` (`apps/cli/src/commands/exec.ts`) [code]
- **Backend:** `packages/core/src/code/` (sandbox, sandbox-worker, prepare), `meta/execute.ts`,
  `POST /api/code/run` in `gateway/call-log-routes.ts`; schema `packages/shared/src/code-mode.ts` [code]

## How it works

- Each script runs in a fresh QuickJS context in a worker thread (`quickjs-emscripten-core`, release-sync WASM);
  TypeScript is stripped with `amaro` (`code/prepare.ts`) [code].
- Inside, each tool of the caller's profile is a function (`tools.<server>__<tool>`), plus `mcp.search`,
  `mcp.call`, `mcp.listServers` and `console.log`; host functions are messages to the main thread, which runs the
  same meta-tool functions as `call_tool` [code; README.md].
- **Limits** (`CODE_MODE_LIMITS`): 30 s wall clock, 64 MB memory, 5 tool calls in flight, 4 scripts at once
  across clients (a fifth waits up to 10 s), 100 KB of code, 4 MB per tool result inside a script, 200 log lines
  of 2,000 characters [code]. Tool calls per script: `codeMode.maxToolCalls`, 25 by default, up to 500 [code;
  README.md].
- The worker gets no environment, secret, manager, index or config; no network, files or modules [code].
- A script's calls and searches are recorded under its `execute` row (`parent_id`, migration 4), with the tokens
  kept out of the model's context [code].

- A tool call that waits for approval in the dashboard waits at most until 1 s before the script's deadline,
  then the script gets `needs_input` with the dashboard message (`APPROVAL_ANSWER_MARGIN_MS`,
  `packages/core/src/meta/execute.ts`) [tested: `packages/core/test/execute.test.ts`, TR-011].

- MCPier's own instructions, `search_tools`'s description and which tools are listed follow the Code mode. A text the owner
  edited does not, `execute`'s included; it is kept while the mode hides its tool (change 033) [tested:
  `meta-texts.test.ts`].

- In a script `mcp.search` finds no skills and `mcp.listServers()` carries no instructions (change 028) [tested:
  `skills-gateway.test.ts`].

## Rules it enforces

- A script reaches only its profile's tools [code].
- Every tool call inside a script goes through approvals (dashboard prompt, never in-chat), the firewall and the
  call log [code; README.md].
- The time limit is enforced inside QuickJS and, as a backstop, by terminating the worker [code].

## Problems found

| # | Problem | Status |
|---|---|---|
| 1 | A gated tool called in a script waits 50 s for approval but the script stops at 30 s, so it can never be approved in that run [code] (TR-011) | fixed, change 002 |

## Questions

None yet.

## How to test it

Checklist: [00-smoke.md](checklists/00-smoke.md) row S-10. Tests: `packages/core/test/code-sandbox.test.ts`,
`execute.test.ts`, `code-api.test.ts`, `apps/cli/test/exec.test.ts`, `apps/web/test/code-mode.test.tsx`. Test data:
the fixture servers.

## Not yet checked

A Tester script walked by the smoke checklist on 2026-12-10 ([run](../runs/2026-12-10-smoke.md)) [observed]. Not run by a real model.

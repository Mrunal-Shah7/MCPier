# 05. Approvals and firewall

_2026-12-10. Made from the code and README.md; SPEC.md does not describe either. Marks: see
[README.md](README.md)._

## Planned changes

| Change | Kind | What will change | Triage | State |
|---|---|---|---|---|
| [034](../changes/034-own-skills/spec.md) | full | Skills of the owner's own are read before they are saved | TR-079 | built (`feature/own-skills`) |
| [028](../changes/028-server-skills/spec.md) | full | The firewall also reads skills and instructions of servers | TR-071 | built (on `development`) |
| [029](../changes/029-tool-change-review/spec.md) | full | The firewall's rules also read changed and new tool definitions, for the owner | TR-073 | built (on `development`) |
| [025](../changes/025-debug-run-fixes/build.md) | light | The debug run's bugs | TR-059 to TR-066 | built (`fix/debug-run-59`) |
| [013](../changes/013-redesign-features/build.md) | full | Pending approvals also listed, and answerable, in the header's notifications drawer; Approvals and Firewall move to Settings → Security | TR-046 | merged (PR 31) |

## What it is for

Two guards on tool calls: risky tools wait for the user's OK (approvals), and every tool result is read for
prompt injection before the model sees it (firewall).

## Who uses it, and where

- **People:** the user (answers prompts in the chat or the dashboard; sets the modes); the model (sees the notes
  and errors).
- **Screens:** an approval card on every dashboard page (`apps/web/src/components/approval-prompts.tsx`), and the
  same card in the notifications drawer (`components/notifications.tsx`); Settings → Security → Approvals and
  Firewall (`apps/web/src/pages/settings.tsx`) [code]
- **CLI:** `mcpier settings set approvals.mode …`, `mcpier settings set firewall.mode …` [code; README.md]
- **Backend:** `packages/core/src/approvals/service.ts`, `gateway/approval-routes.ts`, `meta/firewall.ts`;
  schema `packages/shared/src/approvals.ts`, `firewall.ts` [code]

## How it works

- **Approval modes** (`approvals.mode`): `off` (default), `destructive` (tools with `destructiveHint: true`),
  `writes` (every tool without `readOnlyHint: true`), `all`. `approvals.neverAsk` and `approvals.alwaysAsk` (full
  tool names) override the mode, `neverAsk` first (`packages/shared/src/approvals.ts`) [code].
- **Asking:** a client that supports MCP elicitation is asked in the chat (Approve once, Always approve, Deny);
  any other client, and code-mode scripts, wait for an answer in the dashboard for `approvals.waitSeconds`
  (50 by default) [code].
- **Pending requests** and "always" approvals are kept in memory only: a restart forgets them. A request stays
  open, and an approval usable, for 10 minutes (`APPROVAL_TTL_MS`); at most 50 open at once, the oldest denied for
  a new one (`APPROVAL_MAX_PENDING`). An approval covers exactly the arguments shown (a stable hash of the
  arguments) (`packages/core/src/approvals/service.ts`) [code].
- **API:** `GET /api/approvals`, `POST /api/approvals/:id` (`approve`, `always`, `deny`),
  `DELETE /api/approvals/always` [code].
- **Firewall modes** (`firewall.mode`): `off`, `warn` (default: hidden characters removed and a note in front of
  the result saying it is data), `block` (the result is held back and the model gets an error; the call log keeps
  the original, marked blocked). `firewall.trustedServers` skip the scan (`packages/shared/src/firewall.ts`,
  `packages/core/src/meta/firewall.ts`) [code].
- **Firewall rules:** `hidden_text` (Unicode tag characters, bidi overrides, runs of zero-width characters),
  `override`, `role_markup`, `concealment`, `tool_steering`, `exfiltration`; pattern-based and deliberately
  narrow [code].

- **One approval, one call:** Approve once with several identical calls waiting releases one of them; the others
  keep waiting on the same request. "Always approve" releases all [tested: `approvals.test.ts`, TR-012].
- **Upstream rounds:** when an approved call's server asks a question of its own, MCPier's signed state carries a
  one-time ticket (`grantRound`, memory only, at most 1,000); the retry uses it up, and a replayed state is
  refused [tested: `meta-tools.test.ts`, TR-013].

## Rules it enforces

- Every tool call goes through approvals and the firewall, whatever the path (`call_tool`, a script, a card)
  [code].
- An approval never outlives a restart [code].
- Arguments shown in the dashboard card are redacted [code; README.md].

## Since change 025

- An unanswered request ends on time and the dashboard hears of it [tested: `debug-run.test.ts`].

## Since change 026

- An approval, a pending request and "Always approve" cover one account. The question, the card and Settings name it
  when the server has several; `DELETE /api/approvals/always` takes `&account=` [tested: `debug-run-behaviour.test.ts`,
  `approvals.test.tsx`]. `alwaysAsk` and `neverAsk` still cover every account [code].
- `role_markup` flags "System:" or "Assistant:" only when an order to the model follows on that line or the next
  (`roleOrder`); `tool_steering` needs a `server__tool` name, or "the tool" with "now" or "immediately"; `concealment` needs
  the hidden thing to be this text, the call or the instruction [tested: `firewall.test.ts`].

## Since change 029

- The rules also read the definition of each new or changed tool, its name, property names and schemas included
  (`scanDefinition`), and again without invisible characters, so one of them cannot split a phrase the rules know.
  A finding is shown to the owner with its passage; it holds nothing back. With the firewall `off`, or for a trusted
  server, it is not shown [tested: `tool-changes.test.ts`, `tool-changes-gateway.test.ts`; walked].
- `revealHidden` writes invisible and control characters out as `[U+200B]` wherever changed text is shown. It covers more than
  `hidden_text` does: single zero-width characters and direction marks too [tested: `changes.test.ts`].

## Since change 028

- The rules read each skill's frontmatter and file names when it is listed, each file when it is read, and a server's instructions. In
  `warn` and `block` alike a finding switches that skill off until the owner switches it on, and leaves the instructions out
  [tested: `skills.test.ts`, `skills-gateway.test.ts`].
- With the firewall off, or a trusted server, nothing is read; turning it on reads what is kept before any client is answered
  [tested: `skills.test.ts`].
- The files of a skill are read one by one: a finding in the second comes after the first was delivered [code].
- Loading a skill grants nothing: its tools go through approvals and the firewall like any other [code].

## Since change 034

- Every file of a skill the owner adds is read before it is saved, in any mode of the firewall. With a finding, saving needs a second yes, which
  holds for exactly these findings in these files; other rules or another text switch it off again [tested: `own-skills.test.ts`, `skills-page.test.tsx`].

## Problems found

| # | Problem | Status |
|---|---|---|
| 1 | One dashboard approval runs every identical call that joined the request [code] (TR-012) | fixed, change 002 |
| 2 | An approved call's signed state can be replayed for 15 minutes [code] (TR-013) | fixed, change 002 |
| 3 | An approval's 10 minutes count from the request, not from the approval [code] (TR-015) | fixed, change 005 |
| 4 | "system" followed by 100,000 spaces in a result held the gateway for about 15 seconds [observed] (TR-067) | fixed, change 026 |

## Questions

None open. SPEC.md is the statement of intent (owner, 2026-12-10); it does not describe approvals or the firewall (its section 1 still says "No approval prompts") yet, so README.md and this review stand in for it until the owner updates SPEC.md (T-004).

## How to test it

Checklist: [00-smoke.md](checklists/00-smoke.md) row S-11. Tests: `packages/core/test/approvals.test.ts`,
`approvals-gateway.test.ts`, `firewall.test.ts`, `apps/web/test/approvals.test.tsx`, `firewall.test.tsx`. Test
data: fixture tools with destructive and read-only hints (`packages/test-fixtures/src/tools.ts`).

## Not yet checked

The default modes (Off, Warn) seen in Settings on 2026-12-10 [observed]; no approval or block was triggered. In-chat approval with a real elicitation-capable client not tried in this setup.

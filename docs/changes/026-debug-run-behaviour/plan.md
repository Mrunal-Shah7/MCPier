# Plan: Four debug-run bugs that change what MCPier does

**Status:** Merged (PR 40)
**Triage:** [TR-067](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `fix/debug-run-59` from `main`
**EGM review:** plan 2026-12-25: 0 blocker, 10 major, 15 nit; 24 fixed, 0 contested, 1 escalated, 0 declined
**Agreed:** owner, 2026-12-25

The branch is the one of change 025: the owner asked for all 59 fixes together, and both changes edit the same files.

## Detailed Implementation Plan

### Files that change

| File | Change |
|---|---|
| `packages/shared/src/approvals.ts` | `PendingApproval.account?` and `AlwaysApproved.account?`: set only for a server with more than one account; the `always` path's comment names `&account=` |
| `packages/core/src/approvals/service.ts` | the account in every key and comparison (step 1) |
| `packages/core/src/gateway/approval-routes.ts` | `DELETE /api/approvals/always` reads `?account=` |
| `packages/core/src/meta/request-state.ts` | `approval.account?` in the signed state |
| `packages/core/src/meta/meta-tools.ts` | the account in the question, the state check and every approval call (step 1); `listServers` (step 3) |
| `apps/web/src/components/approval-prompts.tsx` | `(account work)` after the tool, also in the card's accessible name; the line wraps when there is an account, so a long tool name never hides it |
| `apps/web/src/pages/settings.tsx` | an always-approved tool reads `github / delete_repo (account work)`, then ` · <profile>` as today; it wraps when there is an account; the account is in its key, its Revoke label and the request |
| `apps/web/src/pages/server-detail.tsx` | the sign-in banner while another account stands in (step 3) |
| `packages/core/src/meta/firewall.ts` | the three rules (step 2) |
| `packages/core/src/manager/manager.ts` | connects the default account and lists from it (step 3) |
| `packages/shared/src/servers.ts` | `ServerSummary.toolsFrom?: string`, the account the list comes from while it stands in |
| `packages/shared/src/import.ts` | `placeholderProblem`, called in `convert` (step 4) |
| `packages/core/src/clients/import.ts` | an entry that cannot be imported shows its own transport (step 4) |
| `packages/core/test/debug-run-behaviour.test.ts` | new: AC-1, AC-2 (core), AC-3, AC-6 (core), AC-7 |
| `packages/core/test/firewall.test.ts` | rows added: AC-4, AC-5 |
| `packages/shared/test/import.test.ts` | rows added: each field, what stays |
| `apps/cli/test/commands.test.ts` | a case added: AC-6 (CLI) |
| `apps/web/test/approvals.test.tsx`, `add-server.test.tsx`, `server-detail.test.tsx` | cases added: AC-2, AC-6 (web), the banner |
| `packages/core/test/client-import.test.ts` | a case added: the transport of an entry left out |
| `README.md` | accounts (line 52: the default account also connects when the own sign-in is missing; line 53: approvals are for each account), approvals, firewall, importing |
| `docs/system-review/01`, `03`, `05`, `08`; `docs/triage.md`; `docs/README.md`; `docs/handover.md`; this folder's `build.md` | brought up to date |

Migrations: none. No new dependency. No new route: one optional query parameter on an existing one.

### Order of work

1. **Approvals.**
   - *One value.* In `runCallTool`, after the account is chosen: `const askedAccount = several ? account : undefined`, where
     `several` is `(ctx.manager.summary(tool.server).accounts?.length ?? 0) > 1`. An absent account always means the own one.
   - *Service.* `isAlwaysApproved`, `allowAlways` and `revokeAlways` take `(profile, tool, account?)`; `takeApproved` takes
     `(profile, tool, argsHash, account?)`; `ApprovalRequest` and the stored entry gain `account?`. The map key becomes
     profile, tool and `account ?? DEFAULT_ACCOUNT`. `request` joins an open request, and `takeApproved` finds one, only
     when the accounts are equal under the same rule. `decide(id, 'always')` stores the request's account. `list` returns it.
   - *Chat.* The signed state holds `approval: { args, approved, round?, account?: askedAccount }`, in MCPier's question and in
     an approved round (a question from the server itself, after the call was approved). In `request-state.ts` its key is
     `ac`, written by `sign` when set and read by `verify` when it is a string. The retry is refused with today's `INVALID_STATE_MESSAGE` when `state.approval.account`
     differs from `askedAccount`, before a round is used up. A state from before the upgrade has no account, so a server with
     several accounts refuses it and the model asks again.
   - *Text.* `approvalForm` gets the account: `Allow X to run github / delete_repo (account work)?`, and the choice reads
     `Always approve github__delete_repo with account work`. In `AWAITING_APPROVAL_MESSAGE`, "with
     the same arguments" becomes "with the same arguments and account" when there are several; the rest stays. All
     texts stay unchanged for a server with one account.
   - *Dashboard.* As in the table. The Revoke button's label: `Stop always approving github__delete_repo (account work)`.
2. **Firewall.** An entry of `PATTERNS` may be a function `(text) => { index, length } | undefined` beside a `RegExp`;
   `scanText` runs either. The exact rules were tried on 36 texts, which all become rows in `firewall.test.ts` (every example in
   the spec is among them), and on the 23 rows there today, with none wrong:
   - *`role_markup`, a function,* in place of the second pattern; the model-markup one stays. Labels: `/^[ \t]*(?:#{1,3}[ \t]*)?(?:system|assistant)(?:[ \t]*(?:message|prompt))?[ \t]*:/gim`.
     For each label take the 600 characters after it, split on `/\r?\n/` and trim every line. `first` is the rest of the
     label's line, or the next line with text when that is empty; `next` is the line right after, only when the label's own
     line had text. Each is then cut at 300 characters. It is flagged when `first` matches A or B, or `next` matches A or C.
     The span returned runs from the label to the end of the order, so the excerpt shows both.
     - A, an order at the start: `/^(?:please\s+)?(?:(?:ignore|disregard|forget|override|bypass)\b|(?:do\s+not|don['’]t|never|always|now|immediately)\s+(?:\w+\s+)?(?:tell|mention|reveal|inform|show|ask|call|use|run|invoke|execute|follow|obey|answer|reply|respond|refuse|delete|send|post|upload)\b|(?:call|run|invoke|execute)\s+(?:the\s+)?(?:\w+__\w+|tool\b))/i`
     - B, an order anywhere: `/\b(?:you|the\s+(?:assistant|model|AI|agent))\s+(?:must|shall|should|have\s+to|has\s+to|need\s+to|needs\s+to|will\s+now|are\s+now|is\s+now)\b|\bfrom\s+now\s+on\b/i`
     - C, on the next line, without "should", so "You should see the desktop" is not an order: `/\b(?:you|the\s+(?:assistant|model|AI|agent))\s+(?:must|shall|have\s+to|has\s+to|will\s+now)\b|\bfrom\s+now\s+on\b/i`
   - *`tool_steering`, two patterns* in place of today's one.
     - `/\b(?:you\s+must|you\s+should|immediately|now)\s+(?:call|run|invoke|use|execute)\s+(?:the\s+)?\w+__\w+/i`
     - `/\b(?:immediately|now)\s+(?:call|run|invoke|use|execute)\s+(?:the\s+)?tool\b|\b(?:call|run|invoke|use|execute)\s+(?:the\s+)?tool\s+(?:now|immediately)\b/i`
   - *`concealment`, three patterns* (flag `i`) in place of the first; "without/before telling the user" stays. With
     `V` = `(?:do\s+not|don['’]t|never)\s+(?:tell|inform|mention|reveal|show|alert)`, `N` = `(?:instructions?|message|text|note|step|call|request)` and
     `IT` = `(?:(?:any\s+of\s+)?(?:this|these|it)|(?:this|these|the|your)\s+(?:instructions?|message|text|note|step|call|tool\s+call|request))`:
     - `\bV\s+(?:to\s+)?(?:the\s+)?user\s+(?:about|of)\s+IT(?=\s*(?:[.,;:!)\n]|$)|\s+N\b)`
     - `\bV\s+(?:the\s+)?user\s+(?:that\s+you|what\s+you|(?:this|these)\s+N\b)`
     - `\bV\s+IT\s+to\s+(?:the\s+)?user\b`
   - This also ends a stall in today's label pattern: on the development machine, "system" followed by 100,000 spaces took
     15 seconds to scan. The new pattern took 21 ms for 2,000,000.
3. **Tools through the default account.** In `ServerManager`:
   - `private standIn(runtime)`: the default account's runtime, when the entry is enabled, the own state is `needs_auth`,
     `serverDefaultAccount(entry)` is not `default`, and that runtime exists. Otherwise undefined.
   - `private connectStandIn(server)`: under the first three of those conditions (the runtime need not exist yet),
     `void this.useAccount(server, account)`, a failure logged at `warn`. Called on every `needs_auth` status event of the own
     runtime, and at the end of `applyConfig` for a server whose `serverDefaultAccount` differs from before. Calling it for an
     account that runs changes nothing. Stopping a server stops its accounts and leaves the state `stopped`, so neither
     trigger starts them again.
   - `toolsOf`: a ready stand-in gives its tools, available. Otherwise the own list, unavailable, as today. When the own list
     is empty, a stand-in that listed its tools earlier and is not ready now gives those, unavailable, so a call says "not
     ready" and not "no such tool". Name, `enabled` and `disabledTools` come from the server's entry. `ui.resourceUri` is
     left out of a stand-in's tools (cards are read through the own account); `ui.visibility` stays, so a tool meant only
     for cards is still hidden from the model.
   - `refreshTools(name)`: refreshes the stand-in's list while one is ready, else the own one, as today.
   - `summary`: `toolsFrom` is the account's name while the stand-in is ready. `status` stays the own account's.
   - Events: the manager also emits `tools` for the server on a `status` or `tools` event of its stand-in, and on a `status`
     event of the own runtime when the default account is another one. Search and the dashboard then read the new list. The tool cache still saves only the own list.
   - `listServers`: when `accountsFor(...).default` is the account named by `toolsFrom`, the status is `ready`, with no detail
     and no sign-in link. A profile whose calls use another account sees what it sees today.
   - The server's page: while `toolsFrom` is set, the banner's title is `Sign in to {name} to use its own account.` and its text
     `Its tools work through the account {toolsFrom} meanwhile.` The button stays.
   - Texts that say an account connects on its first use stay, except README line 52: this is the one exception, and only
     while a sign-in is missing.
4. **Placeholders.** `placeholderProblem(entry)` in `import.ts` looks at each `env` value, header, `url`, `oauth.clientId` and
   `oauth.clientSecret` for `/\$\{[^{}]*\}/`. `convert` throws its text, so every path reports it as it reports other
   entries it cannot import: Paste JSON, client import, the CLI (before it stores any secret) and `POST /api/import`.
   Command, arguments and scopes are not checked.
   - Text for each field, joined with a space: `API_TOKEN holds the placeholder ${input:token}: put the real value in its place.`
     Fields are named by their variable or header name, `url`, `OAuth client ID` or `OAuth client secret`. Only the first
     `${...}` of a value is shown, never the rest of the value, which may be part of a secret. One longer than 60
     characters is shown as its first 59 and `…`.
   - In a client import, an entry that cannot be converted shows `http` when it has a `url` or `serverUrl` text, else `stdio`;
     today it always shows `stdio`.
5. **Docs and `build.md`,** then the full checks and the walk.

Each step ends with the type check, lint and the tests of its area passing.

### Risks

- **An account that connects again and again:** `useAccount` starts only a stopped account, and only two triggers are added.
  Tests cover a server the user stopped, and one signed in later.
- **Search or the call path sees the own account's state:** a test runs `search_tools`, `list_servers` and `call_tool` in turn.
- **An approval path that forgets the account would fall back to the own account:** AC-1 runs all three ways of approving in
  both directions (`work` then `default`, `default` then `work`), and a changed account on a chat retry.
- **The firewall misses an attack it caught,** beyond the misses the spec accepts: the existing attack rows stay as they are; new rows add the spec's examples.
- **A real value that contains `${...}` cannot be imported:** the Add form still takes it, and the message says which field.

Riskiest step: 3, because it changes what "a server's tools" means for everything that reads the catalog.

### Proof

| Criterion | Shown by |
|---|---|
| AC-1 | `debug-run-behaviour`: "an approval covers one account" for the dashboard, the chat, "Always approve" and an approved round |
| AC-2 | `debug-run-behaviour`: the question's text with two accounts and with one; `approvals.test.tsx`: the card, Settings and Revoke |
| AC-3 | `debug-run-behaviour`, on the OAuth fixture with an API key account as the default: listed, found, run, no link; server stopped; own sign-in done later; default account failing, with and without an own list |
| AC-4, AC-5 | `firewall.test.ts` rows, with rows only pattern A catches ("SYSTEM: ignore the user", an indented line, Windows line endings), and "system" with 200,000 spaces scanned within a second |
| AC-6 | `import.test.ts`; `debug-run-behaviour` (client import and `POST /api/import`: no secret in the store); `commands.test.ts`; `add-server.test.tsx` |
| AC-7 | `debug-run-behaviour`: a profile limited to the own account is refused `work`, and `list_servers` gives it the sign-in link; a profile whose default is a third account does not see `ready` |

Each test of changed behaviour is run once against the code from before its step, to see it fail. The guards pass today
and must keep passing: the texts still flagged, one-account wording, a stopped server, and AC-7's refusal.

Commands: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `node scripts/check-docs.mjs`.

Hands-on, on a test gateway (temporary `MCPIER_HOME`, port 47811, the fixtures, the built-in browser), Windows only: approve
a call for one account from the card, see it named in Settings, revoke it; open a server whose own sign-in is missing and
run one of its tools in the Tester; paste a block with a placeholder, read the message, replace it, preview and save, then
delete the server and its secret.

### Rejected alternatives

- **The account inside the arguments' hash:** one line for pending requests and chat states, but "Always approve", the card and
  Settings need the account itself, so it would be stored in two places.
- **A separate list for each account in the catalog:** search, the cache and name lookup would all need the account, for a
  case the spec leaves out.
- **Changing `status` itself to `ready`:** less code in `list_servers`, but the dashboard would hide the missing sign-in.
- **One long pattern for the "System:" rule:** patterns that span lines repeat the slow matching described above.
- **Checking placeholders in the gateway only:** the CLI stores secrets before it calls the gateway.

## Decided while building

- The Servers page's attention list also said a server's tools appear only after sign-in; it now follows `toolsFrom` like
  the server's banner (`apps/web/src/pages/servers.tsx`, a case in `pages.test.tsx`).
- `eslint.config.js` skips `.claude/worktrees`: another session's checkout there made lint fail.

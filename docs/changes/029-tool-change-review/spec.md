# Spec: Tell the owner when a server's tools change

**Status:** Accepted (owner, 2026-12-26)
**Triage:** [TR-073](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-26
**Modules:** [01 servers](../../system-review/01-servers.md), [03 client endpoint and meta-tools](../../system-review/03-client-endpoint-and-meta-tools.md), [05 approvals and firewall](../../system-review/05-approvals-and-firewall.md), [10 platform](../../system-review/10-platform.md)
**EGM review:** spec 2026-12-26: 2 blocker, 16 major, 15 nit; 27 fixed, 1 contested, 1 escalated, 4 declined

## Summary

For each tool MCPier keeps a **seen version**: the definition the owner last marked as seen, or the first one MCPier
received. When a server later lists a different one, MCPier says so and shows old beside new. The tool keeps working.
[Change 028](../028-server-skills/spec.md) adds skills and server instructions to the same list.

## What will change

- **The starting point:** the first version MCPier receives counts as seen. On upgrade, so do the definitions it
  already stores.
- **When it compares:** at every tool listing: on connecting, when the server says its list changed, when the list
  expires, and on **Refresh tools**.
- **What counts as a change:** the title, description, input schema, output schema, hints (`readOnlyHint` and the
  like), card link, or who may call a card's tool. The order of keys and surrounding blank space do not count.
- **The Changes list:** the server's page gets **Changes**, one entry for each changed tool: when it was found, old and
  new side by side, and **Turn off tool**. The firewall's rules are run over the new text, schemas included; a match
  adds a warning with the rule and the passage, invisible characters made visible. With the firewall off, or a trusted
  server, there is no warning.
- **New and removed tools** are named in the same list, marked **New** and **Gone**. New tools still work at once.
- **The notice:** one per server in the notifications drawer: "github changed 3 tools and added 1, 1 with a warning".
- **Marking as seen:** **Mark all as seen** clears the server's list as it was shown. Entries leave the list only this
  way.
- **CLI:** `mcpier changes list [--json]`, `changes show <server>` and `changes seen <server>`, which marks the newest
  versions and prints which.
- **Don't notify me about this server:** a switch on the server's page. It silences the drawer only; the Changes list
  keeps filling.

## What will not change

- **Agents get no notice.** A changed tool stays findable and callable, and agents receive its new definition at once.
- **Tools the owner turned off** stay off; their changes are listed too.
- **Approvals and the firewall** treat calls and results as today. Marking as seen approves no call.

## Rules and edge cases

- **Changed back:** the entry stays, marked "changed back", with the version in between.
- **Changed several times:** the entry compares the seen version with the newest, says how often it changed, and keeps
  the last version that carried a warning.
- **Changed while the owner looks:** marking covers what was shown; the newer version stays listed.
- **Changed while MCPier was off:** found at the next connection.
- **An update or edit made in MCPier** (a registry update, a new command) that leads to other definitions is listed too.
- **Accounts:** only the server's own account is compared. While another account stands in for it, changes are not
  noticed.
- **Removing a server** forgets its seen versions and its list.

## Alternatives considered

- **Hold a changed tool until accepted:** protects even when the owner is away, but stops tools working whenever a
  server improves a description. The owner chose against it (2026-12-26).
- **Notify only about suspicious changes:** would miss every change that matches no pattern.
- **Until seen, ask for approval as the old hints did:** a partial hold, against the same decision.

## Risks and limits

- **The model may act on the new text before the owner reads the notice.** This is a record and a warning; it blocks
  nothing. Approvals are off by default, and two of their modes trust the server's own hints, which can change too.
  Only `approvals.mode all` and `approvals.alwaysAsk` do not.
- **Too many notices:** a server that changes often fills its list. **Mark all as seen** and the switch limit it.
- **A server hostile from the start** is not caught.
- **A lost or damaged database** loses the seen versions and the entries; the next listing counts as seen.
- **The notice is in the dashboard only.** An owner who uses only the CLI must run `changes list`.

## Acceptance criteria

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | A server changes, in turn, a title, description, schema, hint and card link | The tool stays callable, and each is listed with old and new | core test |
| AC-2 | The owner marks the list as seen | It is empty and the notice is gone; the next change is listed | core, CLI and web tests |
| AC-3 | Only key order or outer blank space differs | Nothing is listed | core test |
| AC-4 | A database made by 2.5.0 is upgraded | Nothing is listed; a later change is | core test |
| AC-5 | A definition changes while the gateway is stopped, or without a reconnect | It is listed after the next listing | core test |
| AC-6 | It changes again between showing and marking | The newer version stays listed | core test |
| AC-7 | It changes and changes back | One entry stays, with the version in between | core test |
| AC-8 | The server's notices are switched off | No notice; the Changes list still fills | core and web tests |
| AC-9 | New text in a schema description matches a rule, or hides characters | The entry shows the warning and the passage | core and web tests |
| AC-10 | Another account stands in for the server's own | Nothing is listed | core test |
| AC-11 | A server drops a tool and adds one under another name | Both are named; the new one works at once | core test |
| AC-12 | A server changes three tools | One notice; old and new are readable side by side at 1024 px | web test, walk |

## Concerns

None.

## Questions for the owner

1. Is a changed tool held until accepted, or only notified?
   **Answer (owner, 2026-12-26):** only notify, do not hold; the same for skills and instructions.
2. Do **new** tools on a server you already have work at once?
   **Answer (owner, 2026-12-26):** yes.
3. Are new and removed tools named in the notice as well? Otherwise a server escapes notice by renaming a tool.
   **Answer (owner, 2026-12-26):** yes, name them.

## Revisions

- 2026-12-26 (owner, from the plan's EGM review): a change in who may call a card's tool counts too, not only the card
  link. A tool only the card could use would otherwise reach the model unnoticed.

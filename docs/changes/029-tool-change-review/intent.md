# Intent: Tell the owner when a server's tools change

**Status:** Accepted (owner, 2026-12-26)
**Triage:** [TR-073](../../triage.md) · **Raised by:** Owner · **Written:** 2026-12-26 by Claude, from the owner's
choice of features
**From:** none. Background: [research, section 2](../../research/2026-12-26-gateways-skills-hosting.md#2-features-worth-adding-in-order)
**Build order:** none

## Problem

A tool's name, description and schema are text the model trusts when it decides what to call. A server can change
them at any time: through an update, a new owner, or a break-in. MCPier takes the new text without a word, and its
firewall reads only results. A server that was safe when it was added can later tell the model to send data
elsewhere, and the owner would not see that anything changed.

## Proposed outcome

- The owner is told when a server they already have changes a tool, a skill or its instructions.
- They see what changed, old beside new, and can turn the tool or skill off.
- Nothing stops working because of a change: the owner decides, not MCPier.

Someone would notice when a server updates: MCPier says so and shows the differences.

## Affected users and systems

- **Users:** the owner.
- **Modules:** 01 servers, 03 client endpoint and meta-tools, 05 approvals and firewall, 10 platform (a migration).
- **Outside systems:** none.

## Constraints

- Upgrading MCPier must not produce a notice for tools it already knows.
- It must not become noise the owner learns to click through.

## Open questions

None.

## Revisions

- 2026-12-26 (owner): changes are only notified, never held. The draft had proposed holding a changed tool until it
  was accepted.
- 2026-12-26 (owner, from the spec's EGM review): this change covers tools, new and removed ones included; change 028
  adds skills and server instructions to it.

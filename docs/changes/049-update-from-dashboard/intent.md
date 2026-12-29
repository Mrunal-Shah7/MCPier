# Intent: Update MCPier from the dashboard

**Status:** Accepted (owner, 2026-12-29)
**Triage:** [TR-101](../../triage.md) · **Raised by:** Owner · **Written:** 2026-12-29 by Claude
**From:** none
**Build order:** none

## Problem

The dashboard says that a newer version is there and shows a command. To update, the owner opens a terminal, stops MCPier, runs npm and starts it again.

## Proposed outcome

One button in the dashboard updates MCPier and brings it back.

## Affected users and systems

- **Users:** everyone who installed MCPier with npm
- **Modules:** [10 platform](../../system-review/10-platform.md)
- **Outside systems:** npm

## Constraints

- Nothing is updated without a click.
- A failed update leaves a running MCPier.

## Open questions

None.

## Revisions

None.

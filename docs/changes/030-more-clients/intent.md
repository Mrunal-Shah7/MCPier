# Intent: Apply and Import for more clients

**Status:** Accepted (owner, 2026-12-26)
**Triage:** [TR-074](../../triage.md) · **Raised by:** Owner · **Written:** 2026-12-26 by Claude, from the owner's
choice of features
**From:** none. Background: [research, section 2](../../research/2026-12-26-gateways-skills-hosting.md#2-features-worth-adding-in-order)
**Build order:** none

## Problem

MCPier sets up five clients by itself: Claude Desktop, Cursor, VS Code, Codex and Claude Code. Someone who uses
Windsurf, Cline or OpenCode must find the config file and paste an entry by hand, and cannot bring that client's
servers over. Similar projects support many more clients.

## Proposed outcome

Windsurf (now named Devin), Cline and OpenCode work like the five: found on the Clients page, set up with a preview
and a backup, undone, and their servers imported.

## Affected users and systems

- **Users:** people who use one of these clients.
- **Modules:** 08 clients and registry.
- **Outside systems:** the three clients' own config files.

## Constraints

- The safety of today's writes stays: preview, backup, read-back, undo, and comments and formatting kept.
- Tests never touch a real client's file, the new ones included.

## Open questions

None beyond those in the spec.

## Revisions

None.

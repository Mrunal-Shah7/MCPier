# Intent: Copilot as a client, and Grok Build's name

**Status:** Accepted (owner, 2026-12-28)
**Triage:** [TR-087, TR-088](../../triage.md) · **Raised by:** Claude · **Written:** 2026-12-28 by Claude
**From:** none
**Build order:** none

## Problem

VS Code retires its own agent ("Local harness") in February 2027, and with it the user `mcp.json` that Apply writes. Copilot, which replaces it, reads its own file, and VS Code does not move entries by itself. And Cursor is called Grok Build now, while MCPier says Cursor.

## Proposed outcome

MCPier sets up Copilot before the old way ends, and people find Grok Build under its name.

## Affected users and systems

- **Users:** people who use Copilot in VS Code or its CLI, or Grok Build
- **Modules:** [08 clients and registry](../../system-review/08-clients-and-registry.md)
- **Outside systems:** VS Code, GitHub Copilot, Grok Build

## Constraints

- Whoever still uses the old agent keeps what works.
- `mcpier apply cursor` and `vscode` keep working.

## Open questions

None.

## Revisions

None.

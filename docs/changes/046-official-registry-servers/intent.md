# Intent: Official servers first in the registry

**Status:** Accepted (owner, 2026-12-29)
**Triage:** [TR-098](../../triage.md) · **Raised by:** Owner · **Written:** 2026-12-29 by Claude
**From:** none
**Build order:** none

## Problem

Searching the MCP registry for "github" shows many servers of strangers and not GitHub's own. Looked up on 2026-12-29: more than 3,000 names hold "github", because everything published with a GitHub account is called `io.github.<account>/…`. MCPier reads the first 300 by name, and GitHub's own is far behind them.

## Proposed outcome

The official server of a product is the first result, and recognisable as official.

## Affected users and systems

- **Users:** the owner, adding servers
- **Modules:** [08 clients and registry](../../system-review/08-clients-and-registry.md)
- **Outside systems:** the MCP registry

## Constraints

- "Official" must never be given to someone who only took a similar name.

## Open questions

None.

## Revisions

None.

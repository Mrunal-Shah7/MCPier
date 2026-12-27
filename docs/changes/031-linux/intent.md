# Intent: MCPier on Linux

**Status:** Accepted (owner, 2026-12-26)
**Triage:** [TR-075](../../triage.md) · **Raised by:** Owner · **Written:** 2026-12-26 by Claude, from the owner's
request
**From:** none (SPEC.md describes Windows only). Needed by
[change 014](../014-hosted-gateway/intent.md)
**Build order:** none

## Problem

MCPier installs and runs only on Windows. The owner wants it on their VPS, which runs Ubuntu or Debian, so that it is
always on and all their devices can use it. Today `npm install` refuses there, and secrets, automatic start, file
protection and stopping servers all depend on Windows.

## Proposed outcome

On Ubuntu or Debian, `npm install -g mcpier-gateway` installs the same MCPier, one command makes it start with the
machine, and everything the README promises works there, except what only makes sense on Windows. On Windows nothing
changes.

## Affected users and systems

- **Users:** the owner on their VPS; anyone who wants MCPier on Linux.
- **Modules:** 10 platform, 02 sign-in and secrets, 01 servers, 08 clients and registry, 09 backup and restore.
- **Outside systems:** npm (the package's platforms), systemd.

## Constraints

- One package and one code base for both systems.
- It must work on a server without a desktop: no keyring, no browser, reached over SSH.
- Existing Windows installations, their data and their secrets are untouched.
- Tests never touch the owner's real services or data on either system.

## Open questions

None. The owner chose npm with a systemd service, no Docker image, and Ubuntu or Debian (2026-12-26).

## Revisions

None.

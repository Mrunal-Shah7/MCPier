# Intent: A backup with or without secrets

**Status:** Accepted (owner, 2026-12-28)
**Triage:** [TR-095](../../triage.md) · **Raised by:** Owner · **Written:** 2026-12-28 by Claude
**From:** none
**Build order:** none

## Problem

A backup of servers that use secrets always holds them, encrypted, and so always needs a passphrase. The owner asked: "when taking server backup, provide a choice to include secrets or exclude them".

## Proposed outcome

Whoever makes a backup chooses. Without secrets there is no passphrase, and the file can be shared as a description of a setup.

## Affected users and systems

- **Users:** the owner, moving or sharing a setup
- **Modules:** [09 backup and restore](../../system-review/09-backup-and-restore.md)
- **Outside systems:** none

## Constraints

- Someone who does nothing different gets the same backup as today.
- An older MCPier can restore the new file.

## Open questions

None.

## Revisions

None.

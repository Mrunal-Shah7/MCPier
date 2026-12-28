# Intent: Export the call log

**Status:** Accepted (owner, 2026-12-28)
**Triage:** [TR-094](../../triage.md) · **Raised by:** Owner · **Written:** 2026-12-28 by Claude
**From:** none
**Build order:** none

## Problem

The call log can be read in the dashboard only. Nobody can keep it, search it with other tools or hand a part of it on. The owner asked: "For the call logs, provide an export option for them too."

## Proposed outcome

What the Calls page shows can be saved as a file, for a program (JSON) or a spreadsheet (CSV).

## Affected users and systems

- **Users:** the owner, looking back at what clients did
- **Modules:** [06 call log and usage](../../system-review/06-call-log-and-usage.md)
- **Outside systems:** none

## Constraints

- Nothing leaves the computer. Secrets stay redacted.
- A long log must not fill the memory of the gateway.

## Open questions

None.

## Revisions

None.

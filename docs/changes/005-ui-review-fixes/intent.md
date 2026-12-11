# Intent: Fix what the dashboard review found

**Status:** Accepted (owner, 2026-12-11)
**Triage:** [TR-019 to TR-034](../../triage.md), with TR-007 to TR-010 and TR-015 · **Raised by:** owner · **Written:** 2026-12-11 by Claude
**From:** the walk in [runs/2026-12-11-ui-review.md](../../runs/2026-12-11-ui-review.md) and the owner's own report (TR-034)
**Build order:** none

## Problem

The 2026-12-11 review of every dashboard screen found fifteen problems (TR-019 to TR-033): pages that stall after
the registry tab, forms that accept or reject input without saying why, a missing command reported as a crash and
retried, error messages that name no cause, two pages counting the same calls differently, a tool search that
never says "nothing fits", a registry search that buries the official server, a tablet layout that crushes the
header, and wording slips. The owner added one more (TR-034): the Tools page's Search tab and Try a tool start
blank instead of listing the tools.

## Who it is for

The person running MCPier on their own computer, and the models that call `search_tools`.

## What good looks like

Every finding behaves as the review expected; the owner can open each page and see a list, a reason or a fix
where there was a blank, a guess or a dead end.

## Owner's words

"Fix all the found bugs uptill TR-033, along with a problem i found: In the tools and the tester section, show all
the tools by default instead of showing a blank page, and provide the user the options to search for a tool or
filter by the server." (2026-12-11)

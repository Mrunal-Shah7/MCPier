# Intent: Sign in another browser from the dashboard

**Status:** Accepted (owner, 2026-12-24)
**Triage:** [TR-057](../../triage.md) · **Raised by:** Owner · **Written:** 2026-12-24 by Owner, with Claude
**From:** none
**Build order:** none

## Problem

The dashboard opens signed in only in the default browser: `mcpier open` hands a one-time link to it. To use
another browser, or a private window (which forgets its sign-in when it closes), the owner has to run
`mcpier open --print-url` in a terminal and paste the link within 60 seconds. Nothing in the dashboard says this
is possible, and over Remote Control there may be no terminal at hand.

## Proposed outcome

Settings → Signed-in browsers has a **Sign in another browser** button. It makes a one-time sign-in link to copy
and paste into any browser or private window on this computer, which then opens the dashboard signed in.

## Affected users and systems

- **Users:** the owner, using the dashboard in several browsers or private windows.
- **Modules:** 10-platform (dashboard sign-in, Settings).
- **Outside systems:** none.

## Constraints

- The link stays local (127.0.0.1), single use and short-lived; the admin token never goes into it.
- Only a browser already signed in (or the CLI) can make one.

## Open questions

None: the owner chose the button under Settings, 2026-12-24.

## Revisions

None.

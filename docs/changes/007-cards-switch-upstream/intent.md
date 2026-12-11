# Intent: The cards setting also stops MCPier claiming cards to servers

**Status:** Accepted (owner, 2026-12-12)
**Triage:** [TR-040](../../triage.md) · **Raised by:** owner · **Written:** 2026-12-12 by Claude
**From:** opening the 2.1.1 release pull request through MCPier's GitHub server
**Build order:** none

## Problem

MCPier tells every server it connects to that it can show cards (MCP Apps), whatever the "Cards in the chat"
setting says. GitHub's server believes it: `create_pull_request`, `update_pull_request` and `issue_write` then
answer with a form for the user to submit, and do nothing until it is submitted. When the chat app shows no card
(Claude Code in the desktop app, through `call_tool` and through the tool's own name alike), the pull request is
never opened and nobody sees why. Turning cards off in Settings does not help today: it only stops MCPier passing
cards on to clients.

## Who it is for

Anyone whose chat app cannot show cards, or who would rather servers act than ask through a form.

## What good looks like

With "Cards in the chat" off, GitHub's `create_pull_request` called through MCPier opens the pull request and
returns its link, with no form in between.

## Owner's words

Asked to choose between a second upstream connection for calls that cannot show a card and making the Settings
switch also stop the claim to servers: "Settings switch." (2026-12-12)

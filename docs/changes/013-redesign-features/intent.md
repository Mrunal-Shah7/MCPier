# Intent: The features only the redesign prototype shows

**Status:** Accepted (owner, 2026-12-20)
**Triage:** [TR-046](../../triage.md) · **Raised by:** owner · **Written:** 2026-12-20 by Claude, for the owner
**From:** the owner's prototype `MCPier-redesign.html` (repository root, not committed)
**Build order:** none

## Problem

The owner's redesign (`MCPier-redesign.html`) is a working prototype with sample data. Its look is applied to
the dashboard by change 012 (TR-045), which changes no behaviour. The prototype also shows things the dashboard
does not do today:

- **Servers, list or grid:** a toggle between the table and a grid of server cards (name, description, status,
  transport, tools enabled, a 7-day call chart).
- **Servers, search:** a search box beside the filter that narrows the list by name, description or transport.
- **Notifications:** a bell in the header with a dot when something waits, opening a drawer that lists pending
  tool approvals (with Review), servers that need a sign-in (with Open server), and the gateway's status.
- **Refresh:** a header button that reloads the dashboard's data.
- **Screen index:** a button in the sidebar's foot (and the `?` key) that opens a list of every screen and state.

Trends against the previous period, also in the prototype, are not part of this change: the dashboard already
has them on Usage and the server page, and change 012 puts them on the Servers overview from the same numbers.

## Proposed outcome

- Servers can be shown as a table or a grid; the choice holds while the tab is open.
- Typing in the Servers search box narrows the list at once, with the filter's counts unchanged.
- The bell shows a dot when an approval or a sign-in is waiting; its drawer lists each with the action that
  settles it, and empties as they are settled (live, as the rest of the dashboard).
- Refresh reloads every list and number on the page, and says so.
- (If kept, see question 4) the screen index opens a list of the dashboard's pages and dialogs.

## Affected users and systems

- **Users:** the owner, watching and managing the gateway in the dashboard.
- **Modules:** 01-servers (list, grid, search), 05-approvals-and-firewall (approvals in the drawer),
  02-sign-in-and-secrets (sign-ins in the drawer), 10-platform (the shell).
- **Outside systems:** none.

## Constraints

- No inline scripts or styles (the dashboard's CSP); every new control reachable by keyboard.
- The header's existing pills ("N of M ready", "needs attention", the update notice) and the Servers attention
  panel stay until the drawer replaces what they say, if it does.
- The look follows change 012.

## Open questions

Answered by the owner, 2026-12-20:

1. Grid or table: **remembered across visits**, stored by the gateway as the theme is.
2. Notifications: the drawer also carries **crashed servers** (and an available update and config problems), and
   **the header pills go away**.
3. Refresh: **a manual Refresh button is still wanted.**
4. Screen index: **left out.**
5. Settings and Clients: **move to tabs in this change.**

## Revisions

- 2026-12-20: questions answered by the owner; Screen index dropped; Settings and Clients tabs added to the
  scope.

# Spec: The features only the redesign prototype shows

**Status:** Accepted (owner, 2026-12-20)
**Triage:** [TR-046](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-20
**Modules:** [01 servers](../../system-review/01-servers.md) (list, grid, search),
[10 platform](../../system-review/10-platform.md) (the shell, Settings, a new setting),
[05 approvals and firewall](../../system-review/05-approvals-and-firewall.md) (approvals in the drawer),
[08 clients and registry](../../system-review/08-clients-and-registry.md) (the Clients tabs)
**EGM review:** skipped (owner, 2026-12-20): owner chose to skip; no reason given

## Summary

The Servers page can show its servers as a table or a grid, remembered by the gateway, and has a search box. A
bell in the header opens a notifications drawer that lists everything waiting for the user, replacing the
header's pills. A Refresh button reloads the dashboard's data. Settings and Clients are split into tabs as in
the owner's prototype. Builds on change 012's look.

## What will change

- **Servers, table or grid:**
  - A two-option control **List | Grid** (icons with those names) beside the filter.
  - **Grid:** one card per server, in the same order and filter as the table: tile and name (a link to the
    server), its status badge, the description (two lines at most), or "No description", the
    transport (`stdio` / `HTTP`), "N of M tools enabled", and the 7-day call sparkline with its total (the same
    numbers as the table's Calls · 7d). The actions menu (the same items as the table row's) sits in the card's
    corner. Cards are 1, 2 or 3 per row by width (below 768 px, below 1280 px, above).
  - The choice is stored by the gateway as a new setting `serversView: "list" | "grid"` (absent: list), saved
    the moment it is picked, like the theme. It holds across visits, tabs and browsers of this gateway. A
    backup carries it as it carries every setting.
- **Servers, search:** a search box ("Search servers", placeholder "Search servers…") beside the filter. Typing
  narrows the table or grid at once to servers whose name, description or transport (`stdio`, `http`) contains
  the text, ignoring case. The filter's counts stay the counts of all servers. With no match:
  "No servers match "<text>"." and a **Clear search** button. The text is not kept when the page is left.
- **Notifications:**
  - A bell button in the header, "Notifications" (with a count when items wait: "Notifications, 3 waiting"),
    with a dot when at least one item waits.
  - It opens a drawer from the right (a dialog: Escape and a click outside close it, focus returns to the
    bell), titled **Notifications**, with these sections, each shown only when it has items, in this order:
    1. **Approvals:** each pending tool approval as the card shown today on every page (client, tool, arguments,
       Deny / Always approve / Approve). Answering it here removes it here and from the page.
    2. **Need sign-in:** each server whose status is `needs_auth`: tile, name, "Sign-in needed", and **Open
       server** (to its page, which has Sign in).
    3. **Not running:** each server that is `crashed` or `error`: tile, name, status, its last error line
       (one line, cut), and **Open server**.
    4. **Configuration:** the config problem and each config warning, as the banner says them, with **Open
       settings**. (The banners on the page stay.)
    5. **Update:** "MCPier <version> is available", the update command, and **Dismiss** (the same dismissal,
       per version, as today's notice).
    6. **Gateway**, always shown: "N of M servers ready" and the live-updates state (Live / Reconnecting /
       Offline).
  - With nothing waiting, sections 1 to 5 are replaced by "Nothing needs your attention."
  - The drawer's contents update live, as the rest of the dashboard.
- **Header:** the "N of M ready" pill, the "N need attention" link and the update notice are removed from the
  header (their content is in the drawer). The live-updates indicator, quick search and theme switch stay.
- **Refresh:** an icon button in the header, "Refresh data", that refetches every list and number the dashboard
  holds. While fetching, its icon turns and the button is disabled; afterwards a toast says "Data refreshed", or
  "Some data could not be refreshed" if any request failed.
- **Settings tabs:** **General**, **Tools & search**, **Security**, **Backups**, **System**, as a tab list under
  the title; the tab is in the address (`/settings?tab=tools`, `security`, `backups`, `system`; none is
  General):
  - General: Appearance, General, Call log, Cards in the chat.
  - Tools & search: Code mode, Search weights.
  - Security: Approvals, Firewall, CIMD.
  - Backups: Backup and restore.
  - System: About (version, updates), Start with Windows.
  - **Save changes** stays one button for the settings form (General, Tools & search and Security), shown on
    those three tabs. Changes made on one tab are kept when switching to another and saved together. A field
    with a problem on another tab marks that tab ("Security, 1 problem") and Save opens the first such tab.
- **Clients tabs:** **Applications**, **Manual setup**, **History** (`/clients?tab=manual`, `history`):
  - Applications: the client cards with Apply and Import, as today.
  - Manual setup: today's manual setup section. A card's **Manual setup** button opens this tab with that
    client chosen.
  - History: the change history (Undo) and each client's backups (Restore), side by side from 1024 px.

## What will not change

- The admin API, apart from the new `serversView` setting. No new route; no new database table.
- The floating approval cards on every page (the drawer shows the same approvals; answering either answers both).
- The config banners on the page, the Servers page's attention panel and the Servers filter.
- Quick search (Ctrl K). The prototype's **Screen index** is not built (owner, 2026-12-20).
- What each Settings and Clients section does and says; only where it sits.
- Old addresses: `/settings` and `/clients` open their first tab; an unknown `tab` opens the first tab.

## Rules and edge cases

- **No servers:** the List | Grid control and the search are hidden, as the filter is today.
- **Search and filter together:** both apply; the empty state names the search text.
- **Saving `serversView` fails** (the gateway is down): the view still changes in this tab, and the error
  toast says the choice could not be saved.
- **An unknown `serversView` in `config.json`:** the config check rejects it, as for `theme`
  (`must be "list" or "grid"`).
- **Many notifications:** the drawer scrolls; the bell's count is the total of sections 1 to 5.
- **Phone width:** the drawer is the full width; the Refresh and bell buttons stay in the header.
- **Refresh while live updates are down:** it still refetches; the toast says which happened.
- **Settings with unsaved changes**, leaving the page: as today (no change).

## Acceptance criteria

- AC-1: Picking Grid shows a card per server with the content above; reloading the page and opening it in
  another browser shows Grid; picking List shows the table. `GET /api/settings` returns
  `serversView: "grid"`.
- AC-2: Typing "doc" in the search shows only the servers whose name, description or transport contains it; the filter counts do not change; Clear search shows them all.
- AC-3: With a pending approval, a `needs_auth` server and a crashed server, the bell says "Notifications, 3
  waiting" and the drawer lists each in its section; approving in the drawer removes the approval from the
  drawer and from the page.
- AC-4: With nothing waiting, the drawer says "Nothing needs your attention." and shows the Gateway section; the
  bell has no dot.
- AC-5: The header shows no "ready" pill, "need attention" link or update notice.
- AC-6: Refresh refetches the dashboard's queries and shows "Data refreshed".
- AC-7: Settings opens on General; each tab shows its sections; `/settings?tab=security` opens Security; a
  change on General and one on Security are saved by one Save.
- AC-8: Clients opens on Applications; a card's Manual setup opens Manual setup with that client chosen;
  History shows Undo and Restore.
- AC-9: Keyboard only: the List | Grid control, search, bell, drawer, Refresh and every tab can be reached and
  used; Escape closes the drawer and focus returns to the bell.

## Concerns

- Settings has one form across three tabs: every field must stay mounted on hidden tabs so Save sends them.
- The update notice's tests (`apps/web/test/update.test.tsx`) find it in the header; they move to the drawer.

## Questions for the owner

None open.

## Revisions

- 2026-12-20 (while building): search and the grid card no longer use a server's command or URL: the server
  list (`ServerSummary`) does not carry them, and adding them would change the API, which this spec rules out.

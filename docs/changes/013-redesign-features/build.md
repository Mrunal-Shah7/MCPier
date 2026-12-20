# Build note: The features only the redesign prototype shows (TR-046)

Branch `feature/redesign`, shared with change 012 (TR-045). Built 2026-12-20, merged in PR 31, to the accepted [spec](spec.md)
and [plan](plan.md).

## Problem

The owner's prototype (`MCPier-redesign.html`) shows things the dashboard did not do: Servers as a grid, a
Servers search, a notifications bell and drawer, a Refresh button, a screen index, and Settings and Clients in
tabs. The owner answered the intent's questions on 2026-12-20: the grid choice remembered across visits; the
drawer also lists crashed servers and the header pills go; a manual Refresh; no screen index; the tabs in this
change.

## Change

- **Setting** (`packages/shared/src/config.ts`): `serversView: "list" | "grid"`, optional, absent means list;
  saved through the existing `PATCH /api/settings` like the theme.
- **Servers** (`apps/web/src/pages/servers.tsx`, new `components/server-card.tsx`, `lib/servers-view.ts`): a
  search box (name, description or transport; the filter counts unchanged; an empty state with Clear search)
  and a List / Grid control. The grid shows a card per server (tile, name, status, description or "No
  description", transport, tools enabled, 7-day calls and their sparkline, the actions menu), 1, 2 or 3 per
  row. The table and the grid are never both rendered.
- **Notifications** (new `components/notifications.tsx`): the bell in the header ("Notifications, N waiting",
  a red dot) opens a drawer from the right with Approvals (the same card as the floating one, so answering
  either answers both), Need sign-in, Not running (crashed or error, with the last error), Configuration
  (problem and warnings, Open settings), Update (the command and Dismiss), and Gateway ("N of M servers ready"
  and Live / Reconnecting / Offline). "Nothing needs your attention." when nothing waits.
  `ApprovalCard` is exported from `approval-prompts.tsx` with a `className`.
- **Refresh** (new `components/refresh-button.tsx`): refetches the active queries; "Data refreshed", or "Some
  data could not be refreshed" when one fails.
- **Header** (`components/layout.tsx`): the "ready" pill, the "need attention" link and the update notice are
  gone; Refresh and the bell sit before the theme switch.
- **Settings tabs** (`pages/settings.tsx`): General (Appearance, General, Call log, Cards in the chat), Tools &
  search (Code mode, Search weights), Security (Approvals, Firewall, Signed-in browsers, CIMD), Backups,
  System (About, Start with Windows); `?tab=`. One form over the first three tabs; a tab with a field problem
  says so in its name ("Security, 1 problem") and shows a red dot; Save is disabled while the shown tab has a
  problem, and from another tab it opens the first tab that has one.
- **Clients tabs** (`pages/clients.tsx`): Applications, Manual setup, History (`?tab=manual|history`); a card's
  Manual setup opens that tab with the client chosen; History shows the history and the backups side by side
  from 1024 px; `/connect` opens Manual setup.
- **Tests:** new `apps/web/test/servers-view.test.tsx` (AC-1, AC-2) and `notifications.test.tsx` (AC-3 to AC-6,
  AC-9 for the drawer); `packages/shared/test/config.test.ts` (the setting); the update notice tests moved to the
  drawer; the Settings, Clients and Profiles tests open the tab their section is on, and the Settings
  validation test now walks General → Security → System and saves a General and a Security change in one Save
  (AC-7); the Clients test covers Manual setup from a card (AC-8); the e2e profile step opens Manual setup.
- **Docs:** system reviews 01, 05, 08, 10; spec revision (below).

## Decided while building

- **Search and the grid card do not use a server's command or URL:** the server list (`ServerSummary`) does not
  carry them, and adding them would change the API, which the spec rules out. Recorded as a revision in the
  spec.
- **Signed-in browsers** sit on the Security tab (the spec did not place them; the prototype does).
- **The unsaved-changes bar** (with Save) shows on any tab once something changed, rather than only on the three
  form tabs, so a change is never hidden.
- **Save with a problem on the shown tab stays disabled**, as before; the spec's "Save opens the first such tab"
  applies when the problem is on another tab.

## How it was checked

- **Commands:** `pnpm typecheck` clean; `pnpm lint` clean (run as `eslint . --ignore-pattern ".claude/**"`: the
  plain `pnpm lint` also lints the other session's worktree under `.claude/worktrees/`, which is not this
  change); `pnpm format:check` clean apart from the owner's untracked `MCPier-redesign.html`; `pnpm test`:
  1681 passed, 1 failed, 5 skipped. The failure is "Authorization section: signed in", which fails the same way
  on `main` (TR-016; see change 012's build note).
- **Hands-on** (`pnpm build`; a gateway on port 47811 with a temporary `MCPIER_HOME`; two fixture stdio servers,
  one that exits at once (error, then crashed), the OAuth fixture (needs sign-in); approvals set to all and a
  script waiting on `files__echo`; the in-app browser at 1440 × 900 light and dark, and 375 × 812):
  - The header has Refresh and the bell ("Notifications, 3 waiting", red dot) and no pills.
  - The drawer lists the approval, notion (Need sign-in) and notes (Not running), and "2 of 4 servers ready ·
    Live". Approve in the drawer: the script finished, the floating card went, the bell said 2 waiting. Escape
    closed it and focus went back to the bell.
  - Grid: four cards; after a reload still grid, and `GET /api/settings` gave `serversView: "grid"`. In dark too.
  - Search "doc" left docs-search; "doczz" said `No servers match "doczz".`; Clear search brought all back.
  - Refresh: "Data refreshed".
  - Settings: each tab shows its sections; retention 31 on General and firewall Block on Security saved by one
    Save, both stored. The panels were centred under left-aligned tabs; now left-aligned.
  - Clients: `/connect` opens Manual setup; Cursor's Manual setup button opens it with Cursor chosen; History
    shows History and Backups. Nothing was applied.
  - Phone width: the drawer is full width; Refresh and the bell stay in the header.
  - **The way back:** List again (the table returns); the drawer closed by Escape; the approval answered.
- **Run log:** none.
- Test data created was removed: the gateway on port 47811 is stopped and its temporary `MCPIER_HOME` deleted;
  the OAuth fixture stopped; no secrets, client configs or logon tasks were created.

## Not checked

- The update section of the drawer against a real update check (tested with the fake API only).
- The Configuration section in the running product (tested with the fake API only).
- Keyboard-only use of every new control beyond the drawer's Escape and the tests' clicks (AC-9 is covered for
  the drawer; the tabs and List / Grid are Radix tabs and buttons).
- The README screenshots (they follow, once the change is committed).

## Way back

Revert the merge. The only stored addition is `settings.serversView`; an older MCPier keeps it as an unknown key.

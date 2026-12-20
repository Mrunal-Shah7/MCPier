# Plan: The features only the redesign prototype shows

**Status:** Merged (PR 31; agreed by the owner, 2026-12-20)
**Triage:** [TR-046](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `feature/redesign`, shared with
TR-045 (change 012), so the redesign lands as one pull request
**EGM review:** skipped (owner, 2026-12-20): owner chose to skip; no reason given

## Detailed Implementation Plan

### Files that change

| File | Change |
|---|---|
| `packages/shared/src/config.ts` | edited: `SERVERS_VIEWS = ['list', 'grid'] as const`; settings field `serversView: z.enum(SERVERS_VIEWS, { error: 'must be "list" or "grid"' }).optional()` beside `theme` |
| `packages/shared/test/config.test.ts` | edited: `serversView` accepts `list` and `grid` and refuses `table` with the message (the theme setting has no API test of its own; the same `PATCH /api/settings` carries both) |
| `apps/web/src/lib/servers-view.ts` | new: `useServersView(): [view, setView]`: reads `settings.serversView` (default `list`), keeps a local state so the choice shows at once, PATCHes the setting, and on failure toasts "Could not save the view" |
| `apps/web/src/components/server-card.tsx` | new: `ServerCard({ server, weekly, actions })`: the grid card of the spec |
| `apps/web/src/pages/servers.tsx` | edited: List / Grid `Segmented` with icons; search `Input` (`aria-label="Search servers"`); `matchesSearch(server, text)`; the grid; the no-match state with Clear search; the row actions menu pulled into a component both views use |
| `apps/web/src/components/notifications.tsx` | new: `NotificationsButton` (bell, dot, count in its name) and the drawer (Radix Dialog, from the right, like `MobileNav`), its sections from `useApprovals`, `useServers`, the status's config problem and warnings, `useUpdateStatus` / `useDismissUpdate`, `useStreamState` |
| `apps/web/src/components/approval-prompts.tsx` | edited: `ApprovalCard` exported (with a `className` for the drawer's width) |
| `apps/web/src/components/refresh-button.tsx` | new: `RefreshButton`: `queryClient.refetchQueries({ type: 'active' })`, spinning icon while fetching, the toasts of the spec |
| `apps/web/src/components/layout.tsx` | edited: removes the ready pill, the attention link and `UpdateNotice`; adds `RefreshButton` and `NotificationsButton` before the theme switch |
| `apps/web/src/pages/settings.tsx` | edited: `Tabs` from the address (`useSearchParams`, `tab`), five `TabsContent` with `forceMount` and `hidden` when inactive (so every field stays in the form); Save shown on the first three; a tab with field problems gets "N problem(s)" in its name and Save switches to the first one |
| `apps/web/src/pages/clients.tsx` | edited: `Tabs` (Applications, Manual setup, History) from the address; the card's Manual setup button sets `tab=manual` and the chosen client; History full width with the history and backups side by side from 1024 px |
| `apps/web/src/components/ui/tabs.tsx` | edited only if `forceMount` with `hidden` needs a class (Radix sets `hidden` on inactive forced content) |
| `apps/web/test/servers-view.test.tsx` | new: AC-1, AC-2 (grid, persisted setting, search, counts, no match, Clear search) |
| `apps/web/test/notifications.test.tsx` | new: AC-3, AC-4, AC-5, AC-9 for the drawer (approval answered in the drawer, sections, empty state, Escape returns focus) |
| `apps/web/test/update.test.tsx` | edited: the update notice is found in the drawer, Dismiss there |
| `apps/web/test/shell.test.tsx` | edited: Refresh (AC-6); no header pills |
| `apps/web/test/pages.test.tsx`, `settings-autostart.test.tsx`, `backup.test.tsx`, `approvals.test.tsx`, `firewall.test.tsx`, `sessions.test.tsx` | edited where a test opens `/settings` and expects a section now on another tab: it opens `/settings?tab=…` (AC-7, plus one test that one Save sends a General and a Security change) |
| `apps/web/test/clients.test.tsx` | edited: History and Manual setup through their tabs (AC-8) |
| `test/e2e/dashboard.test.ts` | edited where a step reaches a Settings or Clients section or the header pills |
| `docs/system-review/01-servers.md`, `05-…`, `08-…`, `10-platform.md` | edited: grid, search, setting, drawer, Refresh, tabs |
| `README.md` | edited: the features list names the grid and search, notifications and Refresh; the new screenshots come at the end (owner, 2026-12-20) |

No migration, no new route. `serversView` goes through the existing `PATCH /api/settings`.

### Order of work

1. Shared setting and its API test.
2. Servers: view hook, card, search, grid; its test.
3. Notifications drawer and Refresh; header cleanup; their tests and the update test.
4. Settings tabs; the Settings tests moved to their tabs.
5. Clients tabs; its test.
6. E2E steps, `pnpm typecheck`, `pnpm lint`, `pnpm test`.
7. Walk (below), then build note, system reviews, README screenshots.

### Risks

- **Settings form across hidden tabs:** fields on a hidden tab must stay mounted (`forceMount`) or Save drops
  their values; a test changes a General and a Security field and checks one PATCH carries both.
- **Many tests open Settings or Clients and look for a section now on another tab:** each is pointed at its
  tab; none is weakened.
- **Two places answer an approval** (the floating card and the drawer): both read the same query, so answering
  one removes both; tested.

## Proof

- Unit: the `serversView` setting (accepted and refused values).
- Web: the files above, one test per acceptance criterion.
- Walk on a test gateway (temporary `MCPIER_HOME`, port 47811, fixture servers: one `needs_auth` OAuth fixture,
  one crashed, a pending approval from a script): grid and back to list, reload, search with no match; the bell
  with each section, approve from the drawer, Escape; Refresh; every Settings tab, a change on two tabs saved
  together; every Clients tab, Manual setup from a card; light and dark; 375 px.
- The way back: List again; dismiss the update; cancel unsaved Settings by leaving the page.

## Decided while building

- `matchesSearch` and the grid card use name, description and transport only (spec revision, 2026-12-20).
- Signed-in browsers go on the Security tab; the unsaved-changes bar shows on every tab; Save stays disabled
  while the shown tab has a problem and opens the first tab with one otherwise.
- The README features list is updated with the screenshots, after the commit (owner, 2026-12-20).

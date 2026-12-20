# Build note: The owner's redesign and its logo (TR-045)

Branch `feature/redesign`, from `main`. Built 2026-12-20; merged in PR 31.

## Problem

The owner supplied a redesign of the dashboard as a prototype (`MCPier-redesign.html`, sample data, not
committed) with a new logo, and asked for both to be used. The dashboard had a blue "Quiet console" look with
Roboto and the `Logo.png` arch.

## Cause

A change of look, not a bug. The features only the prototype has (Servers grid and search, a notifications
drawer, refresh, a screen index) change what the product does, so they are TR-046, change 013, full path,
waiting for its intent to be accepted (owner, 2026-12-20: "Restyle + new features", logo "Everywhere").

## Change

- **Web, theme** (`apps/web/src/index.css`): the redesign's tokens in light and dark (violet accent `#5c4ae6`,
  white and `#f7f8fb` surfaces; `#12131a` dark), one tone per meaning kept, `info` now violet; body text
  `#393d4d` with headings in ink; no page glow; Geist and Geist Mono replace Roboto (`@fontsource-variable/geist`
  and `geist-mono` 5.3.1, OFL, bundled as before); four overview chart colours.
- **Web, primitives** (`components/ui/*`, `components/kit.tsx`, `status-badge.tsx`, `server-tile.tsx`,
  `charts.tsx`): 8 px buttons with the violet gradient primary; white inputs and selects with a soft shadow;
  7 px badges; 13 px panels with 56 px headers; tables with a grey header row and 60 px rows; underline tabs in
  violet; segmented controls as a grey track with a raised white pill; 17 px dialogs over a blurred backdrop;
  KPI tiles with an icon label and a larger number; server tiles 35 px with a white ground; `Sparkline` can
  draw a soft area (`fillClass`).
- **Web, shell** (`components/layout.tsx`, `command-palette.tsx`, new `components/brand.tsx`):
  - Sidebar: the new mark and name, a Quick search box (Ctrl K), the grouped navigation, a gateway card (the
    isometric drawing, live status, host and port, version, copy the endpoint) and Sign out (moved from the
    header).
  - Header: a sidebar toggle (hides the sidebar at 1024 px and wider; not stored; below 1024 px it opens the
    drawer as the menu button did), a breadcrumb (group, page), live status, the health and attention pills and
    update notice as before, a search icon when the sidebar is hidden, the theme switch.
  - The jump dialog is one instance owned by the layout, opened by either search button or Ctrl K.
- **Web, pages:**
  - `pages/servers.tsx`: the redesign's layout. Attention panel, then "Gateway overview": calls, error rate,
    median latency and est. tokens over 24 hours, each with its change against the 24 hours before and a
    sparkline (the same report Usage shows). Then the filter, the table full width (transport and uptime shown
    from 768 and 1024 px; no status edge on rows) with a "Showing n of m" foot, and Recent calls under it. An
    Import JSON button opens Add server's Paste JSON tab.
  - `pages/profiles.tsx`: the profile cards get the layers mark and the larger title.
  - `pages/settings.tsx`: the three choice groups use the segmented look.
  - `pages/not-signed-in.tsx`: the mark, the gateway drawing, the redesign's card.
- **Logo:** `apps/web/public/favicon.svg` (new: the mark on a violet tile, linked first in `index.html`);
  `favicon.ico`, `favicon.png`, `apple-touch-icon.png`, `logo.png` and `assets/logo.png` re-rendered from it
  (headless Edge, then Pillow). README alt text describes the new mark. `test/package.test.ts` allows
  `web/favicon.svg`.
- **Core** (`packages/core/src/gateway/oauth-page.ts`): the status pages link `favicon.svg` and use the
  redesign's colours and card.
- **Docs:** system reviews 10-platform (logo, look, shell) and 01-servers (planned changes); triage TR-045 and
  TR-046; intent of change 013.

## How it was checked

- **Commands:** `pnpm typecheck` clean; `pnpm lint` clean; `pnpm format:check` clean apart from the owner's
  untracked `MCPier-redesign.html`; `pnpm test`: 1668 passed, 4 failed, 5 skipped. The four (authorization "signed in", clients Undo, code-mode script row, CLI account commands) pass when run alone; the web ones also fail on `main` in the same way (two runs of `vitest --project web` on a `main` worktree: authorization, tester and a waiting-call test), so they are the known timing failures (TR-016), not this change.
- **Hands-on** (`pnpm build`; a gateway on port 47811 with a temporary `MCPIER_HOME`; three fixture stdio
  servers, one broken server, a profile, 13 tool calls; the in-app browser at 1440 × 900 and 375 × 812):
  - Every page in light: Servers, a server's Overview, Profiles, Tools, Calls, Usage, Clients, Settings, Add
    server. The Servers page in dark, with the logo, gateway card and tiles in dark colours.
  - Quick search by Ctrl K: "fix" lists the server and its tools; Escape closes it.
  - Sidebar toggle: hides and shows the sidebar; the header's search icon appears while it is hidden.
  - Phone width: the drawer opens with the full sidebar (its drawing draws, ids unique per copy).
  - A server's actions menu and the Delete confirmation, cancelled with Escape.
  - **The way back:** Sign out from the sidebar opens the not-signed-in page in the new look; the used sign-in
    link opens the status page with the new logo. Theme switched to dark and back to light.
  - After a rebuild and restart: the OAuth callback's failure page (`/oauth/callback` with no state) in light and
    dark, with the new card, tint and logo.
  - **Awkward data:** a crashed server with a long stderr line (truncated in the attention panel and the
    table); a server with no calls (flat sparkline, "0"); no earlier period ("no earlier data").
- **Run log:** none.
- Test data created was removed: the gateway on port 47811 is stopped and its temporary `MCPIER_HOME` deleted; no secrets, client configs or logon tasks were created.

## Found while building

- The prototype's trends against the previous period already exist on Usage and the server page (`Delta`); the
  Servers overview reuses them, so they are not part of TR-046.
- Three tests pinned the old look and were updated to the redesign's values, keeping the rule each guards:
  `apps/web/test/components.test.tsx` (one danger fill in both themes, now `#d6455a` and hover `#b93a4c`; letter
  tiles neutral, now `bg-card`) and `test/e2e/dashboard.test.ts` 5g (the Delete button's red and hover red).
  5h failed in the first run only because 5g left its dialog open.
- Both full runs failed a few tests that pass alone and also fail on `main`: the known timing failures (TR-016).

## Not checked

- A real MCP client and a real OAuth sign-in: nothing in their path changed.
- The OAuth callback's success page: it shares `statusPage` and `callback.css` with the failure page that was
  seen.
- The README header after the merge (it loads `assets/logo.png` from `main`); the README screenshots
  (`assets/screenshots/`) still show the old look.
- Edge end-to-end test (`test/e2e`) beyond what `pnpm test` runs.
- Settings and Clients keep their one-page layouts where the prototype uses tabs (question 5 of change 013's
  intent).

## Way back

Revert the merge. No data, settings or API change; the theme the user chose is kept.

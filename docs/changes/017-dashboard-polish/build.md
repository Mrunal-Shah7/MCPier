# Build note: Dashboard polish after the redesign (TR-050)

Branch `chore/release-2.3.0`, so it ships in 2.3.0 with the redesign. Built 2026-12-21. The layout is unchanged
(owner).

## Problem

The owner, on their own 2.3.0 gateway: the margin between the sidebar and the page looked off; scrolling and
movement felt sluggish; not every clickable element showed the hand cursor; Quick search and the notifications
drawer opened and closed with a glitch.

## Cause

- **Margin:** the shell set `lg:grid-cols-[224px_…] min-[1550px]:grid-cols-[245px_…]`; Tailwind emits the `lg:`
  rule after the arbitrary `min-[1550px]:` one, so the sidebar stayed 224 px at every width. The design has
  245 px from 1550 px and 202 px at 1200 px and below. At 1920 px the page title sat at x 344 against the
  design's 354.
- **Animations:** every overlay (dialogs, Quick search, the drawer, the mobile menu, menus, the select popover,
  tooltips) is animated by Animate UI's Motion, and also carried tw-animate keyframes (`animate-in`,
  `fade-*`, `zoom-*`, `slide-*`). Two systems moved the same element: the keyframes overrode Motion's
  transform and opacity, then Motion took over. The drawer also had no side, so Motion tipped it in like a
  dialog while the keyframes slid it.
- **Cursor:** Tailwind 4 no longer gives buttons `cursor: pointer`, and menu and select items set
  `cursor-default`. 22 of 47 controls on Servers showed the arrow.
- **Scrolling:** the sticky header used `backdrop-blur` over a translucent background, which repaints the
  blurred page behind it on every scrolled frame. The design's header is solid.

## Change

- `apps/web/src/index.css`: `--sidebar-width` (224, 202 at ≤1200 px, 245 at ≥1550 px); `cursor: pointer` for
  every enabled button, link-like role, tab, menu item, option, switch, checkbox, radio, summary, select and
  file input.
- `components/layout.tsx`: the grid uses `--sidebar-width`; the header is solid `bg-background`, no blur; the
  mobile menu slides from the left (`data-side="left"`).
- `components/notifications.tsx`: the drawer slides from the right (`data-side="right"`) and is a
  `sheet-content`, so it is solid from its first frame like every overlay (TR-036).
- tw-animate classes removed from the Motion overlays: `ui/dialog.tsx`, `ui/alert-dialog.tsx`,
  `ui/dropdown-menu.tsx`, `ui/select.tsx`, `ui/tooltip.tsx`, `command-palette.tsx`, `notifications.tsx`,
  `layout.tsx`. The toasts and the Settings save bar are not Motion and keep theirs.
- `ui/dropdown-menu.tsx`, `ui/select.tsx`: items `cursor-pointer`.

## How it was checked

On a test gateway (port 47811, a temporary home, both test guards, four fixture servers) in Chrome at 1920 px:

- Sidebar 245 px; page title at x 354, header at 245 with 32 px padding: the same numbers as the design file
  served beside it.
- Cursor: 0 of 38 clickable elements on Servers without the hand (22 of 47 before, on the owner's gateway).
- Quick search: one curve per frame, no keyframe running (`animationName: none`), opens in about 450 ms and
  closes in about 170 ms. Drawer: slides from x 1905 to 1485 at opacity 1 throughout, and back.
- Scrolling Tools up and down for 12 s: no long animation frame; moving through every page: no layout shift.
- A row's actions menu opens and closes.
- Dashboard tests: 294 passed and 9 failed in one run; every failing file passes alone (TR-016). The Edge
  end-to-end test (`test/e2e/dashboard.test.ts`): 18 passed, the same as without the change (a first run failed
  one step on 401 console errors, then passed twice). Type check, lint, Prettier and the docs check: clean.

## Not checked

- Scrolling on the owner's gateway with its real data: the test gateway was smooth before and after, so the
  header blur is the cause found, not one measured on that page.
- 1200 px and narrower by eye (the 202 px rule is the design's, set as a CSS variable).
- The light theme by eye.

## Found while building

- Signing Chrome in to the test gateway on 127.0.0.1:47811 signed it out of the owner's gateway on 47800: the
  session cookie is per host, not per port, so two gateways on one machine replace each other's sign-in
  (TR-051).

## Way back

Revert the commit: the overlays get both animation systems back, the header its blur, and the sidebar 224 px.

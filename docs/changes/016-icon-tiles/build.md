# Build note: Server icons blank on the redesigned dashboard (TR-049)

Branch `chore/release-2.3.0`, merged in PR 33. Built 2026-12-21. Released in 2.3.1: npm's 2.3.0 was packed before it.

## Problem

On Servers, a server with a cached icon (cloudflare, github on the owner's gateway) showed a blank white square
about 80 px wide in place of its 35 px tile; github stayed blank even at the right size.

## Cause

Two faults, both from the redesign (change 012):

- `apps/web/src/components/server-tile.tsx` padded the image with `p-[17%]`. A percentage padding is measured
  against the containing block (the table cell or card), not the image, so the padding was larger than the tile:
  the tile grew and the image's content box shrank to nothing.
- The redesign puts every icon on a white plate, but the tile still asked for the dark-theme variant in the dark
  theme. GitHub's dark variant is a white mark, so it drew white on white. The registry icons
  (`components/registry.tsx`) had the same lookup.

## Change

- `server-tile.tsx`: fixed pixel padding per size (4, 6, 8 px); always the light-background icon variant.
- `registry.tsx`: always the light-background icon variant.
- Tests in `apps/web/test/components.test.tsx`: padding is in pixels for every size; in the dark theme the tile
  asks for `theme=light`. Both failed before the fix and pass after. `registry.test.tsx` now expects
  `theme=light`.

## How it was checked

- The two new tests: failed before the fix, pass after.
- Dashboard tests (`apps/web/test`): 291 passed and 12 failed in one run; every failing file (activity,
  authorization, tester, call-log, approvals, firewall, pages) passes alone: the TR-016 timing failures under
  load.
- `pnpm typecheck`, eslint on the changed folders, Prettier on the changed files, the docs check: clean.
- On the owner's gateway in Chrome (2.3.0, dark theme), read only: the tiles measured 79.8 px; with the new
  padding applied in the page they measured 35 px and 27 px and cloudflare's logo showed. The github image the
  page loads is all white pixels (`theme=dark`), which the light variant replaces.

## Not checked

- The fixed build on the owner's gateway: it runs the installed package; it shows after updating to the new 2.3.0
  tarball.
- The light theme by eye (it already asked for the light variant; only the padding changes there).

## Way back

Revert the commit; the tile goes back to the percentage padding and the theme-matched variant.

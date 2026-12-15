# Build note: The official logo as favicon and brand (TR-042)

Branch `feature/official-logo`, from `main`. Built 2026-12-15. Merged as PR 28 (merge `f4b31c5`).

## Problem

The owner supplied `Logo.png` as MCPier's official logo. The dashboard had no favicon, and the sidebar, the
not-signed-in page and the status pages showed a letter "M" tile; the README had no logo.

## Cause

A feature that was missing: no logo existed until now.

## Change

- **Images** (made with Pillow from `Logo.png`, 1816 px, 4.7 MB, which stays out of the repository):
  - `apps/web/public/favicon.ico` (16, 32, 48 px), `favicon.png` (64 px), `apple-touch-icon.png` (180 px),
    `logo.png` (128 px): cropped to the arch and the M, because the whole picture is unreadable at 16 to 44 px.
    Vite copies them into `apps/web/dist`, which the gateway serves as dashboard files.
  - `assets/logo.png`: the whole picture at 512 px, for the README.
- **Web:**
  - `apps/web/index.html`: icon and apple-touch-icon links.
  - `apps/web/src/components/layout.tsx`, `apps/web/src/pages/not-signed-in.tsx`: the logo replaces the "M" tile.
- **Core:** `packages/core/src/gateway/oauth-page.ts`: the "brand" mark (used sign-in links) is the logo; every
  status page links the favicon; their policy adds `img-src 'self'` (nothing else changes). The check and cross
  marks of the OAuth callback stay, as they say how the sign-in ended.
- **README.md:** the logo above the title.
- **Docs:** system review 10-platform (CSP of the status pages, where the logo files are); triage TR-042.

## How it was checked

- **Commands:** `pnpm typecheck` clean; `pnpm lint` clean; Prettier clean on the changed files; `vitest run` on
  `apps/web/test/shell.test.tsx`, `security-review.test.ts`, `dashboard-auth`, `icons-gateway`, `oauth-api`,
  `oauth-flow`, `oauth-store`, `registry-api`, `sessions-api`: 8 files, 120 tests passed. The full suite was not
  run.
- **Hands-on** (`pnpm build`, a gateway on port 47811 with a temporary `MCPIER_HOME`, Chrome):
  - `/favicon.ico`, `/favicon.png`, `/logo.png`, `/apple-touch-icon.png` answer 200 with image types.
  - Not signed in: the card shows the logo. Signed in: the sidebar shows the logo beside "MCPier 2.1.2".
  - The way back: the used sign-in link opens "This sign-in link is no longer valid" with the logo; its response
    carries `img-src 'self'`. No console errors.
- **Run log:** none.
- Test data created was removed: the temporary data folder was deleted and the gateway stopped.

## Found while building

- `test/package.test.ts` refused the four new files in the package's `web/` folder; it now allows them by name
  (fixed with change 009, whose full run found it).
- TR-043 (images in the Tester and call log) was raised with this one; it is full-path change 009.

## Not checked

- The light theme (the logo has its own dark background, so it reads on both; not looked at).
- The OAuth callback's success and failure pages with the favicon: no OAuth fixture sign-in was walked; they share
  `statusPage` with the page that was seen.
- The README logo uses the `main` URL, so it shows only after the merge.

## Way back

Revert the merge. No data or settings are touched.

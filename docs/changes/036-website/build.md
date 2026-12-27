# Build note: A website people and AI searches can find (TR-085), first part

Branch `feature/website`, from `main` at `0bc0ede`. Built 2026-12-27. Merged as PR 43 (merge `b612a10`). The guides and comparisons are the second part, from `feature/website-guides`.

## Problem

The website is one HTML file, copied to the server by hand. Search engines see one address for everything. See [spec.md](spec.md).

## Cause

Not a bug: the page was made as one file, with the documentation behind `#docs/`.

## Change

- **`apps/site`:** the landing page, the 12 documentation pages, the changelog with a page for each of the ten versions, and a 404 page, as plain HTML files made by Astro.
- **For search engines:** titles, descriptions, canonical addresses, a preview picture, structured data, `sitemap.xml`, `robots.txt`, `llms.txt`.
- **`scripts/check.mjs`:** the build check. **`scripts/compare.mjs`:** the comparison with the original page.
- **Publishing:** `.github/workflows/site.yml` and, for the server, `apps/site/server/`. Nothing of it is on the server yet.
- **Text:** corrected for 2.5.0; the list is in [corrections.md](corrections.md).
- **The one description** in the README and, from the next release, on npm, with the link to the site.
- Departures from the plan are in its "Decided while building".

## How it was checked

- **Commands:** `pnpm typecheck` and `pnpm lint` clean; `pnpm format:check` clean; `pnpm test`: 1840 passed, 5 skipped, none failed; `pnpm site:test`: 46 passed; `node scripts/check-docs.mjs` on a clean
  copy: no findings.
- **Reviewer:** 2 important findings, 5 nits, all fixed. The two: `back` and `go` failed from a folder closed to the program's account, such as `/root`; and the first command of the server's setup could not pass.
- **Verifier:** walked the site against the checklist, at 320 to 2560 px, light and dark, with odd input: no error, no overflow. Three small findings, fixed: two lines missing in `corrections.md`, an empty
  "On this page" on the 404 page, and the topic list that did not open on a phone without scripts.

| Criterion | Result |
|---|---|
| AC-1 | 126 pictures (390, 768 and 1350 px, light and dark, with everything that opens): no pixel different, letters' edges counted. Checked again after the last change of styles, with the original's text put back for the comparison. The owner's eye: open |
| AC-2 | `landing.test.mjs`, `docs.test.mjs`, `theme.test.mjs`: the same steps on the original and the site; the theme is set before the first element |
| AC-3, AC-4 | `site:check`: 25 pages, 0 problems. Tried with mistakes on purpose (a dead link, a dead section, two `h1`, a picture from another site, version 9.9.9): each found |
| AC-5 | `old-links.test.mjs`: 12 topics with a section, three unknown addresses, and one opened while the landing page is there |
| AC-6 | The 404 page: `pages.test.mjs`. The slash and `http://`: on the server, open |
| AC-7 | Below |
| AC-8, AC-10, AC-12 to AC-15 | Open: they need the server |
| AC-9 | On PR 43: a dead link ([run](https://github.com/Mrunal-Shah7/MCPier/actions/runs/52151980495)) and version 9.9.9 ([run](https://github.com/Mrunal-Shah7/MCPier/actions/runs/52152115515)) each failed at the check; `publish` was skipped and no branch `site-live` was made. Both taken back |
| AC-11 | `server/test.sh` on Ubuntu 24.04 in WSL: 98 passed, twelve runs at once without a failure. The step `publish`, against a local repository: first, new and same pages, and an old run again. On the server: open |
| AC-16 | Below |
| AC-17 | A second reader, fresh, opened every source on 2026-12-28 and checked about 170 statements: 18 findings, all corrected |

**Lighthouse 13.9.1,** Edge, phone profile, middle of five runs, both from the same local server:

| Page | Speed | Accessibility | SEO | Largest content | CLS |
|---|---|---|---|---|---|
| Original | 41 | 100 | 100 | 4.91 s | 0.001 |
| Landing page | 61 | 100 | 100 | 2.03 s | 0.000 |
| Documentation (Servers) | 96 | 100 | 100 | 0.75 s | 0.000 |
| Documentation (CLI reference) | 89 | 100 | 100 | 0.76 s | 0.000 |
| Version 2.5.0 | 98 | 100 | 100 | 0.75 s | 0.008 |
| Changelog | 100 | 100 | 100 | 0.75 s | 0.000 |

On a slow connection, four times each on 16 pages, the layout shift was at most 0.041 (Servers). The harbour animation keeps the landing page at 61: Lighthouse counts it as blocked time,
9.0 s on the new page and 3.4 s on the original, on a machine without a graphics card for the browser. The code of the animation is the same.

**Commands (AC-16),** with 2.5.0 from npm, behind the four guards, in a test folder: the documentation's commands for the gateway, servers, tools, scripts, profiles, accounts, settings,
sessions, clients (`apply`, `import-client --dry-run`, `history`, `undo`, for all five clients' files), `doctor` and `registry search` and `show` ran as described, or led to a correction. Not run to the end:

- The guards refuse them: `secret set` and `list`, `autostart enable` and `disable`, `backup`, `restore`, `server import`, `import-client` without `--dry-run`.
- They need a real account or a real registry server: `auth login`, `registry add`, `server update`.
- `npm install -g` and `npx mcpier-gateway start`: 2.5.0 was installed into the test folder instead; the release's own smoke test covers both.

Their form was read in `--help`.

## Second part: guides, comparisons, new pictures

Branch `feature/website-guides`, from `development`. Built 2026-12-28, while the owner slept; decided by Claude on the owner's word of that night. Merged as PR 44.

- **Pages:** `/guides/` and six guides, `/compare/` and three comparisons: 36 pages in all. The footer leads to both. "Connect clients" links the guides.
- **The four screenshots,** here and in the README, are new: 2.5.0 from npm, with made-up servers, clients and calls spread over two weeks.
- **Decided:** the Cursor guide keeps the address `/guides/cursor/` and names Grok Build, the editor's new name; the maker's documentation still names the folder `.cursor`.
- **Commands** (AC-16): `apply`, `connect` and `import-client --dry-run` for the five clients with 2.5.0 from npm in a test folder; `claude mcp add` and `claude mcp list` in an empty profile of
  Claude Code ("Connected"); `codex mcp list` with the file that Apply wrote. Not tried: what the guides say to click in Claude Desktop, Cursor and VS Code; it is from their documentation.
- **Checks:** `site:check`: 36 pages, 0 problems; `site:test`: 49 passed.

| Page | Speed | Accessibility | SEO | Largest content | CLS |
|---|---|---|---|---|---|
| Landing page, new pictures | 63 | 100 | 100 | 1.99 s | 0.000 |
| Guide (Claude Code) | 96 | 100 | 100 | 0.75 s | 0.001 |
| Guides | 99 | 100 | 100 | 0.75 s | 0.001 |
| Comparison (mcpproxy-go) | 99 | 100 | 100 | 0.75 s | 0.000 |

## Found while building

- `server/test.sh` failed once in one check, right after WSL had woken up, and I did not see which. The names of the copies depended on the clock; they no longer do. It has not failed since.

- The comparison of the last session skipped the edges of letters and took pictures again until they matched. The noise came from the graphics card and from partial repainting; without both, original and site match
  exactly.
- The original's text had mistakes that were there before 2.5.0, such as what `import-client` does. They are in the list.

- The makers renamed Cursor to Grok Build (TR-087), and VS Code gives up the file that Apply writes in February 2027 (TR-088).

## Not checked

- Everything on the server, and nginx's file with `nginx -t`: no nginx on this machine.
- Structured data with schema.org's own validator; the build check looks at the fields only.
- Firefox, Safari and real phones.

## Way back

Before the server's setup: revert the merge; the live page has not changed. After it: [server/README.md](../../../apps/site/server/README.md).

# 11. Website

_2026-12-27. Made with [change 036](../changes/036-website/spec.md), from the code and its tests. Marks: see [README.md](README.md)._

## Planned changes

| Change | Kind | What will change | Triage | State |
|---|---|---|---|---|
| [045](../changes/045-site-server-one-folder/build.md) | light | The site on the server is one folder, pulled by hand; no program there | TR-096 | merged (PR 51) |
| [036](../changes/036-website/plan.md) | feature | Second pull request: guides and comparisons, with their links in the footer | TR-085 | merged (PR 44) |
| [051](../changes/051-website-2-7-0/build.md) | light | 2.7.0: its changelog page, updating, exporting calls, Copilot; new pictures | TR-103 | built (`chore/website-2.7.0`) |
| [039](../changes/039-website-2-6-0/build.md) | light | 2.6.0: its changelog page, a Skills page, Linux | TR-092 | merged (PR 47) |

## What it is for

People who look for an MCP gateway find MCPier, install it, and read how it works. It is <https://mcpier.mrunal.tech>.

## Who uses it, and where

- **People:** visitors; search engines and AI crawlers, for search and for training [confirmed].
- **Pages:** `/`; `/docs/` and 12 topics below it; `/guides/` and six guides; `/compare/` and three comparisons;
  `/changelog/` and one page for each version on npm; a 404 page [tested: `pages.test.mjs`].
- **For machines:** `/sitemap.xml`, `/robots.txt`, `/llms.txt`, `/search.json` (the documentation's search), `/release.json` (the commit it was built from) [code].

## How it works

- **Built, not served by a program:** Astro makes plain HTML files. Text, links and pictures are in them before any script runs [tested].
- **Design:** the owner's original page, kept unchanged in `apps/site/reference/`. The rebuilt pages matched it with no pixel different
  in 126 pictures (`scripts/compare.mjs`) [observed].
- **Landing page:** harbour animation, menu, client picker, four screenshots with a large view, copy buttons, theme button [tested: `landing.test.mjs`].
- **Documentation pages:** list of topics, outline that follows the reader, pager, search with `Ctrl K` over the 13 topics [tested: `docs.test.mjs`].
  Guides, comparisons, the changelog and the 404 page use the same layout.
- **Text:** `src/content/docs/*.html` (one line of JSON, then the article) and `src/content/changelog/<version>.md`. `src/lib/article.ts` turns each into its
  page: copy buttons, table frames, headings' addresses, links [tested: `article.test.mjs`].
- **Guides and comparisons:** `src/content/guides/*.md` and `src/content/compare/*.md`, each with the day it was updated or checked. Every fact about the other
  product in a comparison's table has a link to its source [tested: `pages.test.mjs`]. Comparisons are looked at again after three months (CLAUDE.md).
- **The version** shown is the changelog's newest [tested].
- **Theme:** the visitor's choice is in the browser's `localStorage` (`mcpier-site-theme`), else the system's; set before the first paint [tested: `theme.test.mjs`].
- **Fonts:** Geist and Geist Mono from the site itself. Fallback fonts have the same measurements, so text does not move when they arrive [observed].
- **Going live:** `.github/workflows/site.yml` builds, checks and tests; on `main` it puts the files into the branch `site-live`. Each state follows the
  one before in Git, and nothing is offered when no page differs. On the server `/var/www/mcpier-site` is a Git copy of that branch, pulled by hand
  ([server/README.md](../../apps/site/server/README.md)) [observed in a trial, 2026-12-29].

## Rules it enforces

- No request to another site, no cookie, no tracking [tested: `pages.test.mjs`, `scripts/check.mjs`].
- Old addresses `/#docs/<topic>/<section>` lead to the new page; an unknown topic to `/docs/` [tested: `old-links.test.mjs`].
- The build check (`scripts/check.mjs`) fails on: a missing or repeated title or description, not exactly one `h1`, a wrong canonical address, a dead link
  or section, an id twice, incomplete structured data, a page missing from the sitemap or more than three clicks away, a version npm does not have, an older
  version that the changelog lacks [tested: tried with mistakes on purpose, 2026-12-27].
- What is described is what npm has: features not yet released stay out until they are [confirmed].
- Nothing is built and nothing of ours runs on the server; the files belong to `ubuntu`, and nginx refuses names with a dot, `.git` among them [code].

## Problems found

| # | Problem | Status |
|---|---|---|
| 1 | The four screenshots showed `v2.2.0` in small print | fixed 2026-12-28 (owner: new ones); taken of 2.5.0 with made-up servers and calls |

## Questions

None.

## How to test it

`pnpm site:build`, `pnpm site:check`, `pnpm site:test`. Checklist: [11-website](checklists/11-website.md). No test data.

## Not yet checked

The server: nginx's file, the program as its own user, the timer, going live and back. Browsers other than Edge and Chrome.

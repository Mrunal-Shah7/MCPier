# Plan: A website people and AI searches can find

**Status:** Building (merged as PR 43 and PR 44; the server is open)
**Triage:** [TR-085](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `feature/website` from `main` (merged, PR 43), then `feature/website-guides` from `development` (owner, 2026-12-28)
**EGM review:** plan 2026-12-27: 4 blocker, 19 major, 18 nit; 40 fixed, 0 contested, 1 escalated, 0 declined

## Detailed Implementation Plan

Two pull requests to `main`. The **first** holds the landing page, the documentation, the changelog, publishing and the server: it solves most of the problem alone. The **second** adds the guides and comparisons.

**Tried on 2026-12-27, outside the repository,** with Astro 7.5.3:

- Styles, fonts and pictures as files: the landing page and the 12 documentation pages, compared with the original in Edge at 390, 768 and 1350 px, light and dark, animation off: **78 of 78 pictures the same, no pixel different.** The documentation pages were taken after the original's script had prepared them.
- That preparation, done at build time from the raw articles (`article.ts` below): **12 of 12 the same markup, and all 10 links between them reach their section.**
- Learned: the documentation pages also show the landing page's footer, and need the hidden `#feedback` line, or they are one pixel shorter. Astro turns `2.5.0.md` into the address `250`, and by default changes `--` in text to a dash, which would spoil commands. Its `glob()` loader skips `.html` files with a warning only.

### Files that change

New, all in `apps/site/`:

| File | Content |
|---|---|
| `package.json` | `@mcpier/site`, private. `astro` 7.5.3, `@astrojs/markdown-satteri` 0.5.1, `node-html-parser` 9.0.23; for the checks `@astrojs/check` 0.9.12, `typescript` 6.0.3, `playwright-core` 1.64.1, `pixelmatch` 8.0.0, `pngjs` 7.0.0. Scripts `dev`, `build`, `check` (`astro check`, then `check.mjs`), `test`, `compare` |
| `tsconfig.json` | Extends `astro/tsconfigs/strict` |
| `astro.config.mjs` | `site: 'https://mcpier.mrunal.tech'`, `trailingSlash: 'always'`, `build: { format: 'directory', inlineStylesheets: 'never' }`; `markdown: { processor: satteri({ features: { smartPunctuation: false } }), syntaxHighlight: false }`; port 47820 for `dev` |
| `reference/MCPier-landing.html` | The original, unchanged. SHA-256 `91b04faf2dd3cad8fe2b005097d61e1f864200591683021b207e82ad23205206` |
| `src/styles/site.css`, `src/assets/` | The original's four style blocks in their order; its two fonts, their licence text, four screenshots and icon as files, bytes unchanged |
| `src/layouts/Base.astro` | `<head>` (`theme-color`, then the theme script inline before the first paint; title, description, canonical address, preview tags, icon, JSON-LD), the icon sprite, the slot, `#feedback` |
| `src/layouts/Docs.astro` | The documentation's header, list, crumb, article, outline, pager and footer. The list is a parameter: the 12 topics, or the pages of the guides, the comparisons or the changelog. For those the group title and the crumb's first part are "Guides", "Compare" or "Changelog", in `order`, versions newest first, with the pager |
| `src/components/Footer.astro` | The original's footer. New links before "Docs": in the end "Guides", "Compare", "Changelog"; the first pull request adds "Changelog", the second the other two |
| `src/pages/` | `index.astro`, `docs/[...topic].astro`, `changelog/index.astro`, `changelog/[version].astro`, `404.astro` (`noindex`), `search.json.ts`, `sitemap.xml.ts`, `robots.txt.ts`, `llms.txt.ts`, `release.json.ts` (the commit it was built from); second pull request: `guides/…`, `compare/…` in the same form |
| `src/content/docs/*.html` | The original's 12 articles, their markup as it is. First line: `<!-- {"title":"…","group":"…","order":1,"description":"…"} -->` |
| `src/content/changelog/<version>.md` | Ten files: `date`, `description`, text |
| `src/content/guides/*.md`, `src/content/compare/*.md` | Second pull request: `title`, `description`, `order`; guides also `updated`, comparisons also `checked` (dates) |
| `src/content.config.ts` | The collections and their zod schemas: description 70 to 160 characters. Markdown through `glob()`, with a `generateId` that keeps the file's name, dots included. The documentation through a loader of its own, which reads the first line as JSON and the rest as text, and fails unless there are 12 |
| `src/lib/article.ts` | One function for every article, from HTML to HTML, at build time. Each `pre` becomes the copy button (an inner `code` from Markdown is unwrapped, the last line break dropped); each table gets its wrap; each `h2` its id by the original's rule (`slug`), without the page's name in front; each link `#docs/<topic>/<section>` becomes `/docs/<topic>/#<section>` (`introduction`: `/docs/`), and an unknown topic fails the build. Returns the outline and the search entries too |
| `src/lib/site.ts` | The version (highest in the changelog), the one description, the list of all pages for the sitemap, `llms.txt` and the lists, and the JSON-LD |
| `src/scripts/` | `theme.js`, `landing.js`, `harbour.js`, `docs.js`, `copy.js`, `old-links.js`: see "The original's script" |
| `public/preview.png` | 1200 by 630 px, a picture of the landing page's first screen, made with Edge |
| `scripts/check.mjs` | Reads `dist` without a browser: see "The build check" |
| `scripts/compare.mjs` | AC-1: serves the built site and photographs it beside the original; pictures go to `shots/` |
| `test/*.test.mjs` | Browser tests with `playwright-core` (Edge on Windows, Chrome on GitHub) and Node's test runner; `article.test.mjs` needs no browser |
| `server/mcpier-site`, `server/mcpier-site.service`, `server/mcpier-site.timer`, `server/nginx.conf`, `server/test.sh`, `server/README.md` | The program for the server, its timer, the nginx file, its test, and the owner's steps |

Edited or new in the rest of the repository:

| File | Change |
|---|---|
| `.github/workflows/site.yml` | New, the repository's first workflow: see "Publishing" |
| `package.json` | `site:dev`, `site:build`, `site:check`, `site:test`, `site:compare`, each `pnpm --filter @mcpier/site …`. `pnpm build`, `test` and `typecheck` stay as they are, so the gateway's work does not wait for the site |
| `.gitattributes` | New on `main`: `apps/site/reference/** -text`, `apps/site/server/** text eol=lf`; and `development`'s line for `*.sh` |
| `.gitignore` | Allow `apps/site/**/*.md`; leave out `.astro/` and `apps/site/shots/` |
| `.prettierignore` | Leave out `apps/site/reference/` and `apps/site/src/content/docs/` |
| `eslint.config.js` | Leave out `**/.astro/**` and `apps/site/reference/`; browser names for `apps/site/src/scripts`, `scripts` and `test` |
| `pnpm-lock.yaml` | The new packages |
| `README.md` | A link to the site at the top, and the one description |
| `scripts/build-package.mjs`, `test/package.test.ts` | `homepage` becomes the site and `description` the one description; the test's line for `homepage` follows. npm shows them with the next release |
| `CLAUDE.md`, `docs/testing.md` | The site's commands, and the step after a release, which also checks each comparison older than three months again |
| `docs/system-map.md`, `docs/README.md` | The site as a part and how it goes live. "Production: No server", "CI: no `.github/workflows`" and the same words in T-001 are corrected; the gateway's own checks still run by hand |
| `docs/system-review/11-website.md`, `checklists/11-website.md`, and the `README.md` of both folders | New, short, in the template's sections, with a mark on each statement; the walk |
| `docs/system-review/10-platform.md` | The package's new link and description |
| `docs/triage.md`, `docs/handover.md`, `docs/changes/036-website/` | The lines of this change; `corrections.md` and `build.md` |

Migrations: none.

### How the parts work

**The one description** (owner, 2026-12-27), on the site, in the README, on GitHub and on npm: "One local MCP gateway for all your clients and servers." It names no system, so Linux changes nothing in it. The page titles name MCPier. The landing page is exempt from the 70 characters.

**Data in pages.** The version on the landing page and in the JSON-LD comes from `site.ts`. The landing page holds `WebSite` (name, address) and `SoftwareApplication` (name, description, operating system, version, licence, price 0, links to GitHub and npm). Every other page holds `BreadcrumbList`; guides and comparisons hold `TechArticle` with their date as well.

**The original's script.** What people see and do stays; how it is joined changes, because each topic is now a page:

- `theme.js`, every page: the head part as it is, the buttons, and following a change in another tab. It sends the event `mcpier-theme`; `harbour.js`, on the landing page only, listens and draws again.
- `landing.js`: menu, picker, screenshots, dialog. The addresses and texts of the other three screenshots stand in `data-` attributes of their buttons. They load when the page is idle, or at once when clicked.
- `docs.js` keeps: opening and closing the topic list, scrolling it to the current topic, marking the outline while scrolling, `Ctrl K`, the search's keys, Escape, and closing on a click or focus outside. It loses what the build now does: `route`, `hashchange`, the clicks on `#docs/`, and the making of lists, outline and pager.
- Search reads `/search.json`, entries `{ url, page, group, section, title, body }`, when the page is idle or the field gets the focus. Whoever types earlier sees the results when it arrives; if it fails, the original's line for "no match" shows. Scoring, order and the nine results stay.
- In `copy.js` nothing changes. The two empty `catch {}` get a comment, and one unused name goes, for ESLint.
- `old-links.js`, inline in the landing page's head: when the address starts with `#docs`, it is replaced before the first paint. A known topic: its page, with `#section` when there is one. Anything else: `/docs/`.
- Links in the pages: `#docs/…` on the landing page, in the header and the footer get their new addresses, and `#top` becomes `/` outside the landing page.

**Without scripts:** `article.ts` has already done the preparation. A `noscript` list under the picker shows the command for each client.

**The build check** (`check.mjs`) fails when:

- a page lacks its one `h1`, title, description, canonical address or preview image, or two pages share a title or description;
- JSON-LD is not JSON, or lacks a field of its type named above;
- a link inside the site, or its `#section`, has no target; `#docs` is left anywhere; an id is there twice (the icons have ids such as `servers`);
- the sitemap is not exactly the pages without `404.html`, or a page is more than three clicks from the landing page;
- a page loads something from another site: the attributes `src` and `srcset`, stylesheets, `url()` in styles, scripts. JSON-LD and ordinary links do not count;
- npm lacks one of the changelog's versions, or does not answer after three tries.

**Publishing (`site.yml`).** Runs on pull requests and on pushes to `main`, when `apps/site/**`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, the root `package.json` or the workflow changes. On `ubuntu-24.04`, permissions: read. On `main` one run at a time, none cancelled.

1. Job `check`: Node 24, `corepack enable`, `pnpm install --frozen-lockfile --filter @mcpier/site`, then with `pnpm --filter @mcpier/site`: `build`, `check`, `test`; then `server/test.sh`. On `main` it keeps `dist` as an artifact.
2. Job `publish`: only on a push to `main`, after `check`, with `contents: write` for this job alone. It runs no code of the project. It stops when `main` has moved on since, so an old run cannot replace a newer site. Then, in the artifact's folder: `git init`, one commit by `github-actions[bot]` that names the source commit, and `git push --force` to the branch `site-live` with the job's own token.

Actions by their full commit:

| Action | Commit |
|---|---|
| `actions/checkout` 7.0.1 | `3d3c42e5aac5ba805825da76410c181273ba90b1` |
| `actions/setup-node` 7.2.0 | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` |
| `actions/upload-artifact` 7.0.2 | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` |
| `actions/download-artifact` 8.0.2 | `9000827ccba6bdab643e8b6fd33ac0654aef8333` |

**The server** gets `/srv/mcpier-site` (owner: a new system user `mcpier-site`, no shell, no password) and the program `/usr/local/bin/mcpier-site` (owner: root), in bash with `git` and `tar`, which are there. A *copy* is one published state of the site.

- `update` (the timer, every five minutes): asks GitHub for the commit of `site-live`. The same as in `current`: done. Already unpacked in `copies/`: only the link changes. Otherwise it fetches that commit alone and refuses it unless every entry is a plain file or a folder (no links, no submodules), no name starts with a dot, there are at most 2,000 files and 50 MB, and `index.html`, `404.html` and `release.json` are there. It unpacks into `copies/<time>-<commit>`, swaps the link `current` in one step, and keeps the newest five and the live one. Git itself proves that nothing is missing or changed. Any failure leaves `current` alone, shows in `systemctl status`, and is tried again at the next run.
- `back`: points `current` at the copy before the live one and writes the file `hold`; while it is there, `update` does nothing. A second `back` goes one further; with none before it, it says so and changes nothing. `go`: removes `hold` and updates. `status`: what is live, and whether it is held.
- Started as root, the program starts itself again as `mcpier-site`; as anyone else it refuses. One run at a time, through a lock. `MCPIER_SITE_DIR` and `MCPIER_SITE_REPO` name another folder and repository, for the tests.
- The systemd service may write only `/srv/mcpier-site`, cannot see `/var/www`, `/home`, `/etc/nginx`, `/etc/letsencrypt` or `/root`, and cannot gain rights.

**nginx:** today's file, read on 2026-12-27, with these changes; everything else stays, the lines of Certbot and `try_files $uri $uri/ =404` included:

- `root /srv/mcpier-site/current;`
- `error_page 404 /404.html;` and `location = /404.html { internal; }`
- `text/xml` and `text/javascript` added to `gzip_types`
- `location /_astro/` with `Cache-Control: public, max-age=31536000, immutable` for found files only, and the four security headers repeated. Its names change with their content. Everything else keeps today's `no-cache`.

### Order of work

1. Commit the documents of TR-084 and TR-085 on `development`. Cut `feature/website` from `main`, take this folder over, and add the two triage lines, the index line and the handover line there.
2. `.gitattributes`, the ignore files, the original. Build the site with its text, its `v2.3.1` and its footer, and `compare.mjs`. **Gate, stricter than AC-1: no pixel different** in the 78 pictures and in the open states: picker, large screenshot and search results at three widths, the topic list at 390 and 768 px, the menu at 390 px; light and dark.
3. Move the script in parts, list everything the original does as rows of the checklist, and write the tests, old links included.
4. Measure the original with Lighthouse 13.9.1, from the same local server as the new pages later.
5. Correct the text against 2.5.0, in a commit of its own, with the list for the owner in `docs/changes/036-website/corrections.md`. How the commands are run: "Trying the commands".
6. The changelog; the version from `site.ts`; the footer's "Changelog"; metadata, preview picture, files for machines, the 404 page, `check.mjs`. Then measure the landing page, a documentation page and a changelog page (AC-7).
7. The workflow, the server's program and its test, the nginx file from today's.
8. Reviewer, verifier, `build.md`. **The owner approves the pictures, the corrections and the preview picture.** Pull request with AC-9's two trials; the owner merges. `site-live` now exists; the live page has not changed.
9. **Server, each step agreed first:** read the other sites' answers. Make the user, folder and program; run `test.sh` there in a test folder; AC-12; let it fetch; start the timer. Then keep a copy of the nginx file, put the new one, `nginx -t`, reload. Read all sites again. Put today's page back once, then the new site (AC-14).
10. The owner turns off Cloudflare's block of AI crawlers, adds the site to Search Console and Bing, and updates GitHub: the one description, the link, and the repository topics `mcp`, `model-context-protocol`, `mcp-gateway`, `mcp-server`, `claude`, `cursor`, `codex`, `windows`. Check AC-15.
11. Second pull request, from `feature/website-guides`: guides and comparisons, their footer links, the commands of the guides, a second reader for every fact, AC-7 for a guide and a comparison. Its merge is the change for AC-8; `back` and `go` on the server, now with two copies, are AC-10.
12. Merge `main` into `development`. Four weeks later: one look at Search Console, into `build.md`.

### Trying the commands (AC-16)

2.5.0 comes from npm into a temporary folder. **Every command runs with the guard that `scripts/smoke-install.mjs` uses:** a test `MCPIER_HOME` and port, `MCPIER_TEST_FORBIDDEN_HOME`, `MCPIER_TEST_CLIENT_ROOT` and `MCPIER_TEST_REGISTRY_URL`, all four together. MCPier then refuses the owner's data folder, client files, secrets and logon task. The client folder alone is not enough: without the guard it is ignored, and `mcpier apply` would write the owner's real files.

Not run as written, because the guard refuses them or they need a real account: `mcpier secret …`, `mcpier autostart enable` and `disable`, `mcpier auth login` with a real service. Their form is checked against `--help`, and what they do against the README and the tests of 2.5.0. `build.md` names each one.

### Risks

- **The shared server (step 9, the riskiest):** a wrong nginx file could stop the other sites. `nginx -t` runs before each reload, a reload keeps the old settings when the new ones fail, only one file changes, and its copy goes back in one command.
- **The match breaks later,** through corrections or a new Astro. After step 2 only the corrected places, the version and the footer's new links may differ. Versions are fixed.
- **Someone pushes to `site-live` by hand:** it would go live unchecked. Only the owner can push to the repository today.
- **Every `pnpm install` gets larger** by Astro's packages. The npm package does not: it is bundled from the gateway alone, and `test/package.test.ts` checks its files.
- **npm or GitHub does not answer:** the build fails, or the server tries again; the live site stays.
- **Merging `main` into `development`** conflicts in the documents, `README.md`, `CLAUDE.md`, `.gitattributes`, `scripts/build-package.mjs` and its test: solved by hand, both sides kept, the one description on both. `pnpm-lock.yaml` is made again with `pnpm install`.
- **Pages that say nearly the same:** before step 11's pull request each guide is read beside `/docs/clients/`; one with nothing of its own is shown to the owner.

### Proof

| Criterion | Shown by |
|---|---|
| AC-1 | `site:compare` at step 2, and the owner |
| AC-2 | `behaviour.test.mjs`; checklist rows from the original's script; `theme.test.mjs` for the flash and for the button on a documentation page |
| AC-3, AC-4 | `site:check`; `article.test.mjs` |
| AC-5 | `old-links.test.mjs`: 12 topics with a section, one unknown |
| AC-6, AC-13, AC-14, AC-15 | Walk on the server, steps 9 and 10, with what was seen in `build.md` |
| AC-7 | Lighthouse on Edge, phone profile, middle of five runs: the original at step 4, the new pages at steps 6 and 11 |
| AC-8, AC-10 | Walk at step 11 |
| AC-9 | Two trial commits on the first pull request, a dead link and version 9.9.9; both removed |
| AC-11 | `server/test.sh`: a Git object cut short, one changed, a link, a dot name, too many files, more than 50 MB, a missing `index.html`; also `back`, `hold` and `go` |
| AC-12 | Step 9: `systemd-run` with the service's settings writes to `/var/www` and reads `/etc/letsencrypt` |
| AC-16 | "Trying the commands", at steps 5 and 11 |
| AC-17 | Step 11: a second reader with the sources open |

Commands: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `pnpm site:build`, `pnpm site:check`, `pnpm site:test`, `pnpm site:compare` (step 2), `node scripts/check-docs.mjs`. Hands-on: Edge on Windows and a phone's width; the way back is `back` and `go`, a reverted merge, and today's page.

### Rejected alternatives

- **The documentation in Markdown:** its markup would change, and the match with it. The articles stay HTML, so a correction shows as one changed line.
- **Release files on GitHub instead of the branch `site-live`:** they would stand among MCPier's releases, and need the limited API and a checksum of our own. Git brings both proof and history.
- **React for the picker and search:** more to load, and behaviour written again that already exists.
- **Smaller pictures (WebP):** the match comes first, and only one of the four now loads with the page. Looked at again if AC-7 fails.
- **The site's checks inside `pnpm test`:** the gateway's tests take over five minutes already.
- **A Content-Security-Policy header:** wanted, but the page has none today; a triage line of its own.

## Decided while building

- **The server, 2026-12-29 (owner):** one folder, `/var/www/mcpier-site`, a Git copy of `site-live` that is pulled by hand. What the plan says of the program `mcpier-site`, its timer, its user and `/srv` no longer
  holds ([change 045](../045-site-server-one-folder/build.md)).

- **The comparison draws without the graphics card and without partial repainting** (`compare.mjs`). With them the original differs from itself by a few pixels, one
  step of a colour. It now counts the edges of letters too, and the match is still exact: 126 pictures, none different.
- **The four screenshots are lossless WebP,** a third of the size, every pixel the same. With PNG the largest content of the landing page took 3.3 s on Lighthouse's
  phone; AC-7 allows 2.5 s.
- **Fallback fonts with the measurements of Geist,** and both fonts are loaded early. The original had its fonts inside; as files they arrive late and moved
  the text of `/docs/cli/` by 0.175 (AC-7 allows 0.1).
- **`scripts/preview.mjs` makes the preview picture,** without the version, so that it stays true after a release.
- **`publish` compares with what is offered,** not with `main`. It stops when `site-live` holds a newer commit's site (an old run started again by hand), and when the pages are the same,
  which would only push a useful copy out on the server. Stopping because `main` has moved, as planned, could leave a good merge unpublished.
- **`back` does not wait for a running update:** two locks instead of one, so it works within a minute also when GitHub hangs. A new copy's name always sorts after the last, also when the clock
  was set back.
- **`vite` 8.3.4 stands in the root `package.json`:** without it Astro's packages make pnpm link a second Vite, and the dashboard's type check fails.
- **An old address also works when the landing page is open already** (`hashchange`), as in the original.
- **The build check also fails when the changelog lacks an older version that npm has.** A newer one may wait for its page.
- **AC-12 has both proofs:** `sudo -u` for the account's rights, `systemd-run` for the service's limits (`server/README.md`).
- **`mcpier backup`, `restore` and `server import` were not run either:** with the guards they refuse, because they read Credential Manager. Checked like the other three.
- **`test.sh` refuses to run as root,** where the program would change to its own user.
- **`pages.test.mjs`** holds the tests of the changelog, the 404 page and the pages without scripts. What the plan calls `behaviour.test.mjs` is `landing.test.mjs` and `docs.test.mjs`.

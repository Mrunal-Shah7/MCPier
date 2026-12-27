# Spec: A website people and AI searches can find

**Status:** Accepted (owner, 2026-12-27)
**Triage:** [TR-085](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-27
**Modules:** none of today's; a new system review, `11-website`, comes with this change
**EGM review:** spec 2026-12-27: 3 blocker, 22 major, 18 nit; 37 fixed, 1 contested, 3 escalated, 2 declined

## Summary

MCPier is a program on the user's own computer that connects AI clients, such as Claude Code and Cursor, to all their MCP servers through one address. Its website is
one HTML file today. It becomes a site of 35 pages in this repository, built with Astro into plain HTML files, that looks as it does today and
that search engines can read.

**Today:** <https://mcpier.mrunal.tech> is `MCPier-landing.html` (1.1 MB, not in Git, the same as the live page byte for byte), copied to the owner's server by hand. It holds
the landing page and 12 documentation pages, which a script shows by the part of the address after `#`. The address goes through Cloudflare, whose settings for
the whole domain `mrunal.tech` replace `robots.txt` and turn AI crawlers for training away.

## What will change

- **Pages.** Each address ends with a slash:

  | Pages | Address |
  |---|---|
  | Landing page | `/` |
  | 12 documentation pages | `/docs/` (Introduction), `/docs/installation/`, `/docs/clients/`, `/docs/servers/`, `/docs/profiles/`, `/docs/accounts/`, `/docs/tools/`, `/docs/approvals/`, `/docs/configuration/`, `/docs/backup/`, `/docs/cli/`, `/docs/troubleshooting/` |
  | List of the guides, and six guides | `/guides/`, `/guides/what-is-an-mcp-gateway/`, `/guides/claude-code/`, `/guides/claude-desktop/`, `/guides/codex/`, `/guides/cursor/`, `/guides/vs-code/` |
  | List of the comparisons, and one for each product | `/compare/`, `/compare/mcpproxy-go/`, `/compare/mcphub/`, `/compare/1mcp/` |
  | Changelog, and one page for each of the ten versions on npm | `/changelog/`, `/changelog/2.5.0/` and so on, back to `/changelog/2.0.0/` |

- **The design** is the original's: layout, fonts, colours, harbour animation, dark theme, client picker, screenshots, documentation search, and everything they do. Guides,
  comparisons and the changelog use the documentation's layout. The landing page's footer gets three links in its own style: Guides, Compare, Changelog.
- **The text** is the original's, corrected where it no longer fits the version on npm (it was written for 2.3.1). Every correction is listed for the owner.
- **What a search engine reads** is in the page as it is sent, before any script runs: all text, links and pictures; a title and description of its own; the canonical
  address (the one that search engines should list); a preview image for shared links; structured data (facts in a form search engines read): the site's
  name and `SoftwareApplication` on the landing page, the path to the page on the others. No invented ratings.
- **One description** on the site, in the README, on GitHub and on npm: "One local MCP gateway for all your clients and servers." (owner, 2026-12-27), with the npm name `mcpier-gateway` and links to each other. The
  guide "What is an MCP gateway?" says that [`spranab/mcpier`](https://github.com/spranab/mcpier) is another project by someone else.
- **AI crawlers** may read the site for search and for training. The owner turns Cloudflare's block off, which is a setting for all of `mrunal.tech` (owner,
  2026-12-27).
- **Files for machines:** a sitemap, a `robots.txt` that allows everyone, and `/llms.txt`, a list of the pages; the first and the last are made from the pages.
- **A guide** starts with the answer in two or three sentences, then the steps with real commands, how to see that it worked, and what to do when it does not. A
  client's guide holds what is special to that client: its own screens and file, how it reloads, where to see MCPier in it, and its usual failures. What is the same for all stays in
  `/docs/clients/` and is linked.
- **A comparison** has a table of facts with links to their sources, when the other product is the better choice, and the day it was checked. The products are alive: mcpproxy-go, the
  nearest in design, MCPHub and 1MCP. `/compare/` says that Docker's MCP Gateway repository and MCP Router are archived.
- **The changelog** says for each version what a user gets, in plain words, with the day it was published. From 2.1.0 it is written from the release build notes in
  `docs/changes` and the changes they name; 2.0.0 from the README and the commits of its time.
- **Hosting** stays on the owner's server, in a folder of its own.
- **Going live:** a merge to `main` that touches the site builds it and checks it on GitHub, which then offers the finished files. The server looks for new ones every few minutes, takes them, checks that they
  arrived whole and are only plain files and folders, and switches to them in one step. GitHub has no key to the server and no way in. The same build and checks run on the pull request. When
  one fails, the live site stays as it is and GitHub mails the owner.
- **Going back:** the merge is reverted; or, at once, one command on the server puts the version before it back and holds it until it is told to go on. The server keeps the last five
  versions.
- **After each release:** when `npm publish` is done, one pull request brings the changelog, the version and the documentation that changed. The version shown is the changelog's newest.
  The build asks npm whether it exists, and fails if it does not.

## What will not change

- **MCPier itself:** nothing of the site is in the gateway, its dashboard or the npm package. Only the description and link that npm shows change, with the next
  release.
- **The other sites on the owner's server.** Only this site's folder and nginx file change, and one small program with a timer joins them, as a user that can write into
  this folder only.
- **No tracking:** no cookies, analytics or requests to other sites.

## Rules and edge cases

- **What is described is what npm has.** Linux and the other features on `development` appear after their release.
- **Without scripts** every text, link and picture is there, and the picker's commands for all clients are listed. The animation, search, copy buttons, picker, theme button and
  old links work only with scripts.
- **Old links:** `/#docs/profiles/create-a-profile` opens `/docs/profiles/#create-a-profile`. An unknown topic opens `/docs/`, as today.
- **Search** covers the 12 documentation pages, as today.
- **Visitors whose system asks for less animation** get less, as today.
- **An address that does not exist** answers 404 with a page in the site's design. One without the last slash leads to the one with it.
- **The first switch:** today's page and nginx file are kept on the server. nginx's settings are tested before it reads them again, and it is never restarted. Going back to
  today's page is tried once.
- **When the server cannot reach GitHub,** or what it takes is not whole, it keeps the live site and tries again.
- **Facts about other products** come from their own documentation or repository. One that cannot be confirmed is left out.
- **When the match and a speed or accessibility figure disagree,** the match wins, and the owner is told.

## Alternatives considered

- **Keep the one page and add a sitemap and a preview:** an hour's work, but the documentation stays invisible, and it is what people search for.
- **GitHub Pages or Cloudflare Pages:** no program on the server, no nginx change and no risk to the other sites. The owner chose the server (2026-12-27).
- **GitHub sends the files to the server with a key:** a stolen key is a way into a machine with other live sites.
- **Next.js:** made for pages that need a server; as plain files it only sends more script.
- **A ready documentation theme (Starlight):** the documentation would look different.
- **19 pages at the start,** with one page for all comparisons and one for all versions, and fewer guides: less to keep up to date. The owner chose the full set (2026-12-27).
- **A daily build that reads npm's version:** a new number beside old text is how the page came to be wrong.

## Risks and limits

- **Being found takes weeks, and nobody can promise it.** `spranab/mcpier` will stay a result for "MCPier".
- **Pages that say nearly the same** compete with each other and can hurt a new site. Each guide and version page therefore says what no other page says; one that cannot is told
  to the owner before it goes live. Small versions get a short page.
- **The server is shared.** The program can write into this site's folder and nowhere else, takes plain files only, and nothing can call it from outside.
- **Whoever takes over the repository can change the site,** the install command included. GitHub's sign-in protects that, as it protects the code.
- **A step after each release** can be forgotten, and the site then shows the version before it, with text that fits it.
- **Comparisons grow old:** the step after a release checks each again when its date is older than three months.

## Acceptance criteria

"Walk": somebody does it by hand on the running site and writes down what they saw in `build.md`.

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | The rebuilt pages, with the original's text, are photographed beside the original at 390, 768 and 1350 px, light and dark, animation stopped; also with the menu, picker, large screenshot, search results and topic list open | They match: no visible difference, and at most 0.1% of the pixels | picture comparison, the owner's eye |
| AC-2 | Everything the original does is done with mouse and keyboard, from a list made of its scripts | The same happens, and the theme does not flash when a page opens | walk, browser test |
| AC-3 | Every page is read without running scripts | Text, links and pictures are there, with one `h1`, its own title and description, the canonical address, a preview image and structured data valid for schema.org | build check |
| AC-4 | Every link inside the site and every address of the table is opened | None is dead; each is in the sitemap and at most three clicks from the landing page | build check |
| AC-5 | One old `#docs/…` link for each page, with a section, and one with an unknown topic are opened | The new page at the section; `/docs/` | browser test |
| AC-6 | An unknown address, one without the last slash, and `http://` are opened | 404 with the site's page; the right page, at its own address | walk |
| AC-7 | Lighthouse runs on the original and on one page of each kind (landing, documentation, guide, comparison, changelog), phone profile, middle of five runs | SEO 100; accessibility and speed no lower than the original's; largest content within 2.5 s, CLS below 0.1 | Lighthouse |
| AC-8 | A change is merged to `main` | Live within fifteen minutes | walk |
| AC-9 | A pull request holds a dead link, or a version npm does not have | The check fails, and nothing is offered to the server | walk |
| AC-10 | The site is put back by the command on the server; a merge follows; the hold is lifted | The version before is live within a minute and stays; then the newest comes | walk |
| AC-11 | The server is offered files that are cut off, changed, or hold a link to another place | Refused; the live site stays | test of the program, walk |
| AC-12 | The program's user tries to write outside its folder, and to read the other sites' files that are not public | Refused | walk |
| AC-13 | The other sites on the server are read before and after each step there: status, content, certificate, `robots.txt` | The same, but for `robots.txt` where Cloudflare's block is turned off | walk |
| AC-14 | Today's page is put back once, and then the new site again | Each is live within a minute | walk |
| AC-15 | The live address is read from outside, after the owner's step in Cloudflare | `robots.txt` is the site's own; Cloudflare's own log shows no AI crawler turned away; no cookie is set; nothing is loaded from other sites | walk |
| AC-16 | Each command in the documentation and the guides is run with the version on npm, in a test folder and against test clients | It works, or the text is corrected | walk |
| AC-17 | Each comparison is read | Every fact has a source that says so on the day named | second reader |

**Four weeks after going live** Claude and the owner look once in Search Console: which pages are in the index, and whether "MCPier" and "mcpier-gateway" show the
site. The result goes into `build.md`. It is no criterion, because nobody can promise it.

## Who does what

- **The owner,** with exact steps from Claude when it is time: turn off the block of AI crawlers in Cloudflare, add the site to Google Search Console and Bing Webmaster Tools, agree to
  each step of the first setup on the server, approve the pictures and the list of corrections, merge.
- **Claude:** everything else, the setup on the server included, through the owner's `ssh-mcp`. Later merges go live without a step on the server.

## Concerns

- **SDLC-GUIDE.md 6.5 asks for a named person's go-ahead for production, every time.** For the site the owner's merge to `main` is it. npm releases keep their rule.
- **SDLC-GUIDE.md 6.6 says that Claude never holds production credentials.** On the server Claude works through the owner's own connection, for the first setup only, and each step that changes something
  is agreed first.
- **The work starts from `main`,** so that the site can go live before the next release. `main` is then merged into `development`.
- **The original goes into Git** (`apps/site/reference/`), so that the comparison can be repeated.
- **`.gitignore` leaves out new Markdown files;** the site's folder needs an exception.
- **CLAUDE.md, `docs/system-map.md` and the release steps** get the site and the step after a release.

## Questions for the owner

1. The new pages need a link from the landing page. May its footer get three more links, "Guides", "Compare" and "Changelog", in the footer's own style?
   **Answer (owner, 2026-12-27):** yes.
2. May the site move from the server to GitHub Pages, at the same address?
   **Answer (owner, 2026-12-27):** no, it stays on the server.
3. The design stays exactly the same. May outdated facts in the text be corrected, with a list for you to look at?
   **Answer (owner, 2026-12-27):** yes, with a list.
4. 19 pages at the start instead of about 33?
   **Answer (owner, 2026-12-27):** no, the full set. With the two list pages the footer needs it is 35.
5. Cloudflare's block of AI crawlers for training covers the whole domain. Leave it, turn it off for all of `mrunal.tech`, or take this address off Cloudflare?
   **Answer (owner, 2026-12-27):** turn it off for the whole domain.

## Revisions

- **2026-12-27 (owner, with the plan):** the one description is "One local MCP gateway for all your clients and servers."

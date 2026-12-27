# Intent: A website people and AI searches can find

**Status:** Accepted (owner, 2026-12-27)
**Triage:** [TR-085](../../triage.md) · **Raised by:** Owner · **Written:** 2026-12-27 by Claude, from the owner's
request ("i need to make the website dynamic by using a framework … implement SEO and GEO so that my product ranks")
**From:** none
**Build order:** none

## Problem

MCPier has a landing page at <https://mcpier.mrunal.tech>, one HTML file copied to the owner's server by hand. Seen on 2026-12-27:

- Five web searches, one of them for the address itself, did not show it. For "MCPier" another project comes first:
  `spranab/mcpier`, also an MCP gateway, which owns the npm name `mcpier`.
- The 12 documentation pages are behind `#docs/…` in the same file, so a search engine sees one address for everything.
- There is no sitemap, canonical address, preview for shared links or structured data.
- It names version 2.3.1; npm has 2.5.0.

## Proposed outcome

- Every page has its own address, title and description, and a search engine can read it without running scripts.
- People who look for a way to use the same MCP servers in several clients can find MCPier, and can tell it from the other
  project.
- The site looks exactly as it does now.
- A change to the site goes live without copying files by hand.

## Affected users and systems

- **Users:** people who look for an MCP gateway; people who read the documentation; the owner.
- **Modules:** none of today's; the site gets a system review of its own.
- **Outside systems:** the owner's server (nginx, shared with other live sites), Cloudflare, GitHub, npm, Google Search Console, Bing
  Webmaster Tools.

## Constraints

- "Also make sure that the design matches exactly to the original html landing page" (owner, 2026-12-27).
- The server is small and in use: 3.8 GB of memory, 1.3 GB of swap in use, other sites on it.
- Nobody can promise a place in search results or in the answers of an AI.

## Open questions

Answered by the owner on 2026-12-27:

1. What is there at the start? **The landing page, the documentation, setup guides, comparison pages and a changelog.** No blog.
2. Which address? **`mcpier.mrunal.tech` stays.**
3. May AI companies train on the text? **Yes.**
4. How does a change go live? **By itself, from GitHub.**

## Revisions

- **2026-12-27 (owner):** hosting stays on the owner's server; training is allowed for all of `mrunal.tech`, since Cloudflare has one setting for the domain.

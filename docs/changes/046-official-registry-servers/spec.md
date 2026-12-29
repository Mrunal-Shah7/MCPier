# Spec: Official servers first in the registry

**Status:** Accepted (owner, 2026-12-29)
**Triage:** [TR-098](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-29
**Modules:** [08 clients and registry](../../system-review/08-clients-and-registry.md)
**EGM review:** skipped (Claude, 2026-12-29): the owner asked for the fixes before the next release and left the details to Claude; a fresh reviewer reads the finished change instead

## Summary

A search puts the servers of the product's own maker first and marks them **Official**. Every result says who published it.

## What will change

- **Order:** first servers whose publisher is known to be the maker of what was searched for, then those whose publisher has the searched name, then as before.
- **Official:** a badge in the dashboard, `official` in the API, and a mark in `mcpier registry search`. It is given by a list of publishers in MCPier, each checked by hand against the registry.
- **Publisher:** each result says "By github.com/getsentry" or "By notion.com". The registry checks this: only the account or the owner of the domain can publish under it.
- **Found also when far down:** besides the first 300 matches MCPier asks for the ones whose publisher has the searched name, and for the known official servers of that word.
- **Words for products:** "jira" and "confluence" find Atlassian's server, "playwright" Microsoft's, "context7" Upstash's, "terraform" HashiCorp's.

## What will not change

- **What can be added:** servers of others stay in the results.
- **"Recently updated"** keeps its order; the badge shows there too.

## Rules and edge cases

- A maker who is not on the list gets no badge, but a better place when the publisher's name is the searched word.
- A name on a host that gives names to anybody (`…vercel.app`, `…netlify.app`, `…github.io`) belongs to the customer, not to the host.
- A question that fails does not spoil the search: the others' answers are shown.

## Alternatives considered

- **Stars or downloads:** two more services to ask at every search, and they can be bought.
- **Taking a publisher for official because its name fits:** `st.render` and `al.square` are strangers to Render and Square.
- **Hiding servers of strangers:** many are good, and some products have no official one (Slack, 2026-12-29).

## Risks and limits

- **The list ages:** a new maker is missing until a release adds it. Nothing wrong is shown then, only no badge.
- **An account that is taken over** would keep the badge.

## Acceptance criteria

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | "github" is searched and GitHub's own is not in the first 300 | It is the first result, with the badge | core test, walk on the real registry |
| AC-2 | "sentry", "playwright", "jira", "notion" | The maker's server first | core test, walk |
| AC-3 | A stranger's `io.github.someone/github-mcp`, `st.render/x`, `render.vercel.app` | No badge, behind the official one | core test |
| AC-4 | One of the extra questions fails | The other results are shown | core test |
| AC-5 | Dashboard and CLI | Badge and publisher | web and CLI tests |

## Concerns

None.

## Questions for the owner

None open. The details were left to Claude (owner, 2026-12-29).

## Revisions

None.

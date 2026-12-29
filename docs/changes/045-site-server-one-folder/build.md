# Build note: The website on the server is one folder (TR-096)

Branch `fix/site-server-ubuntu`, from `development` at `3b905f2`. Built 2026-12-29, merged (PR 51).

## Problem

The setup of [change 036](../036-website/plan.md) had a program, a systemd service and timer, a user and a folder under `/srv`. The owner wants one folder under `/var/www` and nothing else on the
server.

## Cause

A decision of the owner during the setup.

## Change

- **The server:** `/var/www/mcpier-site` is a Git copy of the branch `site-live`, which holds the finished pages only. `git pull` there, by hand, takes a new state.
- **`site.yml`:** a new state is a commit after the one before, no longer in its place; without that `git pull` would refuse it, and there would be nothing to go back to.
- **Removed:** `mcpier-site`, its service and timer, `test.sh`. **`nginx.conf`** and **`README.md`** follow.
- **CLAUDE.md:** a merge no longer goes live by itself.

## How it was checked

- **The publishing step,** run here against a repository made for it: a first state, the same pages again (nothing published), a new page with one removed, an old run after a newer one (nothing
  published). `git pull` followed, one state back and forward again.
- **On the server:** the folder holds the 53 files of 2.6.0, and `git pull` works as `ubuntu`. The owner put the nginx file in place.
- **Live,** <https://mcpier.mrunal.tech>, 2026-12-29: pages of every kind, the page for an unknown address (404), `.git` refused (403), an old link, the search, lasting files under
  `/_astro/`, no error in the browser. The other sites answer with the same status and size as before.
- Nothing is left of the first setup: no program, service, timer or file.

## Found while building

- Cloudflare puts its own visitor counter (`static.cloudflareinsights.com`) into every page, and its own rules for AI crawlers into `robots.txt`. Both are switched off in the owner's Cloudflare
  account (TR-097).

## Not checked

- The publishing step on GitHub itself: that comes with the next change of the website.

## Way back

`git -C /var/www/mcpier-site checkout --detach HEAD~1` once there is a second state. For the page of before: `root /var/www/mcpier-landing;` in the nginx file.

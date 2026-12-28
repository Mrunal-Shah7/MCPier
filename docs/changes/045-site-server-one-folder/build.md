# Build note: The website on the server is one folder (TR-096)

Branch `fix/site-server-ubuntu`, from `development` at `3b905f2`. Built 2026-12-29.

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
- **On the server:** the folder holds the 53 files of 2.6.0, and `git pull` works as `ubuntu`.

## Found while building

Nothing.

## Not checked

- The publishing step on GitHub itself: that comes with the next change of the website.
- nginx with the new file: the owner puts it in place, because that needs sudo.

## Way back

The nginx file of before (`apps/site/server/README.md`). `/var/www/mcpier-landing` is as it was.

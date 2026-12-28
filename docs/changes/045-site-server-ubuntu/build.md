# Build note: The website's program works as `ubuntu`, under `/var/www` (TR-096)

Branch `fix/site-server-ubuntu`, from `development` at `3b905f2`. Built 2026-12-29.

## Problem

The setup of [change 036](../036-website/plan.md) made a user of its own and put the site under `/srv`. The owner wants neither: the user that is there, `ubuntu`, and
`/var/www`, where the page of before is.

## Cause

A decision of the owner at the start of the setup, not a mistake.

## Change

- **`mcpier-site`:** the account `ubuntu` and the folder `/var/www/mcpier-site`. Started with sudo it changes to `ubuntu` without that user's other groups, because one of them,
  `docker`, is as good as root.
- **`mcpier-site.service`:** the same account. What a user of its own could not do anyway is now forbidden here: of `/var/www` the program sees the site's folder only, and it does not see
  the home folder or Docker.
- **`nginx.conf`, `test.sh`, `README.md`** follow. `/var/www/mcpier-landing` stays as it is, for the way back.

## How it was checked

- `test.sh` on Ubuntu 24.04: 98 passed.
- The service's limits there, with a stand-in for `/var/www`: writing elsewhere, reading the other site, `/home` and sudo are refused. A real update from GitHub works, and a second one finds nothing new.

## Found while building

Nothing.

## Not checked

- Docker's socket was not on the test system.

## Way back

On the server: `sudo systemctl disable --now mcpier-site.timer`, and the nginx file of before (`apps/site/server/README.md`).

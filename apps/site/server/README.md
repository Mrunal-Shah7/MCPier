# The site on the server

`mcpier.mrunal.tech` is served by nginx from `/srv/mcpier-site/current`. GitHub builds and checks the site and puts the
finished files into the branch `site-live`. The program `mcpier-site` on the server looks there every five minutes, takes a new
state, checks it, and switches to it in one step. GitHub has no way into the server.

| File here                                  | On the server                                                 |
| ------------------------------------------ | ------------------------------------------------------------- |
| `mcpier-site`                              | `/usr/local/bin/mcpier-site`, owner root, mode 755            |
| `mcpier-site.service`, `mcpier-site.timer` | `/etc/systemd/system/`                                        |
| `nginx.conf`                               | `/etc/nginx/sites-available/mcpier-landing`                   |
| `test.sh`                                  | nowhere: it tests the program, on GitHub and before the setup |

## Every day

| To                                          | Run on the server                      |
| ------------------------------------------- | -------------------------------------- |
| see what is live                            | `sudo mcpier-site status`              |
| put the version before it back, and hold it | `sudo mcpier-site back`                |
| end the hold and take the newest            | `sudo mcpier-site go`                  |
| not wait five minutes                       | `sudo mcpier-site update`              |
| see why nothing new comes                   | `systemctl status mcpier-site.service` |

A mistake on the site is taken back with a reverted merge on GitHub. `back` is for when it must be gone at once.

## Setup, once

Before and after each part, read the other sites: status, content and certificate must be the same.

1. **The user, the folder and the program.** Copy this folder to the server, then in it:

   ```bash
   bash test.sh ./mcpier-site
   sudo useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin --user-group mcpier-site
   sudo install -d -o mcpier-site -g mcpier-site -m 755 /srv/mcpier-site
   sudo install -o root -g root -m 755 mcpier-site /usr/local/bin/mcpier-site
   sudo install -o root -g root -m 644 mcpier-site.service mcpier-site.timer /etc/systemd/system/
   sudo systemctl daemon-reload
   ```

2. **What it may not do.** All four must be refused; the last two run with the limits of the service:

   ```bash
   sudo -u mcpier-site touch /var/www/x
   sudo -u mcpier-site ls /etc/letsencrypt/live
   box=$(grep -E '^(Protect|ReadWrite|Inaccessible|Private|NoNew|Capability|Restrict|Lock|SystemCall)' mcpier-site.service | sed 's/^/-p\n/')
   mapfile -t box <<<"$box"
   sudo systemd-run --pipe --wait --uid=mcpier-site --gid=mcpier-site "${box[@]}" touch /var/tmp/x
   sudo systemd-run --pipe --wait --uid=mcpier-site --gid=mcpier-site "${box[@]}" ls /var/www
   ```

3. **The first state,** which nobody sees yet:

   ```bash
   sudo systemctl start mcpier-site.service
   sudo mcpier-site status
   sudo systemctl enable --now mcpier-site.timer
   ```

4. **nginx.** The file of before stays beside the new one, outside `sites-enabled`:

   ```bash
   sudo cp -a /etc/nginx/sites-available/mcpier-landing /etc/nginx/sites-available/mcpier-landing.before
   sudo cp nginx.conf /etc/nginx/sites-available/mcpier-landing
   sudo nginx -t && sudo systemctl reload nginx
   ```

   nginx is reloaded, never restarted: when the new settings are wrong, the old ones stay.

## Back to the page of before

`/var/www/mcpier-landing` is not touched.

```bash
sudo cp /etc/nginx/sites-available/mcpier-landing.before /etc/nginx/sites-available/mcpier-landing
sudo nginx -t && sudo systemctl reload nginx
```

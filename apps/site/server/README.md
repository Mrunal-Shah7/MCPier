# The site on the server

`mcpier.mrunal.tech` is served by nginx from one folder, `/var/www/mcpier-site`. It is a Git copy of the branch `site-live`, which holds the
finished pages and nothing else: GitHub builds and checks the site and puts them there. Nothing is built and no program of ours runs
on the server, and GitHub has no way into it.

## Every day

All as the user `ubuntu`, without sudo.

| To                       | Run on the server                                                        |
| ------------------------ | ------------------------------------------------------------------------ |
| take the newest site     | `git -C /var/www/mcpier-site pull --ff-only`                             |
| see what is live         | `git -C /var/www/mcpier-site log -1`                                     |
| put the one before back  | `git -C /var/www/mcpier-site checkout --detach HEAD~1`                   |
| go on to the newest then | `git -C /var/www/mcpier-site checkout site-live`, then the first command |

When: after a merge to `main` that changes the website, once the workflow "Website" has ended. A change of the product alone needs nothing here:
GitHub offers a new state only when a page differs.

A pull changes file after file, so for a moment a visitor may get pages of both states.

## Setup, once

```bash
git clone --branch site-live --single-branch https://github.com/Mrunal-Shah7/MCPier.git /var/www/mcpier-site
```

Then nginx, with `nginx.conf` of this folder. The file of before stays beside it:

```bash
sudo cp -a /etc/nginx/sites-available/mcpier-landing /etc/nginx/sites-available/mcpier-landing.before
sudo cp nginx.conf /etc/nginx/sites-available/mcpier-landing
sudo nginx -t && sudo systemctl reload nginx
```

nginx is reloaded, never restarted: when the new settings are wrong, the old ones stay. Look at the other sites before and after.

## Back to the page of before

`/var/www/mcpier-landing` is not touched.

```bash
sudo cp /etc/nginx/sites-available/mcpier-landing.before /etc/nginx/sites-available/mcpier-landing
sudo nginx -t && sudo systemctl reload nginx
```

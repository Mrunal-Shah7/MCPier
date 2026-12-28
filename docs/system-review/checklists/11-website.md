# Website checklist

_2026-12-27. Everything the original page's scripts did, and what came with the new site. About 20 minutes. Last run: 2026-12-27, W-01 to W-20 pass (change 036's build note); rows
marked (test) are held by `pnpm site:test`, on the original and on the site._

**Build and data.** `pnpm site:build`, then `pnpm site:dev` (`http://127.0.0.1:47820/`), or the live site. No accounts, no data.

**Settings to put back.** The theme: clear `mcpier-site-theme` in the browser's storage.

**Clean-up.** None.

| ID | Who | Do | Expect | Review |
|---|---|---|---|---|
| W-01 | P | Open `/` | Harbour moves; the tag shows the newest version of `/changelog/` | Landing page, The version |
| W-02 | P | Pause and play the animation | It stands still, then goes on; the button's name changes (test) | Landing page |
| W-03 | P | Press the theme button, open `/docs/`, reload | Colours and harbour change; the choice stays, without a flash (test) | Theme |
| W-04 | P | Two tabs: change the theme in one | The other follows (test) | Theme |
| W-05 | P | Client picker with the mouse: choose Codex; open it and click elsewhere | `mcpier apply codex`; it closes (test) | Landing page |
| W-06 | P | Client picker with arrows, Home, End, a letter, Enter, Escape | The focus moves and goes round; Enter chooses, Escape changes nothing (test) | Landing page |
| W-07 | P | Choose each screenshot; enlarge it; close with the button, Escape and a click beside it | Picture, caption and pressed button fit; each way closes (test) | Landing page |
| W-08 | P | Copy the install command and paste it | The command as shown; "Copied!" and a tick for about two seconds (test) | Landing page |
| W-09 | P | At 390 px: open the menu; close it with Escape and with a click elsewhere | It opens and closes; the focus is back on the button (test) | Landing page |
| W-10 | P | `/docs/servers/`: pager forward, then the browser's back | Profiles, then Servers; the list marks the page (test) | Documentation pages |
| W-11 | P | `/docs/cli/`: scroll to the end, click in the outline | The outline marks the section in view (test) | Documentation pages |
| W-12 | P | `Ctrl K`, "remote http", arrows, Enter | Results; it opens `/docs/servers/#remote-http` (test) | Documentation pages |
| W-13 | P | Search "zzz"; close with Escape and with a click elsewhere | "No matching topics"; it closes (test) | Documentation pages |
| W-14 | P | At 390 px: open the topic list, choose Approvals | It opens, the page changes, the list is closed (test) | Documentation pages |
| W-15 | P | Copy an example of several lines | Every line as shown (test) | Text |
| W-16 | P | Open `/#docs/profiles/create-a-profile` and `/#docs/nothing` | The section on the page Profiles; `/docs/`; back does not return to the old address (test) | Rules |
| W-17 | P | Turn on less motion in the system, open `/` | The harbour stands still until Play (test) | Landing page |
| W-18 | P | Open `/changelog/`, a version, the next one | Newest first; the day npm published it; the pager goes to the older one (test) | Pages |
| W-19 | P | Open `/nothing/here/` | Status 404 and the site's own page (test) | Pages |
| W-20 | P | Switch scripts off, open `/` and `/docs/servers/` | All text, four pictures, the command for each client (test) | Built |
| W-21 | A | On the server: the commands "put the one before back" and "go on" of `apps/site/server/README.md` | The version before is live at once; then the newest | Going live |

## YOU

| ID | Why Claude cannot | What the owner does |
|---|---|---|
| W-22 | A judgment of look | Compare the live page with the original on a phone and a computer |

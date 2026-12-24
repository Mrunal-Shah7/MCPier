# Spec: Sign in another browser from the dashboard

**Status:** Accepted (owner, 2026-12-24)
**Triage:** [TR-057](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-24
**Modules:** [10 platform](../../system-review/10-platform.md)
**EGM review:** skipped (owner, 2026-12-24): the owner chose to go ahead without it

## Summary

Settings → Security → Signed-in browsers gets a **Sign in another browser** button. It shows a one-time link with
**Copy**; pasting it into another browser or a private window on this computer signs that browser in.

## What will change

- **Settings → Signed-in browsers:** a **Sign in another browser** button beside "Sign out all other browsers".
  It opens a dialog:
  - Title "Sign in another browser"; text "Open this link in another browser or a private window on this
    computer. It works once, for the next 60 seconds."
  - The link (`http://127.0.0.1:<port>/auth/handoff?code=…`) in a read-only field, with **Copy** ("Link copied").
  - A countdown "Expires in 0:58"; at zero the field greys out and says "This link has expired", and
    **New link** makes another. **New link** is there throughout.
  - Closing the dialog leaves an unused link to expire on its own.
- **When the other browser opens the link:** it is signed in like a browser `mcpier open` signs in, and appears
  in the Signed-in browsers list (this one updates live).
- **API:** none new. The dialog uses `POST /api/session/code`, which the CLI already uses and which needs the
  token or a signed-in session.

## What will not change

- **The link's lifetime and use:** 60 seconds, once, as for `mcpier open`. The admin token never goes in it.
- **Remote access:** the link works only on this computer (127.0.0.1); the gateway still refuses other hosts.
- **A private window:** still forgets its sign-in when closed; it needs a new link next time.

## Rules and edge cases

- The link is never logged, stored or put in the page's address; it is shown only in the dialog.
- Opening the link in the same browser that made it renews that browser's session (no new one is listed).
- Making many links: each is separate; unused ones expire.
- The gateway restarts while the dialog is open: the link stops working; **New link** makes a working one.

## Alternatives considered

- **A code typed on the sign-in page, approved from the CLI:** no link to copy, but it needs a terminal, which is
  what the owner wants to avoid.
- **A longer-lived link:** easier to paste later, but a sign-in link lying around for minutes is a bigger risk;
  **New link** costs one click.

## Risks and limits

- **Someone else at the computer copies the link:** they could already use the dashboard in this browser; the new
  session shows in Signed-in browsers and can be signed out.

## Acceptance criteria

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | Sign in another browser is clicked | A dialog shows a 127.0.0.1 hand-off link, Copy, and a 60-second countdown | web test |
| AC-2 | The link is opened in a browser without a session | That browser lands on the dashboard signed in, and the list shows it | API test, walk |
| AC-3 | The link is opened a second time, or after 60 seconds | The "link no longer valid" page shows, as for an expired `mcpier open` link | existing API test |
| AC-4 | The countdown reaches zero, then New link is clicked | The field says "This link has expired", then shows a new working link | web test |

## Concerns

None.

## Questions for the owner

None.

## Revisions

- 2026-12-24 (owner, from the plan's EGM review): the same browser's session is renewed, not a new one;
  AC-3's page is the "link no longer valid" page. Both describe what the code already does.

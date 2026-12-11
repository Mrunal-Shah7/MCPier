# Spec: Fix what the dashboard review found

**Status:** Accepted (owner instruction "fix all", 2026-12-11; the spec itself was not reviewed before the build)
**Triage:** [TR-019 to TR-034](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-11
**Modules:** [01](../../system-review/01-servers.md), [03](../../system-review/03-client-endpoint-and-meta-tools.md), [05](../../system-review/05-approvals-and-firewall.md), [06](../../system-review/06-call-log-and-usage.md), [08](../../system-review/08-clients-and-registry.md), [09](../../system-review/09-backup-and-restore.md), [10](../../system-review/10-platform.md)
**EGM review:** skipped (Claude, 2026-12-11): the owner asked for every fix in one instruction; the decisions below are open for the owner to overrule in the pull request

<!-- Accepted means the owner's instruction "fix all the found bugs" (2026-12-11). The owner did not see this
     spec before the build: every choice the review left open is listed under "Assumptions". -->

## Summary

The dashboard lists every tool before a search, explains a disabled button or a failed request, offers the fix
for a pasted command line or a taken name, stops calling a missing program a crash, and counts calls the same way
on every page. `search_tools` says "nothing fits" when nothing does, and the registry puts the best match first.

## What will change

- **Tools → Search (TR-034):** before a search, every tool is listed (all servers, or the one chosen), "N tools.
  Search to see how search_tools ranks them."; clearing the box returns to that list.
- **Tools → Try a tool (TR-034):** every tool is listed at once (disabled and unavailable ones marked), with a box
  matching every typed word in the name or description and a Server picker; opened from a server's page, that
  server is chosen.
- **Try a tool (TR-025):** as the model sees it, Run with field errors does not run: "Fix the problem above
  first. To send these arguments anyway, switch to Raw." A `validation_error` from `call_tool` shows its problems;
  the input schema it appends for the model is behind "Raw response".
- **Add server (TR-020, TR-021):** Save on an empty form says "Name is required." and "Command is required." (or
  "URL is required."); a name that is not a slug offers `Use "my-server"`; the connection test says "To test, fix
  this first: …". A Command holding a whole command line shows "This looks like a whole command line…" with
  "Split it", which moves the rest into Arguments (double quotes keep spaces together; a lone `C:\…\x.exe`
  path with spaces is left alone).
- **Paste JSON (TR-022):** an entry whose name is taken offers "Import it as <name>-2" (renames the key in the
  pasted text and previews again) and, for an existing server, "Edit the existing <name>".
- **A missing command (TR-020, TR-023):** the server is `error`, not `crashed`; it is not retried; the page says
  "<name> could not start: its command was not found." with Edit server and Add a PATH folder, without Try
  again. A whole command line in Command gets "It looks like a whole command line: put "npx" in Command and the
  rest in Arguments, one per box (Edit server)."
- **Unexpected failures (TR-024):** the admin API's 500 says "Something went wrong in MCPier: <first line of the
  cause>. The gateway log has the details: <path of gateway.log>". The stack is never sent.
- **Calls page counts (TR-026, TR-008):** a script is not a call; its tool calls are (as on Usage). Totals,
  errors, error rate and durations leave the script row out, so no "(unknown)" server appears; tokens count what
  reached the model (direct calls and scripts' results).
- **search_tools (TR-027):** stop words (a, the, to, for, of, …) are left out; a tool must match every word of a
  one- or two-word query and two thirds of a longer one, else "No tools match …".
- **Registry search (TR-028):** the first 300 matches are read and ranked here: the name or title that is the
  text, then the publisher that is the text, then a name starting with it; past them, the registry's order. While
  the box is empty: "Try: github, filesystem, notion, slack, postgres, playwright, brave".
- **Registry icons (TR-019):** the gateway waits at most 2.5 s for an icon and otherwise answers 503 with
  `Retry-After: 3` while it keeps fetching; the dashboard loads two icons at a time, frees them when you leave the
  tab, and tries a failed one once more after 3 s.
- **Layout (TR-029):** the sidebar shows from 1024 px; below that, the menu button. The header's "Ctrl K" shows
  from 1024 px.
- **Command palette (TR-033):** finds actions (Add a server, from pasted JSON, from the registry, Try a tool, Run
  a script, Search tools as a model would, Connect a client, New profile, Add a secret, Sign in to <server> for
  each server waiting for a sign-in) and, once something is typed, up to 30 tools by name or description, each
  opening in Try a tool.
- **Server page (TR-031):** the Quick actions panel is gone (its actions are in the header and its menu); Try a
  tool opens the picker for this server; the Authorization panel ends "Use Sign in below." instead of sending you
  to the page you are on.
- **Clients (TR-030):** a config path is one line, `%APPDATA%\…`, `%LOCALAPPDATA%\…` or `%USERPROFILE%\…`, the
  full path in its tooltip and in Copy; the profile picker is wide enough for "default (every server)"; the
  profile endpoint wraps.
- **Wording (TR-032):** "at least 1 character"; Code mode "Clients see list_servers, search_tools, call_tool and
  execute. They may need to reconnect…"; the unsaved bar names "Log retention (days)" and "Result size limit
  (KB)"; "The default" / "Its own default" without "(default)"; a script in the call detail wraps, its lines
  numbered.
- **Dialogs (TR-007):** the colour every dialog's background uses is defined, so no dialog is see-through.
- **Relative times (TR-010):** within two seconds either way, "just now".
- **Port and data folder (TR-009):** a gateway started with `MCPIER_HOME` or `MCPIER_PORT` gives the bridge
  `--home <dir>` and `--port <n>` in every stdio snippet (dashboard, `mcpier connect`, the client check);
  `mcpier stdio` accepts both; the approval message links the port in use; Settings → Port says "MCPier is
  running on port N, set when it was started (MCPIER_PORT or --port)…" when they differ.
- **TR-015:** an approval given with no call waiting is valid for 10 minutes from the approval; a restore never
  lowers this computer's approval or firewall mode; a backup profile whose name is not usable is left out (and
  logged); a backup whose authentication tag is not 16 bytes is refused; the registry icon limiter never runs more
  than 6 fetches.

## What will not change

- **The model's error text:** `call_tool` still appends the whole input schema for the model.
- **`search_tools` with a server and no query:** still lists that server's tools.
- **The OAuth callback page:** still says only "an internal error"; it is not behind the admin token.

## Assumptions (the owner did not decide these)

- A-1 (TR-026): a script is not a call, as the Usage page already counted; both pages now agree on that.
- A-2 (TR-027): every word of a one- or two-word query must match; two thirds of a longer one. "create ticket"
  no longer finds `create_issue`; the model is told nothing fits and tries other words.
- A-3 (TR-028): the suggested searches are a fixed list in the dashboard, not from the registry.
- A-4 (TR-022): Paste JSON offers rename and edit, not replace (replace would discard the stored entry).
- A-5 (TR-015): when the backup's approval or firewall mode is weaker, this computer's whole approvals or firewall
  block stays; when it is equal or stricter, the backup's applies (its lists included).
- A-6 (TR-024): the cause and the log path are shown to anyone who can call the admin API, which is already only
  this Windows user.

## Acceptance criteria

The tests named in [build.md](build.md), "How it was checked", and the walk recorded there.

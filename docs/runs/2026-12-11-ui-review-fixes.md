# Run: walk of the dashboard review fixes (change 005), 2026-12-11

- **Build:** branch `fix/ui-review` (repository build)
- **Device or browser:** the owner's Chrome through Claude in Chrome (1536 x 703); the app's built-in browser at
  768 px for the tablet rows
- **Backend:** dev gateway on `127.0.0.1:47801`, a temporary data folder, guarded (`MCPIER_TEST_FORBIDDEN_HOME`,
  `MCPIER_TEST_CLIENT_ROOT`, the fixture registry); fixture servers: stdio `files`, OAuth `notion`, and `broken`
  (command `mcpier-no-such-command-x9`)
- **Data:** three calls (one tool error) and one `mcpier exec` script with two tool calls

| ID | Result | Note |
|---|---|---|
| F-01 | pass | Tools → Search lists all 12 tools before a search; "send email" says "No tools match"; "add numbers" finds `files__add`; clearing the box brings the list back (TR-034, TR-027) |
| F-02 | pass | Server page: one set of actions (Try a tool, Restart, Edit, menu); Try a tool opens the picker with Server = files, 12 tools; "echo" narrows to 3 (TR-031, TR-034) |
| F-03 | pass | Try a tool, `files__echo` with `text` empty: Run does not run; "Fix the problem above first. To send these arguments anyway, switch to Raw." (TR-025) |
| F-04 | pass | `broken`: status `error`, log "Not started", no retries; page "broken could not start: its command was not found." with Edit server and Add a PATH folder, no Try again (TR-023) |
| F-05 | pass | Add server: "My Server!" offers `Use "my-server"`; a pasted `npx -y … "C:\Users\me\My Files"` offers Split it, which gives `npx` and three arguments; the connection test says why it is disabled until then (TR-020, TR-021). Not saved (it would download a real npm package) |
| F-06 | blocked | Paste JSON clash: the preview needs Credential Manager, refused under the guard. Its 500 now reads "Something went wrong in MCPier: Refusing to use the real Credential Manager under tests… The gateway log has the details: <path>" (TR-024 pass). The rename is covered by `add-server.test.tsx` |
| F-07 | pass | Calls: 5 calls, 20% errors, "files 5 (1 errors)", no "(unknown)"; Usage: 5 calls, 20% (TR-026, TR-008). "1 errors" then fixed to "1 error" |
| F-08 | pass | Settings → Port: "MCPier is running on port 47801, set when it was started (MCPIER_PORT or --port)…"; Manual setup's Claude Desktop entry: `stdio --home <temp home> --port 47801` (TR-009) |
| F-09 | pass | Command palette: actions under the pages; "echo" lists three tools (TR-033) |
| F-10 | pass | Delete confirmation is opaque; Cancel leaves the server (TR-007) |
| F-11 | pass | Registry tab: "Try: github, filesystem, …"; leaving it, Tools' requests took 4-46 ms (TR-019, TR-028). Not searched: the fixture registry's icons point at real websites |
| F-12 | pass | 768 px: menu button instead of the sidebar, the jump box fits, the Servers table fits without sideways scroll (TR-029); the attention row for `broken` first offered Restart, fixed (Edit only) and walked again; client paths read `%LOCALAPPDATA%\…\Claude\claude_desktop_config.json` after a second fix (TR-030) |

**Outside the checklist:** once, right after Chrome lost the first tab, Clients' requests waited 31-41 s in the
browser while the gateway answered them in 1-6 ms when they arrived; not reproduced in two more tries. Logged as
TR-035.

**Put back:** the gateway stopped, the fixture servers stopped, the temporary folder deleted, the Chrome tab closed,
the built-in browser's viewport reset. Nothing was saved to a real client, Credential Manager or npm.

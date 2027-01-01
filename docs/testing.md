# Hands-on testing

_How a change is checked in the running product, by Claude or a person. Each journey is walked once: by the verifier
for a standard or full change, by the builder for a light one. Checklists are in
[system-review/checklists/](system-review/checklists/README.md); each run is logged in [runs/](runs/README.md)._

## What it is

MCPier is driven three ways, all on this machine: the dashboard in a browser (`http://127.0.0.1:<port>/`), the
`mcpier` CLI, and the MCP endpoint (`/mcp`) through a client or the Tester. Claude can do all three against a
**dev gateway** (its own data directory and port). Claude cannot drive a real MCP client app (Claude Desktop,
Cursor…) or sign in to a real OAuth provider; those rows are YOU.

## Tools

| Need | Tool | Note |
|---|---|---|
| Acting (click, type) | The Claude desktop app's built-in browser (`mcp__Claude_Browser__*`) | Sign in with a fresh link from `mcpier open --print-url` (valid 60 s, once) |
| Looking (screenshot, page text, UI tree) | Built-in browser: `get_page_text`, `read_page`, `find`, screenshots | `get_page_text` reads `main`; dialogs need `read_page` on the dialog or a screenshot |
| CLI and API | `node apps/cli/dist/mcpier.js …` with `MCPIER_HOME` and `MCPIER_PORT` set; `curl` for `/healthz` | `--json` on most commands |
| Logs | `<data dir>\logs\gateway.log` (JSON lines; errors are `"level":50`), `logs\<server>.log`, browser console and network (`read_console_messages`, `read_network_requests`) | Read them in the same step as the screenshot; most bugs show there first |
| Database | `<data dir>\mcpier.db` (SQLite; open read-only) | Only for D rows; the gateway is the only writer |

## The website

`apps/site` needs no gateway. `pnpm site:build`, then `pnpm site:check` and `pnpm site:test`; `pnpm site:dev` shows it on
`http://127.0.0.1:47820/`. Its checklist is [11-website](system-review/checklists/11-website.md). `pnpm site:compare`
compares it with the original page pixel by pixel; since the text was corrected, it finds the corrected places.
How it reaches the server, and the way back: [apps/site/server/README.md](../apps/site/server/README.md).

## Set up once

- `pnpm install` and `pnpm build` (the dashboard is served from `apps/web/dist`).
- A temporary folder for the data directory, and for client checks a temporary client folder with
  `.cursor\` and `AppData\Roaming\Code\User\` inside, so Cursor and VS Code count as found.

## Before each run

- **Never** the real data directory `%LOCALAPPDATA%\MCPier` or port 47800: the owner's own gateway runs there.
- Choose the phase:
  - **Guarded** (default): set `MCPIER_TEST_FORBIDDEN_HOME="$LOCALAPPDATA\MCPier"` and
    `MCPIER_TEST_CLIENT_ROOT=<temporary client folder>`. Client files, the logon task, the registry and the update
    check then stay off the real ones, but Credential Manager is refused too (Secrets answers 500, backup fails).
  - **Unguarded**, only for rows that need Credential Manager: without those two variables. Credential Manager is
    shared with the owner's real install, so only `mcpiertest-…` secrets may be created or deleted; never open
    Clients or press Apply on an unguarded gateway (it reads and writes the real client files).
- Start: `export MCPIER_HOME=<temp> MCPIER_PORT=47801; node apps/cli/dist/mcpier.js start --no-open`.
- Add the fixture server: `mcpier server add fixture -- node <repo>/packages/test-fixtures/dist/stdio-server.js`.
- Note every setting the run will change.

## During the run

- One checklist row at a time: do, look, read the logs, record the result.
- Record what was seen (the text, the count, the state), not "works".
- A row that cannot be done is `blocked` with what is needed, never skipped.
- Something wrong outside the checklist is noted in the run log and gets a triage line.

## After the run

- Put back every setting changed. Remove the data the run created (profiles, `mcpiertest-…` secrets) and check it
  is gone.
- `mcpier stop`, then delete the temporary data and client folders.
- Write the run log, add its line to the index, open triage lines for failures, update the system review
  ([observed] marks, "Not yet checked").
- Stop what was started, or say in the handover that it is still running.

## Who does each row

| Mark | Who |
|---|---|
| P | Claude, through the dashboard in the built-in browser |
| A | Claude, through the CLI, `curl` or the logs |
| D | Claude, by reading `mcpier.db` |
| YOU | The owner: a real MCP client app, a real OAuth account, a real client config, a judgment of look and feel |

## Limits

- No real MCP client app: in-chat elicitation (approvals, URL sign-in) and cards in a real chat are not seen.
- No real OAuth provider sign-in; only the OAuth fixture in automated tests.
- The guarded phase cannot show Credential Manager; the unguarded phase must not touch real client files.
- Only Windows 10 on this machine; Windows 11 and arm64 are not checked.
- Linux is checked in WSL: `scripts/linux-try.sh` copies the working tree into a distribution, runs the `node` tests or the
  smoke install there and removes it. WSL is not a server: no sign-in over SSH, another kernel. The dashboard's end-to-end
  test runs on Windows only.
- The built-in browser is Chromium; the end-to-end test uses Edge.

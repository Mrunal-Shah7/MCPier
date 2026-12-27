# Smoke checklist

_2026-12-10. A quick pass over the whole product: start, sign in, each main area, sign out, stop. About 20
minutes. Last run: [2026-12-10](../../runs/2026-12-10-smoke.md)._

**Build and data.** `pnpm build` on the branch under test. A fresh temporary data directory and port 47801 (never
the real `%LOCALAPPDATA%\MCPier` or port 47800). Phase 1 (rows S-01 to S-06, S-08 to S-14) runs under the test
guard with a temporary client folder; phase 2 (S-07, S-15, S-16) runs without the guard, because the guard refuses
Credential Manager. See [../../testing.md](../../testing.md), "Set up once" and "Before each run". The only server
is the stdio fixture (`packages/test-fixtures/dist/stdio-server.js`), with `MCPIER_FIXTURE_IMAGES=1` in its
`env` (13 tools, `image` among them; change 009).

**Settings to put back.** None: every setting changed lives in the temporary data directory.

**Clean-up.** Delete the `smoke-test` profile (S-13) and the `mcpiertest-smoke` secret (S-07) and check both are
gone; stop the gateway (S-16); delete the temporary data and client folders.

| ID | Who | Do | Expect | Review |
|---|---|---|---|---|
| S-01 | A | `mcpier start --no-open`, then `mcpier status` and `curl http://127.0.0.1:47801/healthz` | `MCPier started (pid …)`; status shows the port 47801, the temporary data directory and `Install: repo`; healthz `{"service":"mcpier","version":"<version>","status":"ok"}` | 10, How it works: one process |
| S-02 | P | `mcpier open --print-url`, open the link within 60 s | The Servers page, signed in; header "Live"; sidebar endpoint `http://127.0.0.1:47801/mcp` | 10, dashboard sign-in |
| S-03 | A | `mcpier server add fixture -- node <repo>/packages/test-fixtures/dist/stdio-server.js`, then `mcpier server list` | `fixture is ready (… 12 tools)`; list shows `fixture  stdio  ready … 12/12` | 01, Run |
| S-04 | P | Servers page | Row `fixture`, Ready, `of 12` tools on; header "1 of 1 ready" | 01, Run |
| S-05 | P | Open `fixture` → Overview, then Activity | Overview: Command `node`, the fixture path, Protocol `auto → 2025-11-25`; Activity: server output with `[fake-stdio] ready pid=…` and `Connected` | 01, How it works |
| S-06 | P | Edit on `fixture` → JSON tab | The stored entry as JSON with a **Valid** badge; Cancel leaves without saving | 01, Edit |
| S-07 | P | Secrets → New secret `mcpiertest-smoke` with a throwaway value → Save; then Delete on its row → confirm | Toast "Saved the secret mcpiertest-smoke." and the row shows Stored, Not used; the confirmation names the secret; toast "Deleted the secret mcpiertest-smoke."; `mcpier secret list` no longer lists it | 02, Secrets |
| S-08 | P | Tools → Try a tool, `fixture__echo`, text `smoke hello`, mode "As the model sees it", Run | Result OK with a duration, text `smoke hello`; a History row "model" | 03, Tester |
| S-09 | P | Calls; then Try a tool, `fixture__image` with kb `300`, Run, and open that call in Calls | The echo call: client `dashboard-tester`, OK; its detail shows Arguments `{"text": "smoke hello"}` and the Result. The Tester draws a gradient image; the image call's detail shows **Images (1)**, `image/png · 300.0 KB` and the same picture, and its Result reads `[image kept apart by MCPier: 300.0 KB]` | 06, Recording; Images |
| S-10 | P | Try a tool → Script, `const r = await tools.fixture__add({ a: 2, b: 3 }); return r;`, Run | OK, "1 tool call", Returned `{"sum": 5}`; the Calls page shows a Script row with "1 tool call" | 04 |
| S-11 | P | Settings | Approvals "Off" ("Every tool runs without asking."); Firewall "Warn"; About shows the temporary data directory and `127.0.0.1:47801` | 05; 10, Settings |
| S-12 | P | Usage | Calls and Scripts count the runs above; Heaviest tools lists `fixture / add` and `fixture / echo` | 06, Usage |
| S-13 | P | Profiles → New profile `smoke-test` with `fixture` → Create; then Delete smoke-test → confirm | Card with endpoint `http://127.0.0.1:47801/mcp/p/smoke-test`; the dialog says clients with its URL stop working; toast "Deleted the profile smoke-test." | 07 |
| S-14 | P | Clients (temporary client folder with `.cursor\`) → Apply… on Cursor → Apply; then Undo in History → Undo | Preview: new file, Added `mcpier` with `"url": "http://127.0.0.1:47801/mcp"`; Cursor shows "Set up"; after Undo, "Missing"; backups in `backups\clients\cursor\` | 08, Every write; Undo |
| S-15 | A | `mcpier backup <temp>\smoke-backup.json --server fixture`, then `mcpier restore <same file> --dry-run` | `Backup saved … 1 server.`; preview lists `fixture  yes  skip`; `Dry run: nothing was changed.` | 09 |
| S-16 | P, A | Header → Sign out; then `mcpier stop` and `mcpier status` | The "Not signed in" page with `mcpier open`; `MCPier stopped.`; `MCPier is stopped.` with exit code 3 | 10, dashboard sign-in |
| S-17 | P | Skills → Add skill → Folder: a small folder with a `SKILL.md`; Save; `mcpier skills list`; switch it off; Remove | Name, files and text before saving; then `@own:<name>` in the list, `off`, and gone | 03, 10: since change 034 |

## YOU

| ID | Why Claude cannot | What the owner does |
|---|---|---|
| Y-01 | Needs a real MCP client app connected to the gateway | Connect Claude Code to a dev gateway (`mcpier connect claude-code` on the dev port), ask it to search and call a fixture tool, and check the call appears in Calls |
| Y-02 | Needs a real OAuth provider account | Add a real OAuth server on a dev gateway, sign in, call a tool, sign out |

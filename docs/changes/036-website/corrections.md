# Corrections of the website's text

_For the owner: what the new site says differently from the original page, which was written for 2.3.1. Each was tried with
`mcpier-gateway` 2.5.0 from npm in a test folder, or read in its code. Nothing else in the text changed._

| Page | The original said | The site says | Why |
|---|---|---|---|
| Landing page | v2.3.1 | v2.5.0, from the changelog | npm has 2.5.0 |
| Landing page, the text that search results show | Connect Claude, Codex, Cursor and VS Code to one local MCP gateway. Manage servers, … | One local MCP gateway for all your clients and servers. | The one description (owner, 2026-12-27) |
| Every page's footer | — | A link "Changelog" | Agreed in the spec |
| Approvals and firewall | Open **Settings → Approvals** | Open **Settings → Security** | Settings has tabs since 2.3.0; Approvals is a panel in the tab Security |
| Approvals and firewall | An approval covers the arguments shown. | An approval covers the arguments shown and, for a server with several accounts, only the account named in the request. | New in 2.5.0 |
| Tools and code mode | open the tool tester; the tester's Script mode | open **Tools → Try a tool**; the Script mode of **Try a tool** | The page has that name since 2.1.0 |
| Tools and code mode | Under **Settings → Code mode** | Under **Settings → Tools & search** | The tab's name since 2.3.0 |
| CLI reference | `mcpier status`: Show the port, version, and connection counts. | … and server counts. | The command shows how many servers there are |
| Connect clients | Follow the client-specific instructions printed after applying the change. | Close every Claude Code session before applying to it, because it rewrites its file while it runs. For the other clients, follow the instructions printed after applying the change. | MCPier prints it only after applying, when it is too late |
| Connect clients | Import reads server entries from the client into MCPier. Apply points the client at the gateway. | Import reads server entries from the client into MCPier and points the client at the gateway. Apply only does the second part. | `import-client` also adds MCPier's entry to the client |
| Secrets and accounts | — | Accounts of a remote server can sign in differently. Use `mcpier server account auth` with `--oauth` or `--headers`, or choose **Change sign-in** on the account's row in the dashboard. | New in 2.4.0 |
| Configuration | — | For another browser or a private window, use **Settings → Security → Sign in another browser**. | New in 2.4.0 |
| Connect clients | — | For one client step by step, with its own checks and fixes, see the guides. | The guides are new |

**The four screenshots** showed `v2.2.0` in small print. On the owner's word (2026-12-27) they are new ones, of 2.5.0, with made-up servers and calls.

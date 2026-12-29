<div align="center">

<img alt="The MCPier logo: a violet MCP plug figure holding a terminal, with connections running out on both sides" src="https://raw.githubusercontent.com/Mrunal-Shah7/mcpier/main/assets/logo.png" width="160">

# MCPier

**One local MCP gateway for all your clients and servers.**

Add your MCP servers once. Point every client at MCPier. Done.

[![Version 2.7.0](https://img.shields.io/badge/version-2.7.0-10b981)](#install)
[![Platform: Windows and Linux](https://img.shields.io/badge/platform-Windows%20%7C%20Linux-0078d4)](#requirements)
[![Node.js 24](https://img.shields.io/badge/node-24-339933)](https://nodejs.org/)
[![MCP 2026-07-28](https://img.shields.io/badge/MCP-2026--07--28%20stateless-8b5cf6)](https://modelcontextprotocol.io/)
[![License: MIT](https://img.shields.io/badge/license-MIT-f59e0b)](LICENSE)

[Website](https://mcpier.mrunal.tech/) · [Documentation](https://mcpier.mrunal.tech/docs/) · [Features](#features) · [Install](#install) · [Quick start](#quick-start) · [Connect your clients](#connect-your-clients) · [Commands](#commands) · [Security](#security)

![The MCPier dashboard: the Servers page with the gateway overview, filters, search, a list or grid view, and each server's status, transport, tools and 7-day calls](https://raw.githubusercontent.com/Mrunal-Shah7/mcpier/main/assets/screenshots/servers.png)

</div>

## Why MCPier

Every MCP client wants its own copy of your servers. Claude Code, Codex, Grok Build, VS Code and Claude Desktop each have their own config file, their own secrets and their own sign-ins, so one new server means five edits and five places to leak a token.

MCPier sits in the middle. Your clients connect to **one** local endpoint, MCPier runs every server behind it, and you manage all of it from a single dashboard or CLI.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Mrunal-Shah7/mcpier/main/assets/architecture-dark.svg?sanitize=true">
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/Mrunal-Shah7/mcpier/main/assets/architecture-light.svg?sanitize=true">
    <img alt="MCPier architecture: Claude Code, Claude Desktop, Codex, Cursor (now Grok Build), VS Code and any MCP client connect to one MCPier endpoint. MCPier connects to local stdio servers and remote Streamable HTTP servers that use OAuth or header authentication." src="https://raw.githubusercontent.com/Mrunal-Shah7/mcpier/main/assets/architecture-dark.svg?sanitize=true" width="100%">
  </picture>
</p>

## Features

### Unified Endpoint

Clients add MCPier once, at `http://127.0.0.1:47800/mcp` or through the stdio bridge. Add, remove or reconfigure servers in MCPier and every client sees the change, without touching the client's config again.

### Apply to client, Import and the MCP registry

- **Apply to client and Import:** `mcpier apply <client>` (or **Apply** on the Clients page) adds MCPier to Claude Desktop, Grok Build (formerly Cursor), VS Code, GitHub Copilot, Codex, Claude Code, Devin, Cline or OpenCode after a preview and a backup, and Undo puts it back; `mcpier import-client <client>` brings a client's own servers into MCPier, secrets into the secret store.
- **The MCP registry:** search the official MCP registry (or browse what was updated lately) and add a server from it (npm, PyPI or remote), pinned to its version, with a notice when a newer one is published. The product maker's own server comes first with an **Official** badge, and each result says who published it. Results show each server's icon and which ones you already added; **More details** opens inside the row, the arrow keys move between results, and **Load more** brings the next page. The gateway fetches the icons, so the dashboard still loads nothing from other sites; a server's website favicon is fetched only when you open its details, and the icon carries over when you add it.

### Several accounts per server

- **One server, several logins:** a server's own credentials are its `default` account. Add more on the server's page (**Accounts**) or with `mcpier server account add`. Each account sets its own values for some env variables (stdio) or headers (http).
- **Each account its own sign-in:** every account of a remote server, the default one included, signs in with **Headers** (such as an API key) or **OAuth** (its own browser sign-in, optionally with its own client ID), whatever the server uses; **Change sign-in** on its row (or `mcpier server account auth`) switches it. An OAuth account of a header server sends none of the server's secret headers. Leaving OAuth signs the account out and forgets its sign-in. A server with no credentials (no headers and no OAuth, or a stdio server with no env variables) offers no **Add account**: a second account would have nothing of its own.
- **The model chooses:** `list_servers` names each server's accounts and its default; `call_tool` takes `"account"`, and a script passes `{ account }` after the arguments. A call that names none uses the default. An account other than `default` connects the first time a call uses it. If the server's own sign-in is missing but the default account is another one that works, MCPier connects that one and its tools stay available. A setup without accounts sees exactly the same tools as before.
- **Per profile:** a profile can choose a server's default account and limit which accounts its clients may use. The call log records the account of each call and filters by it; firewall and approval rules apply to every account alike, but each approval you give covers one account.

### Backup and restore

- **Move to another computer:** Settings → **Backup & restore** (or `mcpier backup` and `mcpier restore`) saves your servers, the profiles that list them and, if you like, your settings to one file. The secrets those servers use go with them, encrypted with a passphrase you choose (scrypt and AES-256-GCM); sign-ins stay on this computer, so OAuth servers sign in again. Or leave them out: then the file only names them, and needs no passphrase.
- **Restore with a preview:** before anything changes you see which servers clash with ones already here (skip, replace, or keep both under a new name), which secrets exist already (keep or overwrite), the paths that move from the old user folder to this one, and any command not found on this computer. Profiles with the same name are merged; the port always stays this computer's.

### Profiles

- **Profiles:** give each client only the servers it needs. A profile is a named list of servers; a client connected to `http://127.0.0.1:47800/mcp/p/<name>` (or the stdio bridge with `--profile <name>`) sees only that profile's servers and tools, while `/mcp` still sees everything.

### Supports stdio and Streamable HTTP servers

- **Local stdio servers:** paste the command (`npx`, `uvx`, an `.exe`, anything). MCPier starts them hidden, watches them and restarts them when they crash.
- **Remote Streamable HTTP servers:** paste the URL. MCPier connects with the stateless `2026-07-28` protocol or falls back to legacy sessions automatically.

### 🔐 OAuth and header-based auth

- **OAuth:** MCPier handles the whole sign-in: discovery, dynamic client registration or your own client ID, the browser flow (its window closes by itself), scopes, step-up and automatic token refresh. Tested with Notion, Atlassian and Canva.
- **Headers and environment variables:** `Authorization: Bearer secret:github-token`. The `secret:` reference is resolved from the secret store (Windows Credential Manager, or an encrypted file on Linux) at run time, so the value never sits in a config file.

<p align="center"><img alt="A server's page with its Authorization card: client registration, issuer, granted scopes, token expiry and the sign-in actions" src="https://raw.githubusercontent.com/Mrunal-Shah7/mcpier/main/assets/screenshots/server-auth.png" width="85%"></p>

### Built for the stateless MCP spec

MCPier speaks the [`2026-07-28` MCP specification](https://blog.modelcontextprotocol.io/posts/2026-07-28/), where requests are stateless and no session handshake is needed. Older clients and servers on `2025-11-25` sessions keep working: MCPier serves both on the same endpoint and negotiates per server (`--protocol auto | modern | legacy`).

### Small context, any number of servers

Clients don't load hundreds of tool definitions up front. MCPier exposes three meta-tools:

| Meta-tool      | What it does                                              |
| -------------- | --------------------------------------------------------- |
| `list_servers` | What is connected and whether it's ready                  |
| `search_tools` | Finds the right tools by what they do, across all servers |
| `call_tool`    | Runs a tool on the server that owns it                    |

Only the tools the model searches for reach its context, whether you run 3 servers or 30.

- **Code mode:** a fourth meta-tool, `execute`, lets the model write one short script that calls several tools and returns only what it needs, so large results never reach its context.

### Code mode

`execute` runs a short JavaScript or TypeScript script in a sandbox (QuickJS, in its own thread). Inside, each tool of the client's profile is a function: `await tools.github__list_issues({ … })`, plus `mcp.search`, `mcp.call`, `mcp.listServers` and `console.log`. The script returns only what it chooses; the Call log shows the script with the calls it made, and Usage shows the tokens it kept out of the model's context.

- **What clients see** (Settings → Code mode, or `mcpier settings set codeMode.exposure <mode>`): `classic` (`list_servers`, `search_tools`, `call_tool`), `code` (`execute` instead of `call_tool`) or `both` (the default). Clients may need to reconnect to see a change.
- **What these tools tell the model** (Settings → Tools & search → **Texts for the model**): read the description of each meta-tool and the instructions MCPier sends when a client connects, and put your own words in their place, up to 2,000 characters each. **Restore default** brings MCPier's own back. From the terminal: `mcpier settings set metaDescriptions.search_tools "<text>"`, and `null` to restore.
- **Limits:** 30 seconds and 64 MB per script, 25 tool calls per script by default (`codeMode.maxToolCalls`, up to 500), 5 calls at once, 4 scripts at once. No network, files or modules inside the sandbox.
- **Try one:** `mcpier exec script.ts`, or the Tester's **Script** mode.

### Approval before risky tools

Choose which tool calls wait for your OK (Settings → Approvals, or `mcpier settings set approvals.mode destructive`):

- `off` (the default), `destructive` (tools marked `destructiveHint`), `writes` (every tool not marked `readOnlyHint`) or `all`.
- `approvals.alwaysAsk` and `approvals.neverAsk` list full tool names (`server__tool`) that override the mode.

How you're asked depends on the client. One that supports MCP elicitation asks in the chat: **Approve once**, **Always approve** or **Deny**. Any other client, and code mode scripts, wait for you in the dashboard, where a card appears on every page with the tool, the client and its (redacted) arguments. The call waits `approvals.waitSeconds` (50 by default). If you answer later, the model can call again with the same arguments within 10 minutes. An approval covers exactly the arguments shown and, for a server with several accounts, only the account named in the question. "Always approve" lasts until MCPier restarts, also for that one account, and you can revoke it in Settings → Approvals.

### Prompt-injection firewall

MCPier reads every tool result before the model does. It looks for text written to steer the model: invisible characters (Unicode tag characters, bidi overrides, runs of zero-width characters), attempts to override the model's instructions, fake system or chat-role markers followed by an order to the model, requests to hide the text or the call itself from you, orders to run a named tool, and requests to send data elsewhere.

- **Warn** (the default): hidden characters are removed and a note in front of the result tells the model that it is data, not instructions.
- **Block:** the result is held back and the model gets an error. The call log keeps the original, marked **Blocked by firewall**.
- **Off:** results pass through unread.

Change it in Settings → Firewall, or with `mcpier settings set firewall.mode block`. Servers you trust can skip the scan (`firewall.trustedServers`). The rules are pattern-based and deliberately narrow: they catch common injections, not every possible one.

### Skills and instructions that come with servers

Some MCP servers bring their own skills: instructions that teach an agent to use their tools well. MCPier passes them on, and the usage instructions a server sends when it connects:

- **In clients that know MCP skills**, such as Claude Code, they appear as MCPier's own: `/mcpier:issue-triage`.
- **In every other client**, `search_tools` shows matching skills above the tools, and `load_skill` reads one. It is listed only while a server has a skill to offer.
- **Instructions** appear in `list_servers`, at most 2,000 characters a server.
- **Always named:** the agent is told which server wrote a skill, and that it does not come from you. A skill runs nothing by itself, and its tools go through approvals and the firewall like any other.

The **Skills** tab on a server's page shows each skill, its files and its switch, and what MCPier cannot offer and why. The firewall reads a skill's description and file names when it is listed and each file when an agent first asks for it. Text that looks written to steer the model switches the skill off until you have looked and switched it on; hostile instructions are left out. These rules are patterns: they miss some, so look at a skill before you rely on it.

### Your own skills

A skill is a folder with a `SKILL.md`: it tells an agent how you want something done. Add yours on the **Skills** page, or in the terminal, and every connected client can find and read them:

```bash
mcpier skills add ./release-notes
mcpier skills add https://github.com/owner/repository/tree/main/skills/release-notes
```

- **You see it first:** name, files, text, and what the firewall finds in any of them. It is saved after you confirm.
- **For all or for some:** a skill can belong to a server, to some profiles, or to every client. `list_servers` names yours, so agents know they are there.
- **From GitHub** it comes from public repositories and stays at the version you looked at. MCPier looks once a day for a newer one, shows what changed, and takes it only when you say so.
- **Not an editor:** to change a skill's text, add it again. Up to 512 files and 5 MB each. Backups include them.

### Know when a server changes its tools or skills

A tool's description and schema are text the model trusts, and a server can change them at any time. MCPier remembers the version of each tool you last saw and tells you when a server lists another one:

- **A notice** in the notifications drawer: "github changed 3 tools and added 1, 1 with a warning".
- **The Changes tab** on the server's page: old and new side by side, with new, gone and changed-back tools named. The firewall's rules are run over the new text, and a match is shown as a warning with the passage.
- **You decide:** nothing is held back and a changed tool keeps working. Turn it off there, or press **Mark all as seen**. A server that changes often can be silenced with **Don't notify me about this server** (`notifyChanges: false` in `config.json`).

Skills and instructions are on the same list: a changed skill stays on offer, and the list names its changed files.

What a server lists the first time counts as seen, and so does everything MCPier already knew before this feature. Only a server's own account is compared.

### Sign in from the chat

When a server that uses OAuth needs sign-in, the model doesn't just say "fix it in MCPier". `list_servers` and `call_tool` give it a one-time sign-in link (`http://127.0.0.1:47800/auth/connect?code=…`) to hand to you. Opening it starts that server's sign-in in your browser, just like the dashboard's **Sign in** button. Each link works once and expires after 10 minutes.

A client that supports URL-mode elicitation is asked directly: it opens the sign-in page, and the call runs as soon as you've signed in.

### Cards in the chat

Some servers send interactive cards with their results (MCP Apps), such as Asana, Figma or Slack. MCPier passes them through to clients that can show cards, like Claude: a server's card tools appear under their own names, the card's HTML is read through MCPier, and the card can call its own server's tools. The tools a card calls are offered to the card only, so the model's tool list stays short; the model keeps finding everything else with `search_tools`. Every call still goes through approvals, the firewall and the call log. Clients that don't show cards see no change.

Turn it off in Settings → Cards in the chat, or with `mcpier settings set apps.enabled false`. Off also tells servers that MCPier cannot show cards, so a server that would otherwise answer with a form to fill in (GitHub's pull request and issue tools) acts directly; turn it off if your chat app does not show cards. Servers on older connections restart when you change it, and clients may need to reconnect.

If a card doesn't appear, check three things. The server's page should show a **Cards** badge, which means its tools declare a card. Restart the gateway after updating MCPier with npm by hand, because a running gateway keeps its old code. The gateway log has a `MCP client listed tools` line for each client, which says whether that client can show cards (`showsCards`) and how many card tools it got.

### Dashboard and CLI

Everything works both ways. The **web dashboard** has servers with their real logos and live status, a tool catalog with per-tool toggles, a tool tester, a JSON editor for server entries, a secrets page, Apply to client and copy-paste setup, and the MCP registry. Servers show as a table or a grid with a search box, a notifications drawer gathers everything that needs you (approvals, sign-ins, servers that stopped, changed tools, an update), and Settings and Clients are split into tabs. The **`mcpier` CLI** does the same from a terminal, and is scriptable with `--json`.

<p align="center"><img alt="Editing a server entry as JSON, with a connection test beside it" src="https://raw.githubusercontent.com/Mrunal-Shah7/mcpier/main/assets/screenshots/server-edit.png" width="85%"></p>

### Update from the dashboard

When a newer version is out, a notice shows it. **Update now** (or `mcpier update`) installs it with npm while MCPier keeps working, then restarts MCPier and its servers. If the new version does not start, the old one comes back. MCPier never updates itself without your click.

### Works with all the clients

Claude Code, Claude Desktop, Codex, Grok Build (formerly Cursor), VS Code, GitHub Copilot, Devin (formerly Windsurf), Cline and OpenCode can be set up with one command, and any other MCP client works through the HTTP URL or the stdio command. See [Connect your clients](#connect-your-clients).

### Usage tracking and tool-call logging

- **Call log:** every tool call and search, with arguments, result, duration, outcome and the client that made it. Errors are shown as a clean message, with the raw response one click away. Images a tool returns are shown in the call's detail (up to 2 MB per call). Secrets are redacted before anything is stored; images are kept as they are.
- **Export:** **Export…** on the Calls page (or `mcpier calls export`) saves the calls or searches that the filters show, as JSON or CSV. Arguments and results go along only when you ask for them.
- **Usage:** calls over time, estimated tokens returned, the heaviest tools, and usage by server and by client, over 24 hours, 7 days or 30 days.
- **Activity per server:** that server's calls and its own output, live.

<p align="center"><img alt="The Usage page: KPI cards, calls per day by server, tokens by server and the heaviest tools" src="https://raw.githubusercontent.com/Mrunal-Shah7/mcpier/main/assets/screenshots/usage.png" width="85%"></p>
<p align="center"><img alt="The Call log with a call's detail panel open: tool, client, duration, arguments, result and estimated tokens" src="https://raw.githubusercontent.com/Mrunal-Shah7/mcpier/main/assets/screenshots/call-log.png" width="85%"></p>

### 📥 Import your existing config

Already have servers in a client? `mcpier import-client <client>` reads them from the client's own config, and `mcpier server import` reads any `mcpServers` (or VS Code `servers`) block. Credential-looking values and OAuth client secrets move into the secret store on the way in. A server whose env variable, header, URL or OAuth client still holds a placeholder such as `${input:token}` is left out, and the message names the value to replace.

## Requirements

- Windows 10 or 11, or Linux with glibc and systemd. It is checked on Ubuntu 24.04 (x64); other versions of Ubuntu and Debian should work but are not checked. Alpine is not supported
- [Node.js 24](https://nodejs.org/)

## Install

```bash
npm install -g mcpier-gateway
mcpier --version
```

The package is `mcpier-gateway`; the command it installs is `mcpier`. The last command prints `2.7.0`. No build tools are needed: the native parts install from prebuilt binaries.

To try it without installing:

```bash
npx mcpier-gateway start
```

MCPier keeps its data in `%LOCALAPPDATA%\MCPier\` (on Linux `~/.local/share/mcpier`) whichever way it runs, so moving from `npx` to a global install keeps every server, secret, sign-in and profile. Commands work in Git Bash, PowerShell and Command Prompt.

**To update:** press **Update now** when the dashboard shows a new version, or run `mcpier update`. The new version is installed while MCPier keeps working; then MCPier and its servers restart, and the old version comes back if the new one does not start. Before version 2.7.0, or when MCPier says that it cannot do it itself, run `mcpier stop`, `npm install -g mcpier-gateway@latest` and `mcpier start`.

**From source** (for development): clone the repository, then run `pnpm install` and `pnpm build`. The CLI is `apps/cli/dist/mcpier.js` (run it with `node`), and `pnpm package:pack` builds the npm package into `dist/`.

### On Linux, or on a server you reach over SSH

```bash
npm install -g mcpier-gateway
mcpier autostart enable
```

`autostart enable` runs MCPier as a systemd service of your own user: it starts with the machine, before anybody signs in, and again after a crash. If Ubuntu or Debian asks for it, it prints one `sudo loginctl enable-linger` command to run once. Without systemd, keep `mcpier start --foreground` running instead.

- **No browser on the server:** `mcpier open` prints an `ssh -L` command for your own computer and a link to open there. The dashboard and OAuth sign-ins then work through that tunnel; MCPier itself listens on `127.0.0.1` only.
- **Use an ordinary user, not root.** Every MCP server runs with the rights of the user MCPier runs as.
- **Other users of the same machine** can call `/mcp`, because it needs no key.
- **Secrets** are in `~/.local/share/mcpier/secrets.json`, encrypted; their key is in `~/.config/mcpier/secret-key`. Back up both: one alone opens nothing. A program that runs as your user can read both.
- **Moving from Windows:** `mcpier backup` there, `mcpier restore` here. The preview names every command that is missing and every path that is still a Windows path.
- **Clients:** Apply and Import know the same clients as on Windows, but Claude Desktop: it is not available on Linux.

## Quick start

```bash
# 1. Start the gateway (it opens the dashboard, signed in)
mcpier start

# 2. Add a local stdio server
mcpier server add files -- npx -y @modelcontextprotocol/server-filesystem "C:\Users\me\Documents"

# 3. Add a remote server with a header token
mcpier secret set github-token
mcpier server add github --url https://api.githubcopilot.com/mcp/ --header "Authorization: Bearer secret:github-token"

# 4. Add a remote server with OAuth, then sign in
mcpier server add notion --url https://mcp.notion.com/mcp --oauth
mcpier auth login notion

# 5. Open the dashboard again any time
mcpier open
```

Then connect a client, for example `mcpier apply claude-code`.

Bookmark **`http://127.0.0.1:47800/`**. A browser signed in once stays signed in for 30 days after its last visit; sign browsers out under Settings → Signed-in browsers or with `mcpier sessions`. To sign in another browser or a private window, use Settings → Security → **Sign in another browser** and paste the link there.

To bring servers over from an existing client:

```bash
mcpier import-client claude-desktop --dry-run
mcpier import-client claude-desktop
```

## Connect your clients

`mcpier apply <client>` adds MCPier to a client's user-level config. It shows what will change, backs the file up, writes only MCPier's entry and says how the client picks it up; `mcpier clients undo <id>` reverses it. The dashboard's **Clients** page does the same, with the history and backups.

| Client                           | Command                       | Connects through |
| -------------------------------- | ----------------------------- | ---------------- |
| Claude Code                      | `mcpier apply claude-code`    | HTTP             |
| Claude Desktop                   | `mcpier apply claude-desktop` | stdio bridge     |
| Codex                            | `mcpier apply codex`          | stdio bridge     |
| Grok Build (formerly Cursor)     | `mcpier apply cursor`         | HTTP             |
| VS Code                          | `mcpier apply vscode`         | HTTP             |
| GitHub Copilot (VS Code and CLI) | `mcpier apply copilot`        | HTTP             |
| Devin (formerly Windsurf)        | `mcpier apply devin`          | HTTP             |
| Cline                            | `mcpier apply cline`          | HTTP             |
| OpenCode 1                       | `mcpier apply opencode`       | HTTP             |

VS Code retires its own agent in February 2027, and with it the file that `mcpier apply vscode` writes. Copilot, which replaces it, reads a file of its own: set up `copilot` too.

`mcpier import-client <client>` brings the servers a client already has into MCPier; each stays in the client unless you `--remove` it. To paste a snippet yourself (another client, or a project-level config), `mcpier connect <client>` prints it. Add `--profile <name>` to any of them for one profile.

<p align="center"><img alt="The Clients page: tabs for Applications, Manual setup and History, with a card per client showing MCPier's entry, Apply and Import" src="https://raw.githubusercontent.com/Mrunal-Shah7/mcpier/main/assets/screenshots/clients.png" width="85%"></p>

## Commands

Every command has `--help`, and most accept `--json`.

**Gateway**

| Command                   | What it does                                                                      |
| ------------------------- | --------------------------------------------------------------------------------- |
| `mcpier start`            | Start the gateway and open the dashboard, signed in (`--no-open`, `--foreground`) |
| `mcpier stop`             | Stop the gateway                                                                  |
| `mcpier status`           | Whether it runs, with version, port and server counts                             |
| `mcpier open`             | Open the dashboard, signed in                                                     |
| `mcpier autostart enable` | Start MCPier with your computer: hidden at sign-in on Windows, a service on Linux |
| `mcpier doctor`           | Check the whole setup and say how to fix what's wrong                             |
| `mcpier update`           | Install the newest version and restart (`--check` only looks, `--yes`)            |
| `mcpier sessions list`    | Browsers signed in to the dashboard (`sessions revoke <id>`, `--all`)             |

**Servers**

| Command                                    | What it does                                                                                           |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `mcpier server add <name> -- <command...>` | Add a stdio server (`--env KEY=secret:<name>` for credentials)                                         |
| `mcpier server add <name> --url <url>`     | Add a remote server (`--header`, `--oauth`, `--scope`, `--client-id`, `--client-secret secret:<name>`) |
| `mcpier server import <file> --dry-run`    | Preview servers from an `mcpServers` block                                                             |
| `mcpier server list`                       | Servers with status, protocol, tool counts and last error                                              |
| `mcpier server show <name>`                | One server's config, status and tools                                                                  |
| `mcpier server restart <name>`             | Also `start`, `stop`, `enable`, `disable`, `refresh`, `remove`                                         |
| `mcpier server logs <name> --follow`       | A server's output, live                                                                                |

**Profiles**

| Command                                        | What it does                                                      |
| ---------------------------------------------- | ----------------------------------------------------------------- |
| `mcpier profile list`                          | Profiles with their servers, tools and endpoint (`default` first) |
| `mcpier profile add <name> --server <server>`  | Create a profile (`--server` repeats; `--description <text>`)     |
| `mcpier profile add-server <profile> <server>` | Also `remove-server`; `show <name>` and `remove <name>`           |
| `mcpier server add <name> --profile <profile>` | Add a server straight into a profile (`--profile` repeats)        |
| `mcpier connect <client> --profile <profile>`  | The client snippet for one profile                                |

**Clients and the registry**

| Command                           | What it does                                                                                 |
| --------------------------------- | -------------------------------------------------------------------------------------------- |
| `mcpier clients`                  | Each client: found or not, its config file, and MCPier's entries in it                       |
| `mcpier apply <client>`           | Add or update MCPier's entry (`--profile`, `--dry-run`, `--yes`)                             |
| `mcpier import-client <client>`   | Import a client's servers (`--server`, `--remove`, `--remove-all`, `--profile`, `--dry-run`) |
| `mcpier clients history [client]` | Changes MCPier made, and a client's backups                                                  |
| `mcpier clients undo <change-id>` | Reverse one change (`clients restore <client> <backup>` puts a whole backup back)            |
| `mcpier registry search <query>`  | Search the official MCP registry (`registry show <name>` for the details)                    |
| `mcpier registry add <name>`      | Add a registry server, pinned (`--var KEY=value`, a secret as `KEY=secret:<name>`)           |
| `mcpier server update <name>`     | Move a registry server to a newer version (`--to <version>`)                                 |

**Accounts**

| Command                                            | What it does                                                                                                                                  |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `mcpier server account list <server>`              | A server's accounts, which is the default, and whether each is connected                                                                      |
| `mcpier server account add <server> <account>`     | Add an account (`--label`, `--env KEY=value`, `--header KEY=value`, `--oauth` with `--client-id`, `--client-secret secret:<name>`, `--scope`) |
| `mcpier server account auth <server> <account>`    | How an account signs in: `--oauth` or `--headers` (`default` changes the server's own)                                                        |
| `mcpier server account default <server> <account>` | The account calls use when they name none (`remove` takes one away)                                                                           |
| `mcpier profile accounts <profile> <server>`       | A profile's default account for a server, and the only ones allowed (`--default`, `--only`, `--clear`)                                        |
| `mcpier auth login <server> --account <name>`      | Sign in one account of an OAuth server (also `status`, `refresh`, `logout`)                                                                   |
| `mcpier tools call <full-name> --account <name>`   | Call a tool with one of its server's accounts                                                                                                 |

**Backup and restore**

| Command                 | What it does                                                                                                                                              |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mcpier backup [file]`  | Save servers, their profiles and their secrets (encrypted) to a file (`--server`, `--settings`, `--no-secrets`)                                           |
| `mcpier restore <file>` | Restore after a preview (`--dry-run`, `--on-conflict skip\|replace\|keep-both`, `--keep-both <name>`, `--overwrite-secret <name>`, `--settings`, `--yes`) |

**Tools, secrets and sign-ins**

| Command                                         | What it does                                                                                       |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `mcpier tools list --server <name>`             | Tools by full name (`server__tool`)                                                                |
| `mcpier tools search "<what you want to do>"`   | Search tools the way clients do                                                                    |
| `mcpier tools call <full-name> --args '<json>'` | Call a tool and print the result                                                                   |
| `mcpier exec <file>`                            | Run a script as `execute` does (`--profile`, `--json`; `-` reads stdin)                            |
| `mcpier tools disable <full-name>`              | Hide one tool from every client                                                                    |
| `mcpier calls export [file]`                    | Save the call log as JSON or CSV (`--since 7d`, `--server`, `--outcome`, `--bodies`, `--searches`) |
| `mcpier skills list`                            | The skills your servers publish, and which are on                                                  |
| `mcpier skills show <server>:<skill>`           | A skill's text, or one of its files (`--file <path>`)                                              |
| `mcpier skills disable <server>[:<skill>]`      | Switch one skill, or everything of a server, off (`enable`: on)                                    |
| `mcpier skills add <file, folder or address>`   | Add a skill of your own (`--server`, `--profile`)                                                  |
| `mcpier skills set @own:<skill>`                | Change which server or profiles have it                                                            |
| `mcpier skills check`                           | Look on GitHub for newer versions (`skills update @own:<skill>`: take)                             |
| `mcpier skills remove @own:<skill>`             | Remove a skill of yours                                                                            |
| `mcpier changes list`                           | Servers whose tools or skills changed since you last looked                                        |
| `mcpier changes show <server>`                  | Each change, old and new                                                                           |
| `mcpier changes seen <server>`                  | Mark a server's changes as seen                                                                    |
| `mcpier secret set <name>`                      | Store a secret from a hidden prompt                                                                |
| `mcpier secret list`                            | Secret names (values are never shown)                                                              |
| `mcpier auth login <server>`                    | Sign in to an OAuth server                                                                         |
| `mcpier auth status`                            | Sign-in state of every OAuth server                                                                |

## Configuration

- **Data directory:** `%LOCALAPPDATA%\MCPier\`, holding `config.json`, the call log database, logs and cached server icons. Override with `MCPIER_HOME`.
- **Port:** `47800` on `127.0.0.1`. Override with `MCPIER_PORT`.
- **`config.json`** can be edited by hand; MCPier reloads it live, and an invalid edit is reported while every server keeps running. The dashboard can also edit each server as JSON.
- **Call log** keeps 30 days by default (`logRetentionDays`). Set `storeCallBodies` to `false` to keep metadata only (no arguments, results or images).
- **Settings from the terminal:** `mcpier settings` shows them; `mcpier settings set codeMode.exposure classic` changes one.

## Security

- **Local only.** The gateway listens on `127.0.0.1` and checks the Host and Origin of every request. The CLI uses a token that never leaves your machine; each browser gets its own sign-in, stored only as a hash.
- **Secrets out of the config.** They are in Windows Credential Manager, or in an encrypted file on Linux. Config holds `secret:<name>` references only. Secret values are never written to config, logs or the call log.
- **Encrypted OAuth tokens.** Sign-ins are stored encrypted (AES-256-GCM) with a key kept in the secret store.
- **Strict dashboard.** A strict Content Security Policy with no inline scripts or styles.
- **Sandboxed scripts.** Code mode scripts run in QuickJS with no network, file or environment access, and reach only their profile's tools.
- **Approvals.** Risky tools can wait for your OK, in the chat or in the dashboard (Settings → Approvals).
- **Firewall on tool results.** Results are scanned for prompt injection before the model sees them (Settings → Firewall).
- **Skills are a server's words.** They are checked against the size and digest the server lists, scanned by the firewall, and never passed on when they hold one of its secrets. You can switch each one off.
- **Notices of changed tools and skills.** You are told when a server changes, adds or removes one. This is a record, not a block: the model gets the new text at once.
- Scripts can call any tool their profile can see; use a profile to limit what a client can reach.
- MCPier changes a client's config only when you confirm it, after a backup.
- Registry servers are published by their authors and not reviewed by MCPier.

## Troubleshooting

Run `mcpier doctor`. It checks everything that commonly goes wrong and says how to fix it.

## Contributing

Issues and pull requests are welcome. To work on MCPier:

```bash
pnpm install
pnpm build
pnpm test
pnpm lint
pnpm typecheck
```

## License

[MIT](LICENSE)

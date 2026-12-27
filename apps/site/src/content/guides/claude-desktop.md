---
name: Claude Desktop
title: 'Connect Claude Desktop to all your MCP servers with MCPier'
order: 3
description: 'Point Claude Desktop on Windows at MCPier instead of editing claude_desktop_config.json for each MCP server, then check and fix it.'
updated: 2026-12-28
---

# Connect Claude Desktop to MCPier

Run `mcpier apply claude-desktop`, quit Claude Desktop fully, and open it again. It then starts one small bridge program, which connects it to every server in MCPier.

## Before you start

[Install MCPier](/docs/installation/) and add at least one server. Install it with `npm install -g`, not only with `npx`, because Claude Desktop keeps the path of the installed program.

## Add MCPier

```
mcpier apply claude-desktop --dry-run
mcpier apply claude-desktop
```

MCPier finds the settings file by itself. There are two places, depending on how you installed the app:

| Installed from             | File                                                                                                |
| -------------------------- | --------------------------------------------------------------------------------------------------- |
| The website’s installer    | `%APPDATA%\Claude\claude_desktop_config.json`                                                       |
| The Microsoft Store (MSIX) | `%LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Roaming\Claude\claude_desktop_config.json` |

To write it by hand, run `mcpier connect claude-desktop` and paste what it prints. In the app, the file opens with **Settings → Developer → Edit Config**.

The entry starts a command and holds no address, because this file is for servers that run on your computer. The bridge starts MCPier when it is not running.

## Restart it properly

Closing the window is not enough: Claude Desktop stays in the system tray. Right-click its icon there, choose **Quit**, and start it again.

## See that it works

Click the **+** at the lower left of the message box, then **Connectors**. `mcpier` should be there. Then ask: “Which servers are connected through MCPier?”

## Move the servers you already have

```
mcpier import-client claude-desktop --dry-run
mcpier import-client claude-desktop
```

The old entries stay until you remove them. Do that when the imported servers work, or Claude has each tool twice.

## When it does not work

- **`mcpier` is not there:** the app was not quit from the tray, or the file is the other one of the two above. `mcpier clients` shows which file MCPier uses.
- **It is there with an error:** open the folder `%APPDATA%\Claude\logs` and read `mcp-server-mcpier.log`.
- **It stopped after an update of Node.js or MCPier:** the path in the entry is an old one. Run `mcpier apply claude-desktop` again.
- **Something else:** `mcpier doctor` checks the gateway, the servers and the clients’ files.

The [MCP documentation](https://modelcontextprotocol.io/docs/develop/connect-local-servers) describes the file and the logs of the version from the website.

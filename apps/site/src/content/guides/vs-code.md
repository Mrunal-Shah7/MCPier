---
name: VS Code
title: 'Connect VS Code and Copilot to all your MCP servers with MCPier'
order: 6
description: 'Add MCPier to the user mcp.json of VS Code, see it with MCP List Servers, limit a workspace to a profile and fix common failures.'
updated: 2026-12-29
---

# Connect VS Code to MCPier

Run `mcpier apply vscode`. VS Code picks the change up by itself, and Copilot’s agents reach every server in MCPier through one entry.

## Before you start

[Install MCPier](/docs/installation/), start it, and add at least one server. VS Code connects to an address, so the gateway has to run. `mcpier autostart enable` starts it with your computer.

## Add MCPier

```
mcpier apply vscode --dry-run
mcpier apply vscode
```

This writes the entry into your user `mcp.json`. To see the file, open the Command Palette and run **MCP: Open User Configuration**:

```
{
  "servers": {
    "mcpier": { "type": "http", "url": "http://127.0.0.1:47800/mcp" }
  }
}
```

The list is called `servers` here, not `mcpServers` as in most other clients.

## Set up Copilot too

VS Code retires its own agent in February 2027. Copilot, which replaces it, reads [a file of its own](https://code.visualstudio.com/docs/agents/reference/mcp-configuration): `.copilot\mcp-config.json` in your user folder, where the list is called `mcpServers`. Copilot in the terminal reads the same one.

```
mcpier apply copilot --dry-run
mcpier apply copilot
```

## See that it works

Run **MCP: List Servers** in the Command Palette. `mcpier` should be there and running. VS Code may ask once whether you trust it. Then ask in the chat: “Which servers are connected through MCPier?”

## Limit one workspace

A workspace can have its own `.vscode\mcp.json`. With the address of a [profile](/docs/profiles/), the agent sees only that profile’s servers:

```
{
  "servers": {
    "mcpier-work": { "type": "http", "url": "http://127.0.0.1:47800/mcp/p/work" }
  }
}
```

The entry in your user file still counts in that workspace. Disable it for that workspace, or the agent has both.

## Move the servers you already have

```
mcpier import-client vscode --dry-run
mcpier import-client vscode
```

## When it does not work

- **It does not start:** run **MCP: List Servers**, choose `mcpier`, then **Show Output**. When the connection is refused, the gateway is not running: `mcpier start`.
- **A workspace’s entry is ignored:** in [restricted mode](https://code.visualstudio.com/docs/agents/run/manage-mcp-servers) VS Code starts no servers of a workspace.
- **You said no when it asked for trust:** run **MCP: Reset Trust** and start the server again.
- **Tools of a new server do not turn up:** choose `mcpier` in the list and restart it.

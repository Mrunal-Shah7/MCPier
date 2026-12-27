---
name: Claude Code
title: 'Connect Claude Code to all your MCP servers with MCPier'
order: 2
description: 'Give Claude Code every MCP server through one entry in .claude.json, check it with claude mcp list, and fix the usual failures.'
updated: 2026-12-28
---

# Connect Claude Code to MCPier

Close Claude Code, run `mcpier apply claude-code`, and start it again. Claude Code then has one server, `mcpier`, in every project, and reaches all your MCP servers through it.

## Before you start

[Install MCPier](/docs/installation/), start it, and add at least one server. `mcpier server list` should show it as ready.

## Add MCPier

Close every Claude Code session first: it rewrites its settings file while it runs, and your change could be lost.

```
mcpier apply claude-code --dry-run
mcpier apply claude-code
```

The first command only shows the change. The second makes a backup, asks you, and writes this entry into `.claude.json` in your user folder:

```
"mcpier": { "type": "http", "url": "http://127.0.0.1:47800/mcp" }
```

You can also let Claude Code write it. The result is the same:

```
claude mcp add --transport http --scope user mcpier http://127.0.0.1:47800/mcp
```

`--scope user` matters: without it, the server is there only in the project folder you are in.

## See that it works

```
claude mcp list
```

`mcpier` should say `Connected`. Inside a session, type `/mcp` to see it with its tools. Then ask: “Which servers are connected through MCPier?”

Claude Code sees a few MCPier tools, not those of each server. It searches when it needs one. That is intended.

## Move the servers you already have

Servers that Claude Code starts by itself stay beside MCPier. To bring them over:

```
mcpier import-client claude-code --dry-run
mcpier import-client claude-code
```

Check that the imported ones work, then remove the direct entries, or each tool is there twice.

## When it does not work

- **`Failed to connect`:** the gateway is not running. Run `mcpier start`. To start it whenever you sign in to Windows, run `mcpier autostart enable`.
- **`mcpier` is missing in the list:** a session was open while you applied. Close all of them and apply again.
- **It works in one project only:** the entry has the local scope. Add it again with `--scope user`.
- **A new server does not show up:** ask Claude to search for a task that needs it. If that finds nothing, open `/mcp`, choose `mcpier` and reconnect.

To take the entry out again, use [Undo an edit](/docs/clients/#undo-an-edit). Claude Code’s own rules for servers are in [its documentation](https://code.claude.com/docs/en/mcp).

---
name: Codex
title: 'Connect Codex to all your MCP servers with MCPier'
order: 4
description: 'Add MCPier to config.toml once, and Codex CLI and its IDE extension reach every MCP server you have, with checks and time limits.'
updated: 2026-12-28
---

# Connect Codex to MCPier

Run `mcpier apply codex` and start a new Codex session. The Codex CLI, its IDE extension and the ChatGPT desktop app [share one file](https://learn.chatgpt.com/docs/extend/mcp?surface=cli), so one entry serves all three.

## Before you start

[Install MCPier](/docs/installation/) and add at least one server. Codex keeps the path of the installed program, so install MCPier with `npm install -g`.

## Add MCPier

```
mcpier apply codex --dry-run
mcpier apply codex
```

This adds a table named `mcp_servers.mcpier` to `.codex\config.toml` in your user folder, and leaves the rest of the file as it is. Codex then starts MCPier’s bridge, which also starts the gateway when it is not running.

If you would rather use the address, write this instead. Then the gateway has to be running already:

```
[mcp_servers.mcpier]
url = "http://127.0.0.1:47800/mcp"
```

## See that it works

```
codex mcp list
```

`mcpier` should be in the list. In a session, `/mcp` shows the active servers. Then ask: “Which servers are connected through MCPier?”

## Time limits

Codex waits [10 seconds for a server to start and 60 seconds for a tool](https://learn.chatgpt.com/docs/extend/mcp?surface=cli). A call that waits for your approval in MCPier counts too. When your calls take longer, add this line to the table:

```
tool_timeout_sec = 300
```

## Move the servers you already have

```
mcpier import-client codex --dry-run
mcpier import-client codex
```

## When it does not work

- **`mcpier` is not in the list:** Codex reads the file when it starts. Begin a new session.
- **It is in the list and fails to start:** run `mcpier start` first, so that the bridge has nothing to wait for. If it works then, add `startup_timeout_sec = 30` to the table.
- **It works in the terminal and not in the editor:** a project can have a `.codex\config.toml` of its own. Look there for another entry of the same name.
- **It stopped after an update of Node.js or MCPier:** run `mcpier apply codex` again to renew the path.

To take the entry out again, use [Undo an edit](/docs/clients/#undo-an-edit).

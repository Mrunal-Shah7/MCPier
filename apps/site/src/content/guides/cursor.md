---
name: Cursor
title: 'Connect Cursor (now Grok Build) to all your MCP servers with MCPier'
order: 5
description: 'One entry in .cursor/mcp.json gives Cursor, now named Grok Build, every MCP server you have. How to add, check and fix it.'
updated: 2026-12-28
---

# Connect Cursor to MCPier

Run `mcpier apply cursor`. Cursor usually notices the change by itself and then has one server, `mcpier`, that leads to all the others. The editor is [now called Grok Build](https://cursor.com/changelog); its file is still the one in the folder `.cursor`, so everything here applies to both names.

## Before you start

[Install MCPier](/docs/installation/), start it, and add at least one server. Cursor connects to an address, so the gateway has to run. `mcpier autostart enable` starts it whenever you sign in to Windows.

## Add MCPier

```
mcpier apply cursor --dry-run
mcpier apply cursor
```

This writes the entry into `.cursor\mcp.json` in your user folder, for every project:

```
{
  "mcpServers": {
    "mcpier": { "url": "http://127.0.0.1:47800/mcp" }
  }
}
```

A project can have its own `.cursor\mcp.json`. Use that one when a single project should see only some of your servers, with the address of a [profile](/docs/profiles/).

## See that it works

Open **Customize** in the sidebar, find `mcpier` among the MCP servers, and check that its switch is on. Then ask the agent: “Which servers are connected through MCPier?”

By default the editor [asks before it uses an MCP tool](https://docs.grok.com/build/agents-window/mcp). It sees every call to a server as the same tool, `call_tool`, so it cannot tell a harmless call from a risky one. Let MCPier do that with its [approvals](/docs/approvals/) before you allow that tool for good.

## Move the servers you already have

```
mcpier import-client cursor --dry-run
mcpier import-client cursor
```

Then remove the old entries from `mcp.json`, or each tool is there twice.

## When it does not work

- **`mcpier` does not appear:** restart the editor.
- **It shows an error:** run `mcpier status`, and `mcpier start` when the gateway has stopped. Then switch the server off and on again.
- **You want to see what happened:** open the **Output** panel and choose **MCP Logs**.
- **An agent in the cloud cannot find it:** agents hosted in the cloud do not read this file. MCPier works for agents on your own computer.

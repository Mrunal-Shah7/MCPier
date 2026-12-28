---
name: What is an MCP gateway?
title: 'What is an MCP gateway, and when do you need one?'
order: 1
description: 'An MCP gateway stands between AI clients and MCP servers. What it does, what it costs, when you need one and when you do not.'
updated: 2026-12-28
---

# What is an MCP gateway?

An MCP gateway is one program that stands between your AI clients and your MCP servers. Each client connects to the gateway only; the gateway runs or reaches the servers and passes every call on. You set a server up once, and every client has it.

## Without a gateway

The Model Context Protocol (MCP) lets a client such as Claude Code or VS Code use tools that other programs offer. Each client keeps a list of servers of its own. With four clients and six servers, that is 24 entries to write, keys copied into several files, and one process for each server that each client starts.

Clients also hand the tools’ descriptions to the model. Many tools mean a lot of text before you have asked anything, unless the client can search for tools itself. Claude Code, for example, [does that by default](https://code.claude.com/docs/en/mcp).

## What a gateway does

- **One place for servers:** add, change or switch off a server once.
- **One place for keys and sign-ins:** clients no longer hold them.
- **Fewer tools in the model’s context:** many gateways offer a few tools for searching and calling, instead of every tool of every server.
- **Rules in one place:** which client may use which server, which calls need your OK, and a log of what was called.

## What it costs

- **One more program** that has to run. When it stops, no client reaches its servers.
- **One more step** in each call, and one more place to look when something fails.
- **Trust:** the gateway sees every call and holds your keys. Look at where it runs, what it stores and who can reach it.

## When you need one

A gateway is worth it with two or more clients, with several servers, or when you want approvals and a log. With one client and one or two servers, connect them directly: it is simpler.

## Local or hosted

A **local** gateway runs on your computer, for you alone. It can start servers that need your files. A **hosted** gateway runs on a server for a team, with user accounts and access rules. Some products do both.

[MCPier](/) is a local one for Windows and Linux: it listens on your own computer only, and is free under the MIT licence. [Install it](/docs/installation/), or look at the [comparisons](/compare/) first.

## A note on the name

MCPier on this site is the npm package [mcpier-gateway](https://www.npmjs.com/package/mcpier-gateway), from [Mrunal-Shah7/MCPier](https://github.com/Mrunal-Shah7/MCPier). The project [spranab/mcpier](https://github.com/spranab/mcpier), with the npm package `mcpier`, is another program by someone else.

---
name: mcpproxy-go
title: 'MCPier vs mcpproxy-go: two local MCP gateways compared'
order: 1
description: 'MCPier and mcpproxy-go are both local MCP gateways that search for tools on demand. Systems, approvals, isolation and secrets side by side.'
checked: 2026-12-28
---

# MCPier and mcpproxy-go

Both are free gateways for your own computer, and both give the model a few search tools instead of every tool. mcpproxy-go runs on more systems, holds new servers back until you have reviewed them, and can put servers into containers. MCPier is for Windows and Linux, and can ask you about single calls from any client, in the chat or the dashboard.

## Side by side

MCPier 2.6.0 and mcpproxy-go 0.79.1. Each link leads to where the fact was read.

|                            | MCPier                                                                                                                                                  | mcpproxy-go                                                                                                                                                                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runs on                    | Windows 10 and 11, and [Linux](/docs/installation/#on-linux), with [Node.js 24](/docs/installation/)                                                    | [macOS, Windows and Linux](https://github.com/smart-mcp-proxy/mcpproxy-go#readme), as one program                                                                                                                                                                    |
| Installing                 | [npm](/docs/installation/)                                                                                                                              | [Installers, Homebrew, apt, dnf](https://github.com/smart-mcp-proxy/mcpproxy-go#readme)                                                                                                                                                                              |
| Licence                    | [MIT](https://github.com/Mrunal-Shah7/MCPier/blob/main/LICENSE)                                                                                         | [MIT](https://github.com/smart-mcp-proxy/mcpproxy-go/blob/main/LICENSE)                                                                                                                                                                                              |
| What the model sees        | [Tools to list servers, search and call](/docs/tools/)                                                                                                  | [Search, and three tools for calling](https://docs.mcpproxy.app/features/routing-modes/) by default; every tool directly if you choose so                                                                                                                            |
| Scripts that combine calls | [Yes, in a sandbox](/docs/tools/#run-a-script)                                                                                                          | [Yes, in a sandbox](https://docs.mcpproxy.app/code_execution/overview/)                                                                                                                                                                                              |
| A new server               | Works as soon as you have added it                                                                                                                      | [Held in quarantine](https://docs.mcpproxy.app/features/security-quarantine/) until it is approved                                                                                                                                                                   |
| Before a call              | [MCPier can ask you](/docs/approvals/): for all calls, for those that write, or for destructive ones. Off by default                                    | [Separate tools for reading, writing and destroying](https://docs.mcpproxy.app/features/intent-declaration/), so that the client can ask for each kind; [rules that ask you](https://docs.mcpproxy.app/features/policy/) in Claude Code and Codex, if you write them |
| Text in results            | [A firewall](/docs/approvals/#check-tool-results) removes hidden characters and warns, by default                                                       | [Marking, redacting, blocking and removing hidden characters](https://docs.mcpproxy.app/features/output-sanitisation/), all off by default                                                                                                                           |
| Isolation of local servers | They run as your user                                                                                                                                   | [Docker containers, or a sandbox on Linux](https://docs.mcpproxy.app/features/docker-isolation/), if you turn it on                                                                                                                                                  |
| Secrets                    | [Windows Credential Manager, or an encrypted file on Linux](/docs/accounts/)                                                                            | [The system’s own store](https://docs.mcpproxy.app/features/keyring-integration/) on Windows, macOS and Linux                                                                                                                                                        |
| Limits for a client        | [Profiles](/docs/profiles/) of servers                                                                                                                  | [Profiles](https://docs.mcpproxy.app/features/profiles/) of servers and kinds of tools                                                                                                                                                                               |
| For a team                 | No: one user, one computer                                                                                                                              | [A server edition](https://docs.mcpproxy.app/operations/deploying-for-a-team/) with sign-in                                                                                                                                                                          |
| Data sent to the makers    | None. Once a day MCPier asks npm for its newest version, the MCP registry about servers you added from it, and GitHub about skills you added from there | [Anonymous statistics once a day](https://docs.mcpproxy.app/features/telemetry/), which you can turn off                                                                                                                                                             |

## When mcpproxy-go is the better choice

- You use macOS.
- You want to look at every new server before an agent can use it.
- Your servers should run in containers.
- A team shares the gateway.

## When MCPier is the better choice

- You want results checked and hidden characters removed without setting it up.
- You want to approve calls from any client, also in a dashboard, without writing rules.
- You use [several accounts](/docs/accounts/) of one service, such as a private and a work account.

We make MCPier. If something here is wrong or out of date, [tell us](https://github.com/Mrunal-Shah7/MCPier/issues) and we will correct it.

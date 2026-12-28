---
name: 1MCP
title: 'MCPier vs 1MCP: which MCP gateway fits your agents?'
order: 3
description: '1MCP leads agents through a command line; MCPier gives them MCP tools, approvals and a log of calls. Both compared, with sources.'
checked: 2026-12-28
---

# MCPier and 1MCP

Both put one local program in front of many servers. 1MCP recommends that coding agents use its command line instead of MCP tools, and it can start servers for each project. MCPier stays with MCP in every client, can ask you before a call, and keeps a log of calls.

## Side by side

MCPier 2.6.0 and 1MCP 0.42.0. Each link leads to where the fact was read.

|                               | MCPier                                                                                                                                                  | 1MCP                                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Runs on                       | Windows 10 and 11, and [Linux](/docs/installation/#on-linux), with [Node.js 24](/docs/installation/)                                                    | [Linux, Windows and macOS](https://docs.1mcp.app/guide/installation), without Node.js if you like                            |
| Installing                    | [npm](/docs/installation/)                                                                                                                              | [One file, npm or Docker](https://docs.1mcp.app/guide/installation)                                                          |
| Licence                       | [MIT](https://github.com/Mrunal-Shah7/MCPier/blob/main/LICENSE)                                                                                         | [Apache 2.0](https://github.com/1mcp-app/agent/blob/main/LICENSE)                                                            |
| How agents find tools         | [MCP tools to search and call](/docs/tools/)                                                                                                            | [Commands in the terminal](https://docs.1mcp.app/guide/integrations/cli-mode): `instructions`, `inspect`, `run`              |
| Clients that use MCP directly | The same tools to search and call                                                                                                                       | [Every tool, or three tools for searching and calling](https://github.com/1mcp-app/agent#readme) if you turn that on         |
| Scripts that combine calls    | [Yes, in a sandbox](/docs/tools/#run-a-script)                                                                                                          | No sandbox of its own; [its commands can be piped and scripted](https://docs.1mcp.app/commands/run) in the shell             |
| Limits for a client           | [Profiles](/docs/profiles/)                                                                                                                             | [Presets and tags](https://docs.1mcp.app/commands/preset/)                                                                   |
| Servers for each project      | No: the same for all                                                                                                                                    | [Templates](https://docs.1mcp.app/guide/mcp-server-templates) filled in for each project or session                          |
| Before a call                 | [MCPier can ask you](/docs/approvals/)                                                                                                                  | [Access by tags](https://docs.1mcp.app/guide/advanced/authentication), when sign-in is turned on                             |
| Sign-ins to servers           | [Encrypted](https://github.com/Mrunal-Shah7/MCPier#security), the key in Windows Credential Manager, or an encrypted file on Linux                      | [Files only you can open, or the system’s store](https://docs.1mcp.app/guide/essentials/configuration) with a helper program |
| Taking over clients’ servers  | [From eight clients](/docs/clients/#import-existing-servers)                                                                                            | [From eight applications](https://docs.1mcp.app/guide/integrations/app-consolidation)                                        |
| Dashboard                     | Servers, calls, usage and approvals                                                                                                                     | [Admin Console](https://docs.1mcp.app/guide/essentials/server-management) for servers, sign-ins and server logs              |
| Data sent to the makers       | None. Once a day MCPier asks npm for its newest version, the MCP registry about servers you added from it, and GitHub about skills you added from there | [Usage statistics, on by default](https://docs.1mcp.app/guide/privacy), which you can turn off                               |

## When 1MCP is the better choice

- You use macOS.
- Your agents work in a terminal, and you prefer commands to MCP tools.
- A server needs other settings in each project or worktree.

## When MCPier is the better choice

- You want every client, coding agents included, to work the same way, through MCP tools.
- You want to approve calls, and to see each call with its arguments and result.
- You want to see calls and usage in a dashboard.

We make MCPier. If something here is wrong or out of date, [tell us](https://github.com/Mrunal-Shah7/MCPier/issues) and we will correct it.

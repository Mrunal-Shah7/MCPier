---
name: MCPHub
title: 'MCPier vs MCPHub: a local gateway or a hub for a team'
order: 2
description: 'MCPier is a local MCP gateway for one person on Windows or Linux; MCPHub is self-hosted, with users, groups and Docker. Both compared, with sources.'
checked: 2026-12-28
---

# MCPier and MCPHub

They answer different needs. MCPHub is a server that you host, usually with Docker, for several people with accounts and access rules. MCPier is a program on your own computer, for you alone, that nobody else can reach.

## Side by side

MCPier 2.7.0 and MCPHub 1.4.2. Each link leads to where the fact was read.

|                            | MCPier                                                                                                                                       | MCPHub                                                                                                                                                                                           |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Made for                   | One person, on their computer                                                                                                                | [Self-hosting, with user accounts](https://github.com/samanhappy/mcphub#readme)                                                                                                                  |
| Installing                 | [npm](/docs/installation/), on Windows 10 and 11 and on Linux                                                                                | [Docker is recommended; npm works too](https://docs.mcphub.app/installation)                                                                                                                     |
| Licence                    | [MIT](https://github.com/Mrunal-Shah7/MCPier/blob/main/LICENSE)                                                                              | [Apache 2.0; a paid Enterprise edition](https://github.com/samanhappy/mcphub#readme)                                                                                                             |
| Reached from               | This computer only                                                                                                                           | Wherever you host it; [MCP addresses need a key](https://github.com/samanhappy/mcphub#readme) by default                                                                                         |
| What the model sees        | [Tools to list servers, search and call](/docs/tools/)                                                                                       | [Every tool at one address, or a search at another](https://github.com/samanhappy/mcphub#readme)                                                                                                 |
| What the search needs      | Nothing more                                                                                                                                 | [PostgreSQL with pgvector, and an embedding service](https://docs.mcphub.app/features/smart-routing)                                                                                             |
| Scripts that combine calls | [Yes, in a sandbox](/docs/tools/#run-a-script)                                                                                               | [Yes, in a sandbox; off by default](https://docs.mcphub.app/features/code-mode)                                                                                                                  |
| Limits for a client        | [Profiles](/docs/profiles/)                                                                                                                  | [Groups](https://docs.mcphub.app/features/group-management), and rights for each user                                                                                                            |
| Log of calls               | [Built in](https://github.com/Mrunal-Shah7/MCPier#usage-tracking-and-tool-call-logging), with arguments and results, kept 30 days by default | [With PostgreSQL](https://docs.mcphub.app/features/monitoring)                                                                                                                                   |
| Credentials                | [Windows Credential Manager, or an encrypted file on Linux; sign-ins encrypted](https://github.com/Mrunal-Shah7/MCPier#security)             | [Encrypted for each user](https://docs.mcphub.app/features/per-user-credentials), personal sign-ins included; shared sign-ins [in the server’s settings](https://docs.mcphub.app/features/oauth) |
| Other sources of tools     | MCP servers only                                                                                                                             | [OpenAPI and GraphQL](https://docs.mcphub.app/features/server-management) as well                                                                                                                |

## When MCPHub is the better choice

- Several people use the same servers, each with their own keys.
- The gateway should run on a server, not on each computer.
- You want to offer an existing OpenAPI or GraphQL service as tools.

## When MCPier is the better choice

- You work alone, and want search and a log of calls without a database or an embedding service.
- You want secrets in Windows Credential Manager or an encrypted file, and approvals for single calls.
- Nobody else should be able to reach the gateway.

We make MCPier. If something here is wrong or out of date, [tell us](https://github.com/Mrunal-Shah7/MCPier/issues) and we will correct it.

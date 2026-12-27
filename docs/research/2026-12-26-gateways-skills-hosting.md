# Other MCP gateways, skills over MCP, and stdio servers behind a hosted gateway

_2026-12-26, by Claude for the owner (TR-047, TR-071, TR-072). Sources: each project's own README or docs and the
GitHub API, read that day; nothing was installed or run. Star counts are rounded. MCPier's side was checked in the
code at 2.5.0. Recommendations are proposals: nothing here is decided._

## 1. The market

**Three of the closest projects have closed since September.** Their repositories are archived: MCP Router
(2.1k stars, the desktop app nearest to MCPier; support ended 2026-09-18), MetaMCP (2.8k) and Docker's
`mcp-gateway` repository (1.7k). Klavis (5.8k) is archived too. Only MCP Router and Klavis say why in their README: MCP Router
ended support, Klavis moved to another business.

### Closest to MCPier: one person or a small team, self-run

| Project                                                       | Stars | Runs on               | What it has that MCPier does not                                                                                                                                                                                 |
| ------------------------------------------------------------- | ----- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [MCPHub](https://github.com/samanhappy/mcphub)                | 2.9k  | Docker, Node          | Skills (own catalog and upstream), semantic tool search, users and per-user credentials, bearer keys, passkeys, file staging, result compression, a private Claude Code plugin marketplace                       |
| [mcpproxy-go](https://github.com/smart-mcp-proxy/mcpproxy-go) | 0.5k  | Windows, macOS, Linux | Quarantine for new servers and changed tools, scanners, skills with review, agent tokens, Docker isolation, tray app. The nearest match in design: also search and call meta-tools, code execution, local web UI |
| [1MCP](https://github.com/1mcp-app/agent)                     | 0.6k  | Node                  | A CLI mode for agents, servers started per project or worktree, passing on each server's own instructions                                                                                                        |
| [Toolport](https://github.com/btsouth/toolport)               | 0.3k  | Desktop, CLI          | 40+ agents, a scan for plaintext secrets and config drift, a project file (`toolport.toml`), skills and rules                                                                                                    |
| [MCPJungle](https://github.com/mcpjungle/MCPJungle)           | 1.7k  | Go, Docker            | Prompts and resources from every server, tool groups                                                                                                                                                             |
| [mcpm](https://github.com/pathintegral-institute/mcpm.sh)     | 1.0k  | Python                | More clients (Windsurf, Cline, Continue, Goose, Roo, OpenCode…), sharing a server through a tunnel                                                                                                               |
| [One MCP](https://github.com/burugo/one-mcp)                  | 0.4k  | Docker, brew          | Exports a group of servers as a skill; users with GitHub or Google login                                                                                                                                         |
| [Supergateway](https://github.com/supercorp-ai/supergateway)  | 3.1k  | Node                  | Only a bridge: a stdio server over HTTP and the reverse. No management                                                                                                                                           |

### Platforms for organizations

| Project                                                      | Stars | Known for                                                                                                 |
| ------------------------------------------------------------ | ----- | --------------------------------------------------------------------------------------------------------- |
| [IBM ContextForge](https://github.com/IBM/mcp-context-forge) | 5.1k  | Federation, REST and gRPC to MCP, 40+ plugins, OpenTelemetry, **a reverse proxy for local stdio servers** |
| [agentgateway](https://github.com/agentgateway/agentgateway) | 7.1k  | Fast proxy for MCP, A2A and LLMs; OpenAPI to MCP; skills from several servers                             |
| [ToolHive](https://github.com/stacklok/toolhive)             | 2.4k  | Every server in its own container, semantic search, Kubernetes, skills passed through                     |
| [Obot](https://github.com/obot-platform/obot)                | 1.3k  | Virtual servers, MCP and skills registries, hosted servers, **MCP tunnels**, control of user devices      |
| [Archestra](https://github.com/archestra-ai/archestra)       | 4.5k  | Guardrails against the "lethal trifecta", tools run as the user, organization skills                      |
| [Bifrost](https://github.com/maximhq/bifrost)                | 10.7k | LLM gateway first; MCP, budgets, virtual keys                                                             |
| [OpenConnector](https://github.com/oomol-lab/open-connector) | 6.5k  | Open-source Composio alternative: 1,000+ apps, OAuth server for remote clients                            |

Also seen, not read closely: LiteLLM, Kong, Tyk and Portkey (API or LLM gateways that added MCP), Microsoft
`mcp-gateway`, `mcp-gateway-registry`, Jarvis Registry, Lunar MCPX, ThinkWatch, Unla, OpenZiti `mcp-gateway`,
Lasso, tbxark `mcp-proxy`. Hosted only: Speakeasy Gram, FastMCP Gateway, Arcade, Pipedream, Zapier MCP.
`nugroho-jose/mcp-hub` appears in searches as a Windows MCP hub, but its README is filler text with only an
installer link: treat it as unsafe.

### Composio

[Composio](https://composio.dev) (32k stars for its SDK) is a hosted service, not a gateway you run. It sells
**ready-made connections**: 2,000+ apps with sign-in already registered, so nobody creates OAuth apps. Around that:
sessions per user, search over tools, a cloud sandbox, approvals, a firewall, **triggers** (an event in an app
starts an agent), and **skills learned from real use** that its tool search returns with the tools. Free: 3
members, 10,000 calls a month, 3 custom MCP servers. Standard: $18 a seat a month, marked "coming soon" on its
[pricing page](https://composio.dev/pricing). Running it in your own cloud is Enterprise only.

- **Where MCPier wins:** credentials and call data stay on the owner's machine, no call limits, any number of
  servers, local stdio servers.
- **Where it cannot compete:** a catalog of 2,000 managed connectors. Not worth trying; Composio can be added to
  MCPier as one remote server.

### Where MCPier already stands well

Few of the self-run projects combine these: search meta-tools and code mode together, cards in the chat, several
accounts per server, approvals in the chat, a result firewall, apply and undo for client configs, encrypted
backup, and the 2026-07-28 protocol.

## 2. Features worth adding, in order

| #   | Feature                                                                                            | Who has it                                          | Why for MCPier                                                                                             | Size       |
| --- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------- |
| 1   | **Skills from servers** (section 3)                                                                | MCPHub, mcpproxy-go, agentgateway, ToolHive, others | Behind MCPier a server's skills vanish today                                                               | Medium     |
| 2   | **Servers' own instructions** passed on in `list_servers`                                          | 1MCP                                                | MCPier drops the usage text a server sends when it connects; it is the older, more common form of guidance | Small      |
| 3   | **Review of changed tools:** hold a tool whose description or schema changed since it was approved | mcpproxy-go                                         | Stops a trusted server turning hostile in an update; the firewall reads results, not definitions           | Medium     |
| 4   | **Remote access and hosting** (section 4)                                                          | Most of them                                        | The owner's own need                                                                                       | Large      |
| 5   | **macOS and Linux**                                                                                | Nearly all                                          | Comes with 4; Windows-only is the biggest limit on who can use MCPier                                      | Large      |
| 6   | **More clients** in Apply and Import: Windsurf, Cline, Goose, OpenCode                             | mcpm, Toolport                                      | Each is small; the pattern exists                                                                          | Small each |
| 7   | **Prompts and ordinary resources** passed through                                                  | MCPHub, MCPJungle                                   | MCPier passes only tools and cards                                                                         | Medium     |
| 8   | **Run a stdio server in a container**                                                              | ToolHive, mcpproxy-go, Obot                         | An `npx` server can read everything the user can; matters most on a server                                 | Medium     |
| 9   | **OpenAPI to MCP:** paste a spec, get tools                                                        | ContextForge, agentgateway, Obot                    | APIs with no MCP server                                                                                    | Medium     |
| 10  | **MCP Events** passed through                                                                      | Composio (own triggers); Claude Code reads them     | "When X happens, start the agent". The extension is in beta; wait for servers                              | Medium     |

Leave out: an LLM gateway, users and roles, SSO, Kubernetes, budgets. They serve companies, and that part of the
market is crowded.

## 3. Skills that come with MCP servers

**There is now a standard.** The [Skills extension](https://modelcontextprotocol.io/extensions/skills/overview)
(`io.modelcontextprotocol/skills`, SEP-2640) is final: a server lists its skills with `skills/list` and
`skills/get`, and their files are read as resources, each with a size and SHA-256 digest. Servers that ship skills
include Context7, Cloudflare and Arize Phoenix. Claude Code reads them since v2.1.331
([docs](https://code.claude.com/docs/en/mcp#use-skills-from-mcp-servers)) and VS Code since 1.147. Codex and
ChatGPT have it planned, and I found no support listed for Cursor.

**Today MCPier hides them.** It does not declare the extension to servers or clients, and it reads resources only
for cards.

**Proposal: one source, two ways out.**

1. **Read:** ask every server that declares the extension for its skills. Check size, digest and frontmatter.
2. **Clients that know the extension** (Claude Code, VS Code): MCPier offers the skills itself, with the server's
   name in the address (`skill://mcpier/<server>/…`), as it does for cards. Claude Code would show them as
   `/mcpier:<skill>`.
3. **Every other client:** `search_tools` also returns matching skills, and one new meta-tool, `load_skill`, reads
   one. This works in any client, and the model finds the instructions beside the tools they explain.
4. **Safety:** a skill is text the model obeys. Scan it with the firewall, name the server it came from, and hold a
   changed skill until the owner approves it. Profiles limit skills as they limit tools.
5. **Servers whose skills live in a Git repository** instead: the owner attaches a skill folder to a server by
   hand. A second step.

What to watch:

- Claude Code takes at most 100 skills and 512 KiB of list from one server, and MCPier counts as one server, so
  profiles and a per-server switch matter.
- Two servers may use the same skill name; the client sees only one server, so MCPier must keep them apart.
- A skill names its server's tools (`create_issue`), but behind MCPier the model calls `github__create_issue`.
  MCPier may not change the text (the digest would fail), so the mapping goes in MCPier's instructions and in what
  `load_skill` puts above the text. **Try this first with a real skill: it is the main risk.**
- MCPier uses MCP SDK 2.3.1; skill support arrived in 2.4.0, and 2.6.0 is current.

## 4. Stdio servers behind a hosted MCPier

**Every stdio server has a home: decide by what it touches.**

| The server…                                          | Examples                                                          | Runs on     |
| ---------------------------------------------------- | ----------------------------------------------------------------- | ----------- |
| only calls something on the internet                 | GitHub, Slack, Context7, a cloud database                         | the VPS     |
| needs one device's files, apps, browser or localhost | filesystem, Playwright with your logins, Office, a local database | that device |

So each server gets one new setting, **where it runs**: the VPS or a named device. Clients see no difference.

**How the VPS reaches a device: the device calls the VPS.** The device opens one outbound encrypted connection and
keeps it open; the hosted gateway sends tool calls down it and gets results back. No open port, and it works behind
a home router. This is the usual design:
[ContextForge](https://github.com/IBM/mcp-context-forge/blob/main/docs/docs/using/reverse-proxy.md),
[OpenAI's Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels),
[Speakeasy](https://www.speakeasy.com/docs/ai-control-plane/mcp-gateway/tunneled-servers) and Obot all do it.

**The device program already exists: it is MCPier.** The Windows install already starts stdio servers, restarts
them and keeps their secrets. It needs one command, for example `mcpier link https://mcp.example.com`, and a
choice of which servers to share. In the hosted gateway a linked server is a third kind of connection beside stdio
and HTTP (the `Connector` interface in `packages/core/src/upstream/types.ts` fits it).

```
Claude Code on the VPS ──▶ hosted MCPier ──▶ GitHub, Slack… (run on the VPS)
                                │
                                └──◀ link opened by the laptop ── local MCPier ──▶ files, browser, Office
```

Rules the link needs:

- **The device decides what is shared.** The VPS can call shared servers; it can never send a command to start. A
  broken-into VPS then reaches only what was shared.
- **Device off:** its servers show as offline, and a call fails at once with "laptop is offline".
- **Connection lost during a call:** an error saying the call may have run, and no automatic retry (Speakeasy does
  the same).
- **A key per device,** stored as a hash, revoked on its own.
- **Secrets stay on the device** for servers that run there.

What it does not solve: a server on the laptop cannot see files on the VPS. A project on the VPS needs a filesystem
server running there.

### Order of work

| Step | What                                                                                                      | What the owner gets                                                                                   |
| ---- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 1    | **Keys and allowed host names** on the current Windows gateway, reached over Tailscale or a reverse proxy | The VPS uses the PC's servers, stdio included, without the SSH tunnel. Needs the PC on. No Linux work |
| 2    | **MCPier on Linux** (service or Docker)                                                                   | An always-on gateway for servers that need no device                                                  |
| 3    | **`mcpier link`**                                                                                         | The hosted gateway also reaches each device's stdio servers                                           |

Each step is useful alone, and 2 and 3 reuse the keys from 1. This replaces the earlier advice (2026-12-20) to
start with the Linux port: step 1 is smaller and already meets the need in TR-047.

## 5. What was not checked

- Nothing was installed: competitor features are what their own pages claim.
- "All other projects" is not possible to prove. The list comes from ten GitHub searches by name and topic, web
  round-ups and the skills extension's own list of gateways.
- Claude Code reading skills through a gateway was read in its docs, not tried.

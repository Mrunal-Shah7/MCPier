# Intent: A self-hosted MCPier for all the owner's devices

**Status:** Accepted (owner, 2026-12-26)
**Triage:** [TR-047](../../triage.md) · **Raised by:** Owner · **Written:** 2026-12-20 by Claude, with the owner's
request relayed from another session
**From:** none (SPEC.md 2.0.0 describes a local Windows gateway only)
**Build order:** none

## Problem

MCPier is a gateway for one Windows machine. Every MCP client on that machine connects to one endpoint and finds
the servers the owner set up there. Clients on any other machine cannot use it:

- The owner runs Claude Code on a VPS and wants it to use the MCP servers they manage in MCPier. Today the
  gateway answers only requests addressed to 127.0.0.1 or localhost on the same machine, so the VPS cannot reach
  it. The stopgap is an SSH reverse tunnel from the laptop with the same port on both ends; it works only while
  the laptop is awake and connected, and it works at all only because the client endpoint has no sign-in of its
  own: anyone who can reach the tunnel's port on the VPS can call every tool.
- The owner has more than one device (a laptop, other development machines, the VPS). Each would need its own
  MCPier, set up and kept in step by hand: servers, secrets and OAuth sign-ins repeated on each.
- MCPier installs and runs only on Windows, so it cannot itself run on a Linux VPS or server.
- The dashboard can be opened only from a browser on the same machine, so the owner cannot manage a gateway that
  runs elsewhere.

## Proposed outcome

The owner can run one MCPier on a server they control (their VPS or any other), and:

- every device they own (the laptop, other development machines, the VPS itself) connects its MCP clients to
  that one gateway over the network, safely, without an SSH tunnel;
- each device has its own identity, which the owner can see, name and revoke on its own, and its own set of
  servers and settings ("its own profile"), saved on the hosted gateway;
- the owner manages the hosted gateway from a browser on any of their devices, after signing in;
- a device can still use MCP servers that must run on that device (local stdio servers that need its files,
  programs or desktop), in a way the owner chooses from the options in the open questions;
- the call log shows which device made each call;
- someone who is not the owner, or a device whose identity was revoked, can reach nothing: no tool, no dashboard,
  no admin API.

The existing local Windows setup works exactly as today for anyone who never turns hosting on: same install, same
endpoint on 127.0.0.1, no sign-in for local clients, no new prompts. Someone would notice success by pointing
Claude Code on the VPS and on the laptop at the hosted gateway, seeing each device's own servers, revoking one
device and seeing its next call refused, while a plain local install behaves as before.

## Affected users and systems

- **Users:** the owner, on each of their devices, as the operator of the hosted gateway and as the user of its MCP
  clients; anyone who installs MCPier locally (must see no change); people who reach the server's address without
  being the owner (must be refused).
- **Modules:** 10-platform (binding, Host and Origin checks, sign-in, packaging, a non-Windows platform), 03
  client endpoint (authentication on the client endpoint), 07 profiles (per-device servers and settings), 02
  sign-in and secrets (secret storage off Windows; OAuth redirect URIs no longer on 127.0.0.1), 01 servers
  (where stdio servers run), 06 call log (calls by device), 08 clients (client configs that point at a remote
  gateway), 09 backup (moving an existing local setup to the server).
- **Outside systems:** the owner's server and its operating system, a TLS certificate or reverse proxy in front of
  the gateway, OAuth providers of the owner's servers (redirect URIs), the npm package's install targets, MCP
  clients on each device.

## Constraints

- The local Windows mode stays the default and unchanged: nothing about hosting is on unless the owner turns it
  on. Existing tests of the local endpoint protection (Host and Origin checks, the reviewed list of public routes)
  keep passing.
- One owner. This change is not a multi-user product: no accounts for other people, no sharing between people
  (an assumption until the owner answers question 1).
- Nothing leaves the owner's machines or server: no MCPier-run service, relay or account system.
- Every request from the network is authenticated and travels encrypted; the admin API and the dashboard are not
  reachable from the network unless the owner turns that on.
- Secrets, OAuth tokens and the call log stay out of logs, URLs and the repository, as today.
- The owner publishes to npm; the package's platforms change only with the owner's go-ahead.
- Safety rules of CLAUDE.md apply to every check: no gateway, test or walk against the real data directory or
  port 47800, no real client config written, Credential Manager names `mcpiertest-` only.

## Open questions

1. **One owner with many devices, or several people?** Assumed: one owner, many devices. Should anyone else ever
   get access (a teammate, a family member)? If yes, that is a different product (accounts, separate secrets
   per person) and should be its own change.
2. **What is "a device's own profile"?** Today a profile is a named list of servers with its own endpoint, and
   every server, secret and OAuth sign-in is shared by all profiles. Is a device's set of servers a choice from
   one shared pool (a profile per device), or does each device own servers, secrets and sign-ins no other device
   can see or use? Should one device be able to use more than one profile?
3. **Where do a device's local stdio servers run?** Proposed answer (2026-12-26, reasons in the
   [research note, section 4](../../research/2026-12-26-gateways-skills-hosting.md#4-stdio-servers-behind-a-hosted-mcpier)):
   each server has a home. One that only calls the internet runs on the server; one that needs a device's files,
   programs or browser runs on that device, whose own MCPier keeps an outgoing connection to the hosted gateway and
   shares only the servers the owner picks. Does that match what the owner wants? And may every device use a shared
   server, or only the devices the owner names?
4. **How is the server run?** A plain `npm install -g` on Linux with a service (systemd), a Docker image, or
   both? Which Linux and which Node? Does the owner want Windows Server or another Windows machine as a host too?
5. **TLS and the address:** will the owner put a reverse proxy (Caddy, nginx) with their own domain in front, or
   should MCPier serve TLS itself? Is a private network (Tailscale, WireGuard) an acceptable or preferred way in,
   instead of the open internet?
6. **How does a device prove who it is?** A key per device pasted into the client's config (works with every
   client today), OAuth for MCP clients that support it, or both? How long should a key live, and is "revoke from
   the dashboard or CLI" enough, or should keys also expire?
7. **The dashboard from other devices:** may it be reachable from the network at all, or only through an SSH
   tunnel or a private network? If reachable, how does the owner sign in (a password, a passkey, a one-time code
   from the server's CLI as today)?
8. **Rate limits and audit:** what should happen when a device calls too often (refuse, slow down, alert)? Should
   the call log record more for remote calls (device, address) than it does for local ones?
9. **Moving in:** should an existing local setup be carried to the server through the existing backup? It already
   moves servers, profiles, settings and (encrypted) secrets; OAuth servers would need signing in again.
10. **Local and hosted together:** may one machine run both a local MCPier and use the hosted one at the same
    time, and should the CLI and the Clients page point a device's clients at the hosted gateway?
11. **Order of work:** proposed as three changes, each useful alone: (1) device keys and allowed host names on
    today's Windows gateway, so the VPS can use the PC's servers without the SSH tunnel; (2) MCPier on Linux; (3) the
    link that shares a device's stdio servers. Is that the right order, or is a gateway that works while the PC is
    off needed first?

## Revisions

- 2026-12-26 (owner), answers to the open questions: (1, 2) one owner; servers, secrets and sign-ins are shared, and
  each device has its own key and profile. (3) Servers run on the server first; the link that reaches a device's own
  servers is the change right after. (4) npm with a systemd service on Ubuntu or Debian: change 031. (5) A public
  address with HTTPS from a web server in front. (6) A key per device, for coding tools; claude.ai and phone apps
  later. (7) The dashboard is reachable, with a one-time link. (11) Order: Linux (031), hosting (this change), the
  link. Questions 8 to 10 are settled in the spec.
- 2026-12-26 (owner, from the spec's EGM review): the dashboard is at the public address only when the owner adds
  `--dashboard`; programs on the server itself need no key; no limits on calls or failed keys (question 8).

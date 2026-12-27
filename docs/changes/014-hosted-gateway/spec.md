# Spec: A hosted MCPier for all the owner's devices

**Status:** Accepted (owner, 2026-12-26). Parked: "drop the hosted MCPier option for now" (owner, 2026-12-27)
**Triage:** [TR-047](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-26
**Modules:** [02 sign-in and secrets](../../system-review/02-sign-in-and-secrets.md), [03 client endpoint and meta-tools](../../system-review/03-client-endpoint-and-meta-tools.md), [05 approvals and firewall](../../system-review/05-approvals-and-firewall.md), [06 call log and usage](../../system-review/06-call-log-and-usage.md), [07 profiles](../../system-review/07-profiles.md), [08 clients and registry](../../system-review/08-clients-and-registry.md), [09 backup and restore](../../system-review/09-backup-and-restore.md), [10 platform](../../system-review/10-platform.md)
**EGM review:** spec 2026-12-26: 3 blocker, 24 major, 9 nit; 28 fixed, 1 contested, 3 escalated, 4 declined

## Summary

MCPier runs a user's MCP servers behind one local address, `/mcp`, and manages them from a dashboard and a CLI
([system map](../../system-map.md)). Today only programs on the same machine can use it. After this change the owner can
give an MCPier on their VPS a public web address. Each device then connects its coding tools with its own key and sees
its own profile, a named list of the shared MCP servers. The owner can also open the dashboard there with a one-time
link. Hosting is off until the owner turns it on, and a local MCPier stays as it is. Running on the VPS needs
[change 031](../031-linux/spec.md) first.

In this spec the **web server** is Caddy or nginx on the VPS, and the **public address** is the `https://` URL it serves.

## What will change

- **Turning it on:** `mcpier host enable --url https://mcp.example.com`. MCPier opens a second port on 127.0.0.1, the
  **public port** (47880, or `--port`), for the web server to pass requests to. Everything that arrives there counts as
  public, whatever its headers say. The usual port, the **local port**, works as before.
- **The web server** holds the certificate. The command prints the few lines Caddy and nginx each need. They keep the
  host name, pass live streams through at once, allow calls as long as MCPier does and bodies up to 10 MB, set the
  client's IP address themselves, and keep one-time links out of the web server's log.
- **Checking it:** `mcpier host check` calls the public address and reports, each with a fix: the name does not resolve,
  the certificate is not valid, another program answers, the host name is changed, or the web server points at the local
  port. `host enable` ends by saying to run it.
- **Status and turning it off:** `host status` and a **Hosting** card in Settings show the state. It can be changed only
  with `mcpier host …` on the VPS. `host disable` closes the public port.
- **Devices:** `mcpier device add <name> --profile <profile>` prints the device's key once, with ready-to-paste settings
  for Claude Code, Codex, Cursor and VS Code. `device list` shows name, profile, created, last used and last IP address.
  `device profile` gives a device another profile, and `device revoke` removes it. The dashboard gets a **Devices** page
  with the same four.
- **Connecting:** a device uses `https://mcp.example.com/mcp` with `Authorization: Bearer <key>`. The key decides the
  profile. `/mcp/p/<name>` works only for the profile the key has.
- **The dashboard is public only with `host enable --dashboard`.** Then `mcpier open --print-url` on the VPS and **Sign in
  another browser** give one-time links at the public address, valid for 60 seconds. Such a link opens a page with a
  **Sign in** button, so a link preview does not use it up. That browser is signed in for 30 days, then signs in again.
- **Without `--dashboard`,** the owner reaches it through the SSH tunnel of change 031.
- **Signing in to MCP servers:** the return address becomes `https://mcp.example.com/oauth/callback`. Sign-in links and
  approval messages name the public address, or say how to reach the dashboard when it is not public. No message assumes
  that the browser is on the same machine.
- **Call log and Usage:** each call records its device, and both can be filtered by it. Failed attempts are logged with
  the IP address, never the key, at most one line a minute for each address.

## What will not change

- **Without hosting:** no key, no public port, no new screen beyond the Hosting card. The Devices page
  appears only while hosting is on.
- **Programs on the VPS itself** use the local port without a key, as today: Apply, the CLI and the stdio bridge need no
  change. A key sent there is ignored, and the call counts as local.
- **MCPier never listens on the network itself,** and never handles certificates.
- **MCP servers, secrets and sign-ins are shared:** one set for all devices, as the owner chose.
- **The CLI's admin token** works on the local port only.
- **claude.ai, ChatGPT and phone apps** cannot connect: they need MCPier to be an OAuth sign-in server. Claude Desktop is
  not covered either.
- **MCP servers on a device** (files on the laptop) are not reached; that is the next change (`mcpier link`).

## Rules and edge cases

- **Wrong, missing or revoked key:** 401 with the same answer for all three, before the request's body is read. Nothing
  says whether a device exists.
- **What answers at the public address without `--dashboard`:** `/mcp`, `/mcp/p/<name>`, `/healthz`, `/auth/connect`,
  `/oauth/callback`, and the logo, icons and stylesheet of those pages. Everything else is 404. The list joins the
  reviewed one in `packages/core/test/security-review.test.ts`.
- **A web server pointed at the local port by mistake** would make strangers look local. While hosting is on, the local
  port refuses every request that carries a header web servers add (`X-Forwarded-For` and the like), and `host check`
  names the mistake.
- **Revoking a device or changing its profile** works at once: its sessions and streams end, and a running script makes
  no further calls. A call already running at an MCP server finishes, and its answer is not delivered.
- **Keys** are 32 random bytes, start with `mcpier_`, are stored only as a hash and do not expire. To replace one, revoke
  the device and add it again.
- **A profile that a device uses** cannot be deleted: the message names the devices. If it disappears by a hand edit of
  `config.json`, the device sees no servers until it is back.
- **Device names** follow the rule for server names and are unique.
- **When the return address changes** (hosting on, off or at another address), the command lists the MCP servers whose
  provider must be told: those with a client ID of their own and those using `cimdUrl`. The others register again by
  themselves at their next sign-in. A new address also signs public browsers out.
- **`/healthz` at the public address** says only that MCPier is running, without its version.
- **A body over 10 MB** gets 413.
- **The public port is taken:** MCPier still starts for local use, and `host status` names the problem.
- **On a device with its own MCPier** both can be used. The printed entry is named `hosted-mcpier`, so the local MCPier
  does not take it for its own, and Apply writes only the local one.
- **Backup and restore:** they carry an existing setup to the VPS (change 031). Hosting, devices and keys are not
  included, and a restore never turns hosting on or off.
- **Turning hosting off:** devices are kept and work again when it is turned on.

## Alternatives considered

- **One port, public or local told apart by the Host header:** nginx changes that header by default, and strangers would
  then count as local.
- **A key for programs on the VPS too:** protects against a wrongly set web server, but breaks clients already set up
  there and needs a sign-in for the bridge. The two checks above cover that mistake.
- **MCPier serves HTTPS itself:** certificates, renewal and an open port inside the program that starts MCP servers. A
  web server does this better.
- **A private network (Tailscale):** safer, but the owner chose a public address (2026-12-26). It still works: use the
  private name as the address.
- **A password for the dashboard:** the owner chose the one-time link.
- **OAuth for devices:** needed for claude.ai and phone apps; later.
- **Request limits:** keys are too long to guess, and a limit per IP address can lock out the owner's own devices. Flood
  protection belongs in the web server.

## Risks and limits

- **The public dashboard can start programs on the VPS.** Whoever steals a signed-in browser's session can run commands
  there. It is off by default, the cookie is sent over HTTPS only, and the session ends after 30 days. To recover:
  `mcpier sessions revoke --all`, then check the Devices page.
- **A leaked key** gives that device's tools until it is revoked, and can start the sign-in of an MCP server in its
  profile that needs one. Keys sit in the clients' config files in plain text.
- **Every device acts as the owner:** MCP servers see one login, whichever device calls.
- **On the internet it will be probed.** Everything a stranger can reach is the list above.
- **MCP servers run on the VPS** with the rights of MCPier's user, next to its secrets (change 031).

## Acceptance criteria

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | Hosting is off | The existing security review test passes unchanged; the public port is closed | core test |
| AC-2 | A request to `/mcp` on the public port has no key, a wrong key or a revoked key | 401, the same answer each time; no tool runs. The local port still answers without a key | core test |
| AC-3 | Two devices with different profiles connect | Each sees and can call only its profile's servers, whatever path it asks for | core test |
| AC-4 | A device is revoked, or its profile changed, during a session and a running script | Its next message is refused, its stream closes, and the script makes no further call | core test |
| AC-5 | The public port gets any host name but the public one, a local one included, or a foreign Origin | 403 on every route | security test |
| AC-6 | The admin token is sent to the public port, whatever the Host says | 401 on every `/api` route with `--dashboard`, 404 without it | security test |
| AC-7 | A one-time link is opened at the public address | Opening it alone does not use it up; after **Sign in** the dashboard works, the cookie is HTTPS-only, the link does not work twice, and the session ends 30 days later even when used daily | core test, walk |
| AC-8 | An OAuth server is signed in to while hosted | The provider returns to the public address and the sign-in finishes | core test with the fixture |
| AC-9 | A body over 10 MB, or many failed keys | 413; a valid key still works at once | core test |
| AC-10 | A device makes calls | The call log and Usage can be filtered to it; no file MCPier writes holds its key | core and web tests |
| AC-11 | Caddy, then nginx, stand in front in Ubuntu with a test certificate | Claude Code connects with a key, lists tools, and makes a call of over 60 seconds; live updates reach the dashboard; the client's IP address is right even when the client forges the header | walk |
| AC-12 | Hosting is on without `--dashboard` | Only the listed routes answer at the public address | security test |
| AC-13 | `host disable` runs | The public port is closed; local clients still work | core test |
| AC-14 | A backup is restored, or the settings route is called | Hosting does not change | core test |
| AC-15 | The public address changes | The command lists the MCP servers to update at their provider | core test |
| AC-16 | `host check` meets each fault, the local port behind the web server included | It names the fault and its fix; the local port refuses the request | core test, walk |
| AC-17 | A profile that a device uses is deleted | Refused, naming the device | core test |
| AC-18 | A client file holds the printed `hosted-mcpier` entry | The local Clients page and Apply leave it alone | core test |

## Concerns

- **It opens MCPier to the internet,** which SPEC.md 7.3 rules out ("local only"). The owner asked for it; SPEC.md is
  the owner's to change.
- **The last check on the real VPS and domain** is the owner's: I have access to neither.

## Questions for the owner

1. Is the dashboard at the public address only when you add `--dashboard`, or from the start?
   **Answer (owner, 2026-12-26):** only with `--dashboard`.
2. May programs on the VPS itself keep using MCPier without a key?
   **Answer (owner, 2026-12-26):** yes.
3. No limit on how often a device may call or a key may be tried?
   **Answer (owner, 2026-12-26):** no limit.

Answered earlier the same day: a public address with HTTPS; a one-time link for the dashboard; shared
servers with a profile for each device; coding tools with keys first; the laptop link right after.

## Revisions

None.

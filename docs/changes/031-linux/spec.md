# Spec: MCPier on Linux

**Status:** Accepted (owner, 2026-12-26)
**Triage:** [TR-075](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-26
**Modules:** [01 servers](../../system-review/01-servers.md), [02 sign-in and secrets](../../system-review/02-sign-in-and-secrets.md), [08 clients and registry](../../system-review/08-clients-and-registry.md), [09 backup and restore](../../system-review/09-backup-and-restore.md), [10 platform](../../system-review/10-platform.md)
**EGM review:** spec 2026-12-26: 3 blocker, 15 major, 12 nit; 26 fixed, 1 contested, 1 escalated, 2 declined

## Summary

MCPier runs a user's MCP servers behind one local address and manages them from a dashboard and a CLI
([system map](../../system-map.md)). Today npm refuses to install it anywhere but Windows, and secrets, automatic start
and stopping servers use Windows features. After this change `mcpier-gateway` also installs on Ubuntu and Debian and
does there what it does on Windows. Secrets go into an encrypted file, and `mcpier autostart enable` sets up a systemd
service that starts with the machine.

## What will change

- **Install:** `npm install -g mcpier-gateway` works on Linux with Node.js 24, without build tools. Checked on Ubuntu
  26.04 (the owner's VPS), Ubuntu 24.04 and Debian 12, all x64. Ubuntu 22.04 and arm64 should work but are not checked.
- **Data directory:** `MCPIER_HOME`, else `~/.local/share/mcpier`. Only the user can open it (mode 700), and the secret
  files in it have mode 600. MCPier refuses to start when it cannot set that.
- **Secrets:** kept in `secrets.json` in the data directory, encrypted with AES-256-GCM. The key is a separate file:
  `~/.config/mcpier/secret-key` for the default data directory, and `secret-key` inside any other one.
  `mcpier secret …`, the dashboard and `secret:<name>` work as on Windows, but each data directory has its own secrets.
- **Start with the machine:** `mcpier autostart enable` writes the systemd user service `mcpier.service`, stops a
  gateway already running from the same data directory, starts the service, and asks systemd to keep it running when
  nobody is signed in (`loginctl enable-linger`). If that needs an administrator, it prints the one `sudo` command and
  says the service stops at sign-out until then. The service restarts MCPier after a crash.
- **`autostart status` and `disable`:** `status` says whether the service is on, running and kept after sign-out.
  `disable` stops and removes the service. Lingering stays on, since other services may use it; the command says how to
  turn it off.
- **What the service remembers:** the full paths of Node and MCPier, the data directory, the port and the PATH from when
  `autostart enable` ran, so `npx`, `uvx` and Node version managers work. When one of those paths no longer exists,
  `doctor` and `autostart status` say so; the fix is to run `autostart enable` again.
- **Start and stop:** `mcpier start` starts the service when the service is for the same data directory; otherwise it
  starts MCPier as on Windows. `stop` and `status` work for both.
- **Reaching the dashboard without a browser on the machine:** `mcpier start`, `open` and `auth login` print the link
  instead of opening it, and above it the command that makes it work from your own computer:
  `ssh -L <port>:127.0.0.1:<port> <user>@<server>`. The port must be the same at both ends. If your computer runs its own
  MCPier on that port, give the server's another one (`settings.port`). Links last 60 seconds: open the tunnel first.
- **Servers:** commands are found and started the Linux way. A server's whole process tree ends with it, also when
  MCPier is killed.
- **Clients:** Apply and Import know the Linux files of Claude Code, Codex, Cursor and VS Code. Claude Desktop shows as
  not available on Linux. For the clients of [change 030](../030-more-clients/spec.md), whichever change is built second
  adds the Linux paths.
- **Doctor:** checks the service, lingering, file modes, the secret key and Node, each with a fix.
- **Root:** started as root, MCPier works but warns: "MCPier and every server it starts run as root here. Use an
  ordinary user instead."
- **Messages** name the Linux equivalent, such as "secret store" for "Credential Manager" and "service" for "logon
  task".

## What will not change

- **Windows:** install, data, secrets, the logon task and every message stay as they are, except two sentences on the page
  for a browser that is not signed in, which cannot tell the system and now reads the same on both (owner, 2026-12-27).
- **The network:** MCPier listens on 127.0.0.1 only. Reaching it from other devices without SSH is
  [change 014](../014-hosted-gateway/spec.md).
- **The config format, the dashboard and the commands** are the same on both systems, apart from the lines above.

## Rules and edge cases

- **Key file missing or wrong:** a key is made only when neither it nor `secrets.json` exists. Otherwise MCPier starts,
  but reading and saving secrets fail with an error naming both files: "Put the key file back, or delete `secrets.json`
  and set your secrets again." Nothing is overwritten, and OAuth sign-ins are kept until the key is back.
- **Moving from Windows:** `mcpier backup` there and `mcpier restore` here carry servers, profiles, settings and
  secrets; OAuth servers sign in again. Paths under the home folder become Linux paths. The preview names each command
  that does not exist here and each command, argument, working folder or extra PATH entry that is still a Windows path.
- **Copying the files by hand:** the default data directory cannot be decrypted without its key file. `doctor` and the
  README say to keep both.
- **No systemd** (some containers, WSL without it): `autostart enable` says so and points to
  `mcpier start --foreground`.
- **systemd, but no session of the user's own** (after `su` or `sudo -i`): it says to sign in as that user over SSH.
- **Run through npx:** `autostart enable` refuses, as on Windows.
- **Other systems:** macOS is refused at install, as today. Alpine is not supported or checked.
- **Upper and lower case:** paths and environment variables that differ only in case are different on Linux.
- **Two users on one machine** each have their own MCPier; the second sets another `settings.port`.

## Alternatives considered

- **The desktop keyring (libsecret):** needs a signed-in desktop session, which a VPS does not have.
- **A system-wide service:** needs no lingering, but needs `sudo` for enable, disable and start, so `mcpier start` and
  the stdio bridge could not start it.
- **A command that resets a lost key:** deleting `secrets.json` does the same.
- **A Docker image:** the owner chose npm (2026-12-26).

## Risks and limits

- **The secret file is weaker than Credential Manager.** Any program running as the same user, a stdio server included,
  can read the key and the file. The separate key protects a copied default data directory, no more.
- **Every user of the machine can call `/mcp`,** as on Windows, because it needs no key. On a shared server that matters
  more; the README says so.
- **A server program that starts its own session** can outlive MCPier when MCPier does not run as the service.
- **Two systems to test for every release,** and nothing runs tests automatically (T-001).
- **SQLite's prebuilt part** is checked only on the systems named above.

## Acceptance criteria

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | The packed package is installed on a clean Ubuntu 26.04, a clean Ubuntu 24.04 and a clean Debian 12 with Node 24 | `mcpier start`, `status`, `/healthz`, `stop` work; no compiler was needed | install test in WSL |
| AC-2 | The unit and integration tests run on Ubuntu | They pass; tests of Windows-only parts are skipped by name | test run |
| AC-3 | A secret is set, MCPier restarts, a server uses it | The server gets the value; the value is in no file in plain text; the folder is 700, the key and `secrets.json` 600 | platform test |
| AC-4 | The key file is removed, or replaced by a wrong one | MCPier starts and names both files; saving a secret is refused; `secrets.json` and the OAuth files are unchanged | platform test |
| AC-5 | `autostart enable` runs while a gateway runs, then the machine restarts | One MCPier runs, before anybody signed in; `disable` removes the service and leaves lingering | walk in WSL with a test service and a user WSL does not sign in; the owner restarts the VPS once |
| AC-6 | MCPier is killed with SIGKILL while a server runs whose launcher has already exited | No server process is left, with the service and without it | platform test, walk |
| AC-7 | A Windows backup is restored on Linux | Servers and secrets arrive; moved paths have forward slashes; missing commands and leftover Windows paths are named | core test, walk |
| AC-8 | Apply for Claude Code, then Undo, on Linux | Its file gets the entry and then its old bytes back | core test |
| AC-9 | The whole suite runs on Windows | Every test that passes on `main` passes | test run |
| AC-10 | A test on Linux names the real data directory, key, client files or service | It is refused; `mcpier start` with a temporary `MCPIER_HOME` never starts the real service | core test |
| AC-11 | The machine has no browser | The tunnel command and the link are printed; through `ssh -L` the dashboard opens and one OAuth sign-in finishes | CLI test, walk |

## Concerns

- **CLAUDE.md says "All Windows-specific behaviour lives in `platform/windows`".** Some is outside it: finding commands,
  the autostart action and its texts, client folders and the comparison of paths. It moves behind the platform interface
  as part of this change.
- **CLAUDE.md's safety rules name only Windows paths and tasks.** They need the Linux data directory, key and service.
- **README, SPEC.md and the package say "Windows".** README and package change here; SPEC.md is the owner's.

## Questions for the owner

1. Which system does the VPS run?
   **Answer (owner, 2026-12-26):** Ubuntu 26.04 LTS, x86_64.

## Revisions

- **2026-12-27 (owner):** two sentences of the page for a browser that is not signed in change on Windows too ("What will not
  change").
- **2026-12-27 (owner: "i just want you to test on the installed WSL"):** AC-1 is shown on the installed Ubuntu 24.04 only, with the package
  in a temporary folder. Ubuntu 26.04 and Debian 12 are not checked, and the README does not claim them. The restart of AC-5 is
  left for the owner's server.

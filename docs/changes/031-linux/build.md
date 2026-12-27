# Build note: MCPier on Linux (TR-075)

Branch `feature/linux`, from `development` at `a634c7c`. Built 2026-12-27. Merged onto `development` the
same day. Merged into `main` as PR 44.

## Problem

MCPier installed and ran on Windows only, so it could not run on the owner's server. What changes: [spec.md](spec.md).

## Cause

Secrets, automatic start, file access and the stopping of servers existed for Windows only, and parts of that code were outside
the platform folder.

## Change

- **The boundary** (`platform/types.ts`): what differs between the systems is behind one interface; `platform/windows` got the code that was
  outside it, as it was. `platform/fake` follows the system the tests run on.
- **Gateway, `platform/linux/`:**
  - `sessions.ts`, `processes.ts`, `sentinel-linux.ts`: a server is the session it leads, with its descendants.
  - `secret-store.ts`: `secrets.json` and its key. `files.ts`: modes, and replacing a file. `folders.ts`, `client-folders.ts`, `commands.ts`,
    `env.ts`, `paths.ts`: the rules. `browser.ts`.
  - `service.ts`, `unit-file.ts`, `autostart-action.ts`: the systemd user service.
- **Gateway, shared:** `stdio-connector.ts` waits for what a launcher left; `clients/` (modes, links, Claude Desktop, line ends); `backup/service.ts` (Windows
  paths on Linux); `routes.ts` (`secret_store`); `system` in `/api/status`.
- **Shared:** `system.ts`, the words that differ.
- **CLI:** `service.ts`, `tunnel.ts` (new); `start`, `stop`, `open`, `auth login`, `autostart`, `connect`, `clients`, `doctor`.
- **Dashboard:** the words, the service's panel, Claude Desktop, leftover paths, one page's wording on both systems.
- **Package and scripts:** `os: win32, linux`, both guards, the smoke install on Linux, `scripts/linux-try.sh`.
- **Docs:** README.md, CLAUDE.md, the system map, testing.md, system reviews 01, 02, 08, 09 and 10.

## How it was checked

- **Commands:** type check, lint, format check: clean. The whole suite on the final code: **Ubuntu 24.04** 1,712 passed, 51 skipped; **Windows**
  2,119 passed, 32 skipped. The machine was busy (another program at a third of the processor, 2.5 GB of memory free): 4 and 7 of these missed a
  time limit in the full run and passed when their files ran alone. The full Ubuntu run before the last fixes had no failure.
- **New tests:** `linux-processes`, `linux-files`, `linux-secrets`, `linux-service` (core); `service-commands`, `tunnel` (CLI); cases in `connectors`, `orphans`,
  `gateway-orphans`, `backup`, `client-service`, `admin-api`, `doctor` and five dashboard files. On Linux two of them run a real `MCPierTest-…` service:
  started, killed, stopped, removed.
- **Skipped by name on Linux:** the logon task, Credential Manager, `icacls` and conhost, `PATHEXT`, the Windows data directory, Claude Desktop, and the end-to-end test in
  Edge.
- **The package:** `scripts/smoke-install.mjs`, 11 of 11 steps on Ubuntu 24.04 and on Windows. On Ubuntu no compiler was used, and after
  SIGKILL none of its servers was left.
- **Fresh checks:** the reviewer named five important and four minor points; all are fixed. The verifier walked the criteria on its own data on Ubuntu,
  with a data folder named `my data %h $HOME 'x' é`: AC-3, 4, 6, 7 and 10 shown; 5 and 11 as far as "Not checked" allows; 8 in all cases but
  one (TR-083). Of its ten points seven are fixed, each with a test; TR-082 and TR-083 are older bugs of both systems; what is left is under
  "Found while building".
- **Hands-on** (Ubuntu 24.04 in WSL, Node 24.24.0, guarded, temporary folders, port 47822):
  - **A backup made on Windows,** with a secret from Credential Manager, restored: the path under the user folder moved, two Windows paths and
    one missing command named, and the server got the secret's value exactly (`ö`, `ß` included).
  - **The key removed:** MCPier started, `secret list` and `secret set` named both files, `secrets.json` stayed the same byte for byte; put
    back, secrets could be read at once; the servers that had failed meanwhile needed a restart, as the message says.
  - **The service:** `autostart enable` with a gateway running; MCPier killed: its servers gone within 0.3 s, a new MCPier within 6 s; Ubuntu
    shut down by WSL and started again: MCPier came up by itself with the user's session.
  - **The dashboard and an OAuth sign-in** from Edge on Windows, through the address WSL forwards: six pages without a Windows word, no
    console error.
  - **The way back:** Apply and Undo through a symbolic link gave the old bytes and mode (for a file that had `mcpServers`; else TR-083); `autostart disable` left no unit.
- **Run log:** none.
- Test data created was removed: the secret `mcpiertest-walk31` in Credential Manager, the test services, the folders under `/var/tmp`.

## Found while building

- On Windows a missing command sends no `exit`, so the new waiting would have hung. An existing test caught it.
- `loginctl enable-linger` without a name fails outside a session; it names the user now, and tests never run it.
- A failed `autostart enable` could leave MCPier off when systemd stopped answering (review).
- The verifier: `autostart disable` failed without systemd; a failed change of the port left MCPier off; `doctor` failed on every OAuth
  sign-in, because the folder in the closed data directory was itself open; a link to nothing read like a crash.
- Left as it is: with the key missing, OAuth servers say "Sign in required", and `doctor` names the key; `stop` during `start` makes
  `start` say that the gateway did not start; restore names no Windows path in an environment variable, as the spec has it.
- TR-076, the end-to-end test that failed now and then on a 404: it names the failing address now and allows the registry's icon only.
- `scripts/smoke-install.mjs` could reuse a connection the gateway had closed while the script stood still.

## Not checked

- **Ubuntu 26.04 and Debian 12:** the owner wants the installed WSL only. The owner's server runs 26.04.
- **A restart of a real machine,** with MCPier up before anybody signs in, and `enable-linger` itself: for the owner's server (AC-5).
- **`ssh -L`:** Ubuntu in WSL has no SSH server. The command is tested as text, the dashboard and the sign-in through WSL's own forwarding.
- An ordinary user: Ubuntu in WSL signs in as root.
- Linux on arm64, a desktop with a real browser, and other distributions.

## Way back

Revert the merge. Nothing changes in the config or the database, and Windows keeps its data as it is. On Linux run `mcpier autostart disable` first; the data
directory and `~/.config/mcpier/secret-key` stay.

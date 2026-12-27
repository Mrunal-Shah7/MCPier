# Plan: MCPier on Linux

**Status:** Merged (PR 44) (agreed: owner, 2026-12-27)
**Triage:** [TR-075](../../triage.md) · **Spec:** [spec.md](spec.md) · **Branch:** `feature/linux` from `development`
**EGM review:** plan 2026-12-27: 2 blocker, 34 major, 17 nit; 53 fixed, 0 contested, 0 escalated, 0 declined

## Detailed Implementation Plan

### Files that change

Files marked new are created; the others are edited. "Linux" is `packages/core/src/platform/linux/`, "Windows" is
`packages/core/src/platform/windows/`.

| File | Change |
|---|---|
| `packages/core/src/platform/types.ts`, `index.ts`, `errors.ts` | the interface below; `getPlatform` picks by `process.platform` and refuses any other system; `SecretStoreError`, `ServiceUnavailableError` |
| Windows `commands.ts`, `env.ts`, `autostart-action.ts`, `client-folders.ts`, `paths.ts`, `replace-file.ts` | new: the Windows code of `find-command.ts`, `platform/env.ts`, `autostart.ts`, `clients/targets.ts`, `data-dir.ts` and `writeAtomic` of `clients/service.ts`, moved as it is |
| Windows `index.ts`, `platform/fake/index.ts` | the new members; the fake has a `system` option, by default the system the tests run on |
| Linux `index.ts`, `processes.ts`, `sessions.ts`, `sentinel-linux.ts`, `files.ts`, `secret-store.ts`, `service.ts`, `unit-file.ts`, `commands.ts`, `client-folders.ts`, `browser.ts` | new: the Linux side |
| `packages/core/src/find-command.ts`, `platform/env.ts`, `autostart.ts`, `data-dir.ts`, `clients/targets.ts` | keep their exported functions; each hands over to the platform |
| `packages/core/src/clients/recognise.ts`, `clients/document.ts` | the platform's comparison and "node"; a new file gets the system's line ends |
| `packages/core/src/clients/service.ts` | writes through `files.replaceFile`; Claude Desktop not available |
| `packages/core/src/backup/service.ts`, `packages/shared/src/backup.ts` | Windows paths become Linux paths; what is left over is named |
| `packages/core/src/gateway/gateway.ts`, `main.ts`, `dashboard-routes.ts`, `routes.ts` | secrets of the data directory; the service's name; `system` in the status; the placeholder paths; the root warning; `SecretStoreError` |
| `packages/core/src/upstream/stdio-connector.ts` | stops what a launcher that ended left behind |
| `packages/core/src/oauth/store.ts`, `install.ts` | the store's name in messages; the npx folder with either slash |
| `packages/shared/src/system.ts`, exported from `index.ts` | new: `System`, and the words that differ |
| `packages/shared/src/secrets.ts`, `import.ts`, `connect.ts`, `admin-api.ts`, `clients.ts`, `doctor.ts` | messages by system; `ConnectInputs.system`; `StatusResponse.system`; error code `secret_store`; `ClientStatus.unavailable`; `AUTOSTART_SERVICE_NAME = 'mcpier'` and the service's fields of `AutostartStatus` |
| `apps/cli/src/context.ts`, `dashboard-link.ts`, `mcpier.ts`, `import-plan.ts`; `apps/cli/src/commands/`: `start.ts`, `stop.ts`, `status.ts`, `open.ts`, `auth.ts`, `autostart.ts`, `doctor.ts`, `secret.ts`, `clients.ts`, `connect.ts`, `server.ts`, `backup.ts`; `apps/cli/src/doctor/checks.ts`, `clients.ts` | the service, the tunnel text, the checks, the words |
| `apps/web/src/pages/`: `settings.tsx`, `secrets.tsx`, `clients.tsx`, `client-import.tsx`, `server-detail.tsx`, `add-server.tsx`, `not-signed-in.tsx`; `apps/web/src/components/`: `backup.tsx`, `connection-test.tsx`, `server-actions-menu.tsx` | the words, Claude Desktop, leftover paths |
| `scripts/build-package.mjs`, `pack-package.mjs`, `smoke-install.mjs` | `os`, both sentinels, the Linux layout |
| `scripts/linux-try.sh`, `.gitattributes` | new: see "Tests on two systems"; `*.sh text eol=lf` |
| `test/setup.ts`, `test/safety.test.ts`, `test/package.test.ts`, `test/helpers/temp-home.ts`, `test/helpers/clients.ts` | the forbidden places of each system |
| New tests, and tests with new cases | listed under "Test cases" |
| `README.md`, `CLAUDE.md`, `docs/system-map.md`, `docs/testing.md`, system reviews 01, 02, 08, 09 and 10, `docs/triage.md`, `docs/README.md`, `docs/handover.md`, this folder's `build.md` | what was built; the safety rules for Linux |

No migration and no new dependency.

```ts
// platform/types.ts (what is new or changed; every other member stays)
interface Platform {
  readonly system: 'windows' | 'linux';
  /** The secrets of one data directory. On Windows every directory has the same ones. */
  secretsFor(dataDir: string): SecretStore;          // replaces `secrets`
  autostartAction(launch: AutostartLaunch): AutostartAction;
  describeAutostart(action: AutostartAction): Pick<AutostartStatus, 'command' | 'arguments' | 'paths'>;
  /** Absent on Windows, where the logon task only starts MCPier once. */
  service?: ServiceControl;
  findCommand(command: string, env: NodeJS.ProcessEnv, cwd: string): string | undefined;
  findAllCommands(command: string, env: NodeJS.ProcessEnv): string[];
  childEnv(base: NodeJS.ProcessEnv, extraPath: readonly string[], serverEnv: Record<string, string>): NodeJS.ProcessEnv;
  samePath(a: string, b: string): boolean;
  /** `path` is `parent` or below it; both are resolved first. */
  isInside(path: string, parent: string): boolean;
  clientFolders(env: NodeJS.ProcessEnv): ClientFolders | undefined;
  clientLocations(folders: ClientFolders): ClientLocation[];
  /** The real folders, which the test guard forbids. */
  realClientFolders(env: NodeJS.ProcessEnv): ClientFolders[];
  /** Whether a browser can be opened for the person at the terminal. */
  hasBrowser(env: NodeJS.ProcessEnv): boolean;
}
interface ProcessControl {
  /** Stops what a server's launcher left running after it ended. Nothing to do on Windows. */
  stopLeftovers(pid: number): Promise<void>;
}
interface FileSecurity {
  /** Restricts the data directory again at every start when it is open to others (Linux). */
  readonly checkEveryStart: boolean;
  /** Writes a whole file through a temporary one beside it. */
  replaceFile(path: string, bytes: Buffer): void;
}
interface AutostartAction {
  command: string;
  /** For people to read. Windows: the task's command line. Linux: the arguments, quoted for a shell. */
  arguments: string;
  /** Linux: the arguments themselves, and the unit's `Environment=` lines. */
  args?: string[];
  env?: Record<string, string>;
  workingDirectory?: string;
}
interface AutostartControl {
  /** "MCPier" on Windows, "mcpier" on Linux. */
  readonly defaultName: string;
}
interface ServiceControl {
  /** Undefined: not installed. Throws `ServiceUnavailableError` with `why: 'no-systemd' | 'no-session'`. */
  status(name: string): Promise<ServiceStatus | undefined>;
  start(name: string): Promise<void>;
  stop(name: string): Promise<void>;
  /** Asks systemd to keep the user's services after sign-out. */
  linger(): Promise<{ on: true } | { on: false; command: string }>;
}
interface ServiceStatus {
  home: string;
  port?: number;
  state: 'active' | 'activating' | 'inactive' | 'failed';
  lingering: boolean;
  /** "exit code 1" or "signal 9", from `Result` and `ExecMainStatus`, when the state is failed. */
  lastFailure?: string;
}
// shared/doctor.ts: AutostartStatus gains
//   service?: Pick<ServiceStatus, 'state' | 'lingering' | 'lastFailure'>
```

`AutostartLaunch`, `ClientFolders` and `ClientLocation` move to `types.ts` and stay exported where they are today.

### Order of work

1. **The boundary, on Windows only.** Riskiest step for the owner's own system. The Windows code outside Windows' folder moves behind
   the interface, word for word. Every new member is added here: `secretsFor` answers with the one store for every directory, and
   `replaceFile` is today's `writeAtomic`. Exported functions keep their names and signatures. No behaviour changes: the whole
   suite passes on Windows before step 2 begins.
   - *Comparing paths.* `samePath` is the one of `recognise.ts` (case and slashes do not matter) and replaces it, `same` at the end of
     `backup/service.ts` (which still trims slashes first) and the lower-case comparison of the task's path in `doctor/checks.ts`. `isInside`
     replaces `isSameOrInside` in `data-dir.ts` and `clients/targets.ts`.
2. **Processes, files and folders on Linux.**
   - *Servers.* `startAttached` spawns with `detached: true`, so each server leads a session of its own, whose id is its process id.
     `sessions.ts` reads `/proc/<pid>/stat`, from behind the last `)`: every process of that session belongs to the server, whatever its
     parent or process group. A zombie counts as gone, in `isAlive` too.
   - *Is it still ours?* Field 22 of that file, the leader's start in clock ticks, is compared exactly and never as a time of day, which can be
     set. `startAttached` reads it right after the spawn into a map by process id; the guard's `track` reads it itself and sends it to the
     sentinel in place of the time. A leader with other ticks is not ours: nothing is touched. No leader, but members: they are ours, because the
     kernel gives out no id that a session still has.
   - *`stopTree(pid)`.* When `pid` leads its session, every process of that session gets SIGTERM, after 1 s SIGKILL, again until none is left, for at
     most 5 s more, else it throws as today. When it does not (a gateway in the foreground, a test's host), only that process and its
     descendants by parent id, never the session, which can be the user's own shell. A caller without recorded ticks, such as `mcpier stop`, skips
     that check. The servers of a gateway stopped by force are ended by the sentinel.
   - *`stopLeftovers(pid)`* does the same for a session whose leader has ended. Order in the stdio connector: the launcher ends, `stopLeftovers`,
     `untrack`, then `lost` and with it a restart. `close()` waits for all of it, also when the launcher had already ended. When it fails, the log
     says so and the session stays tracked.
   - *MCPier killed.* The sentinel is a detached process on a pipe, as on Windows. When the pipe closes without `clean`, it sends SIGKILL to every
     tracked session until none is left. Source and package both name it `sentinel-linux.js`: the lookup beside the running file would
     find the Windows one in the package.
   - *Files.* 700 for folders, 600 for files, through `chmod`, and read back: some mounts accept it and change nothing. `describeAccess` reads mode and
     owner; `protectedFromInheritance` is always true. `ensureDataDir` restricts an existing data directory that is open to others at every
     start and refuses to start when that fails. It deletes only a folder it has just made.
   - *Data directory.* `MCPIER_HOME`, else `~/.local/share/mcpier`. The home folder is `HOME`, else what the system says.
   - *Commands.* A bare name is looked for in each `PATH` folder; a file counts when it can be executed. Folders that are links to one another count
     once, as `/bin` and `/usr/bin` do. Variable names keep their case. `samePath` compares exactly.
   - *Browser.* There is one when `DISPLAY` or `WAYLAND_DISPLAY` is set, `SSH_CONNECTION` is not, and `xdg-open` is on `PATH`; or when
     `MCPIER_TEST_OPEN_LOG` is set. Only http and https are opened, detached; an exit with an error within 1 s counts as "no browser".
   - `scripts/linux-try.sh` is written here, and from here on the suite runs on Ubuntu too. Until steps 3 and 4, `secretsFor` and `autostart` throw "not
     built yet" on Linux and their tests are skipped by name.
3. **Secrets** (`secret-store.ts`), one store for each data directory.
   - *File* `secrets.json`: `{ format: "mcpier-secrets", version: 1, check, secrets: { <name>: <value> }, internal: { … } }`. `check` and each value are
     `{ iv, tag, data }` in base64url, AES-256-GCM with a new IV each time, bound to its section and name, so that two values cannot be swapped.
     `check` is a fixed text: it tells a wrong key from a damaged value. Names are readable, as they are in `config.json`.
   - *Key:* 32 random bytes as base64url, in `~/.config/mcpier/secret-key` when the data directory's real path is that of `~/.local/share/mcpier`, also when
     `MCPIER_HOME` names it; else in `secret-key` inside the data directory. Its folder is 700, both files 600.
   - *The states.*

     | Key file | `secrets.json` | Then |
     |---|---|---|
     | none | none | an empty store; the first save makes the key, flushed to the disk, then `secrets.json` |
     | valid | none | an empty store; the key is used |
     | damaged | none | reading is empty; saving throws: "The key file <key> is damaged. Delete it: no secrets are stored." |
     | valid, and it fits | there | works |
     | none, damaged or wrong | there | every call throws, nothing is written |

     The last: "The secrets cannot be opened: <reason>. Put the key file <key> back, or delete <file> and set your secrets again (servers with OAuth then
     need signing in again)." A `secrets.json` that is not valid throws the same way.
   - `SecretStoreError` has the API code `secret_store`, status 500 and its message whole. Servers that need a secret show it as their error; others start.
     `OAuthStore` already keeps its records when the store throws.
   - Both files are read at every call, so a key put back works without a restart. Each write replaces the file whole (a temporary file with mode
     600, flushed, renamed), one at a time. Only the gateway writes; `doctor` reads.
   - *Test guard:* `secretsFor` refuses the forbidden data directory and the key in `~/.config/mcpier`. Any other directory works in tests.
   - The longest value stays 1,280 characters, so that a backup fits on both systems. On Linux the message names MCPier in place of Credential
     Manager.
4. **The service** (`service.ts`, `unit-file.ts`).
   - *Unit* `~/.config/systemd/user/mcpier.service`:

     ```ini
     [Unit]
     Description=MCPier
     StartLimitIntervalSec=60
     StartLimitBurst=5
     [Service]
     Type=exec
     ExecStart=:"<node>" "<mcpier.js>" "run-gateway"
     WorkingDirectory=<data directory>
     Environment="PATH=<path>"
     Environment="MCPIER_HOME=<absolute>"
     Environment="MCPIER_PORT=<port>"
     Environment="XDG_CONFIG_HOME=<absolute>"
     KillMode=mixed
     TimeoutStopSec=20
     Restart=on-failure
     RestartSec=2
     OOMPolicy=continue
     [Install]
     WantedBy=default.target
     ```

     The last three `Environment` lines only when the user has set them. `WorkingDirectory` is the folder `mcpier start` uses too.
     `KillMode=mixed` lets MCPier end its servers itself and then kills what is left, those in sessions of their own included.
     `OOMPolicy=continue`: a server that runs out of memory does not end MCPier.
   - *Escaping:* `\`, `"` and `%` in quoted values, `%` alone in `WorkingDirectory`; the `:` keeps `$` as it is. systemd refuses a program or folder with a
     quote, an apostrophe or a backslash in its path, and a value cannot hold a line break: `enable` then says "systemd cannot use the path <path>. Move it to a
     folder without quotes or backslashes." before it changes anything.
   - *`<path>`:* the folder of the running node first, then today's `PATH` without relative entries, repeats, and folders under `/run` or the temporary
     folder: some version managers put a folder there for one terminal only.
   - *Reaching systemd.* `systemctl --user`, by its full path when it is in `/usr/bin`, with `XDG_RUNTIME_DIR=/run/user/<uid>` when that is not set or
     belongs to someone else. No `/run/systemd/system`: `no-systemd`, "systemd is not running here. Use mcpier start --foreground." Neither `systemd/private` nor `bus`
     under `/run/user/<uid>`: `no-session`, "You have no session of your own here (after su or sudo -i, for example). Sign in as <user> over SSH and try again."
   - `enable(name, action)` writes the unit, reloads and enables it; it starts nothing. `disable` stops, disables and removes it and clears its failures. `query`
     and `status` read the unit file and `systemctl show -p ActiveState,Result,ExecMainStatus`, never the output meant for people. A unit they cannot read
     is `unknown`, with the reason. `start` runs `reset-failed` first: after five failures in a minute systemd refuses a manual start too.
   - *Lingering* is `loginctl show-user <uid> -p Linger`; a failure means off. `linger` runs `loginctl --no-ask-password enable-linger`, and when refused answers
     `sudo loginctl enable-linger <user>`.
   - *Names.* `checkServiceName`, as `checkTaskName`: under the test guard only names that start with `MCPierTest-`. The CLI and the gateway use
     `autostart.defaultName`; under the guard `MCPIER_TEST_SERVICE` names another. Under the guard without it, no service is installed as far as `start`, `stop`
     and `status` know, and `enable` refuses.
5. **The CLI.**
   - *`autostart enable`:* refuses npx as today, then checks systemd and the paths. Then: stops the service if it is active, for whatever data directory, and a
     gateway of this one, as `mcpier stop` does; writes the unit; starts it; waits up to 10 s until it answers; asks for lingering. When it does not come up: the
     service is stopped, the former unit is put back or the new one removed, a gateway that ran before is started again, the end of the gateway log is shown, and
     the exit code is 1. When lingering is refused, the `sudo` command and "MCPier stops when you sign out until then."; the exit code is 0.
   - *`status`, `disable`:* as the spec says; `disable` ends with "To stop keeping your services after sign-out: loginctl disable-linger" only when lingering is on.
   - *`start`, and everything that starts MCPier* (`ensureGatewayRunning`, so the stdio bridge too): with a service whose data directory is this one,
     `service.start` instead of a process of its own. It waits for the port in the unit, else `settings.port`; whoever serves this data directory is the one that
     was started. The state `failed`, or no answer in 10 s: `service.stop`, or systemd would go on trying, then today's error; the unit stays enabled.
     Another port asked for with `--port` or `MCPIER_PORT` is refused: "The service uses port <n>. To change it: MCPIER_PORT=<m> mcpier autostart enable". Without systemd or
     a session it starts as on Windows.
   - *`stop`:* the shutdown request ends MCPier with code 0, which systemd does not restart. When it does not end in time and the active service is for this data
     directory, `service.stop` instead of `stopTree`, or systemd would start it again.
   - *No browser* (`start` in a terminal, `open`, `auth login`):

     ```text
     There is no browser here. On your own computer, open a tunnel first:
       ssh -L 47800:127.0.0.1:47800 shah@203.0.113.7
     (Use the address you sign in to this server with, if it is another one.)
     Then open this link there within 60 seconds (for a new one: mcpier open):
       http://127.0.0.1:47800/…
     ```

     The server's address and, unless it is 22, `-p <port>` are the third and fourth fields of `SSH_CONNECTION`, else the host name; the user is the one MCPier runs
     as. `auth login` says "10 minutes" and `mcpier auth login <server>`. `--print-url` prints what it prints today; without a browser the tunnel lines come on
     standard error too.
   - *Root:* the spec's sentence at `start`, in `doctor` and in the gateway log. Nothing is refused.
   - *Doctor on Linux:* `secret-store` in place of `credential-manager`; `secret-key` (as the table of states: the first two pass; 600); `service` in place of `autostart`
     (paths exist, this MCPier, running, last failure, `npx` found on the unit's `PATH`); `linger`; `root`; permissions with `chmod 700` and `chmod 600` as fixes;
     client checks for the Linux files, none for Claude Desktop.
6. **Clients, restore and words.**
   - *Folders.* `ClientFolders` keeps its three names: `profile` is the home folder, `appData` is `XDG_CONFIG_HOME`, else `~/.config`, `localAppData` is `~/.local/share`. The
     files: `~/.claude.json`, `~/.codex/config.toml`, `~/.cursor/mcp.json`, `<appData>/Code/User/mcp.json`. Under `MCPIER_TEST_CLIENT_ROOT` they are that folder and its
     `.config` and `.local/share`, whatever `XDG_CONFIG_HOME` says.
   - *Test guard.* `realClientFolders` answers with the folders three levels above the forbidden data directory, once with `~/.config` and once with `XDG_CONFIG_HOME`
     when set. The copy in `doctor/checks.ts` goes. The guard checks a link's target too.
   - *Claude Desktop* has no location. Its `ClientStatus` is `found: false`, `file: ''`, `otherFiles: []`, `fileExists: false`, `format: 'json'`, `state: 'not_found'`, no entries or
     servers, `restart: ''`, `unavailable: "Claude Desktop is not available on Linux."`. The card shows that sentence without buttons. Apply, Import, their plans,
     and `mcpier connect claude-desktop` answer with it (`ClientError`, `not_found`; exit code 1). `connect` without a client and Manual setup leave it out.
   - *`replaceFile` on Linux:* a symbolic link is followed and its target replaced; one whose target does not exist is refused by name. The temporary file is made
     with 600, then gets the old file's mode; a new file keeps 600. Otherwise a private `~/.claude.json`, which holds sign-ins, would become readable for every
     user, and a linked dotfile would be cut off from its repository. A new file has Linux line ends.
   - *Restore.* `BackupServiceOptions` gets `system`. `movePath` from a Windows folder to a Linux one turns the rest of that path's backslashes into slashes.
     `BackupPreviewServer.foreignPaths` and `BackupPreview.foreignSettingsPaths`, both `{ field, value }[]`, name the command, arguments (also after `--flag=`), working folder and
     extra PATH entries that are still Windows paths on Linux: they start with a drive letter and either slash, `\\`, `.\`, `..\` or `%NAME%\`. The CLI and the
     dashboard show them as "Still a Windows path: <value>". They do not stop the restore.
   - *Words* (`shared/src/system.ts`): "Credential Manager" or "the secret store"; "logon task" or "service"; "Start with Windows" or "Start with this machine"; "node.exe" or
     "node"; "an .exe" or "a program". The dashboard reads `StatusResponse.system`. Every Windows sentence stays as it is, with one exception: the page for a browser that is not
     signed in cannot ask which system it is, so on both it says "MCPier prints or opens a sign-in link" and "or let it start by itself: `mcpier autostart enable`".
7. **The package.** `os: ["win32", "linux"]`; `lib/sentinel.js` and `lib/sentinel-linux.js`; description and keywords; `README.md`. The smoke install on Linux: files in
   `<prefix>/lib/node_modules` and `<prefix>/bin`, no `.cmd`; the npx folder with slashes; the real directory of this system as the forbidden one; step 4 (Edge) skipped by
   name; and one step more: MCPier is killed with SIGKILL and no server is left.
8. **Documents and `build.md`,** then the full checks on both systems, the walks, and the project's `verifier` and `reviewer` agents (`.claude/agents`).

Each step ends with the type check, lint and the whole `node` project passing on Windows, from step 2 on Ubuntu too; steps that touch the dashboard also with its tests.

### Tests on two systems

Tried on 2026-12-27: the suite of `development`, with a rough Linux stand-in of 40 lines, on Ubuntu 24.04 and Node 24.24. 1,610 of 1,671 tests passed, 42 were
skipped, 19 failed, in under six minutes; SQLite and the code sandbox work. The 19:

- *Test the Windows side,* so they run on Windows only, by name: `autostart.test.ts` in core (3) and CLI (2 of 3), `data-dir.test.ts` (2), the Windows half of
  `install-modes.test.ts` (1).
- *Assume Windows without need,* so they are written for both: `safety.test.ts` (3), `data-dir.test.ts` (1), `platform.test.ts` (1), `connectors.test.ts` (2),
  `commands.test.ts` (1), `doctor.test.ts` (1), `install-modes.test.ts` (1), `autostart.test.ts` of the CLI (1). `package.test.ts` could not start (5 of the skipped): it
  looks for npm where Windows has it.
- *Skipped for want of a Linux side:* the process and orphan tests get one each. The end-to-end test stays on Windows, where Edge is.

**`scripts/linux-try.sh <distribution> suite|smoke`** copies the working tree, uncommitted work included and ignored files not, into a new folder under `/var/tmp` of that WSL
distribution: `git add -A` into a temporary index, `git write-tree`, `git -c core.autocrlf=false archive`, so files have Linux line ends and the repository's own index is untouched.
There it runs `pnpm install --frozen-lockfile` and `pnpm build`, then the `node` project (`suite`) or `pnpm package:pack` and the smoke install (`smoke`), and removes the folder.
Node 24 must be there; its folder is given in `NODE_DIR`. The owner's own Ubuntu is used for `suite` only.

**Clean systems for AC-1 and AC-5:** throwaway WSL distributions `MCPierTest-2604`, `MCPierTest-2404` and `MCPierTest-debian12`, from the root file systems that Ubuntu and Debian publish,
imported with `wsl --import`, systemd turned on in `/etc/wsl.conf`, Node 24 unpacked from nodejs.org, a user `mcpiertest`, no compiler; `wsl --unregister` at the end. The owner is
asked before anything is downloaded, with source and size.

### Test cases

| File | Cases |
|---|---|
| new `packages/core/test/linux-processes.test.ts` | a tree with a launcher that ended, a child in its own group, one that ignores SIGTERM; other ticks: untouched; a process that leads no session: its descendants end, the caller's session lives; a name with spaces and `)`; a zombie is gone; `close()` waits for leftovers; `lost` comes after them |
| new `packages/core/test/linux-files.test.ts` | modes of a new data directory; an open one is restricted; one that cannot be: refused and not deleted; `replaceFile`: mode kept, link followed, dangling link refused, the temporary file never open to others |
| new `packages/core/test/linux-secrets.test.ts` | each row of the states; two values swapped; a value damaged; a crash between key and file; a key put back without a restart; the default directory named by `MCPIER_HOME` and through a link; the value in no file; the guard; the API's message whole |
| new `packages/core/test/linux-service.test.ts` | the unit's exact text, with a space, `%`, `$` and an accent; quote, apostrophe, backslash, line break refused; `PATH` cleaned; no systemd, no session; `reset-failed` before `start`; an unreadable unit; lingering on, off, refused; the guard; on a system with systemd a real `MCPierTest-` unit started, killed, stopped and removed |
| new `apps/cli/test/service-commands.test.ts` | `enable` with a gateway running, with the service on another directory, failing and rolled back; `start` through the service, failing, with another port; `stop` that does not end, for this and for another directory; the bridge; a temporary `MCPIER_HOME` never starts the real service |
| new `apps/cli/test/tunnel.test.ts` | the text for `start`, `open`, `auth login`; with and without `SSH_CONNECTION`; another SSH port; `--print-url`; a browser that fails |
| `connectors.test.ts`, `orphans.test.ts`, `gateway-orphans.test.ts` | the Linux side; MCPier killed while leftovers are being stopped |
| `client-service.test.ts`, `backup.test.ts`, `backup-commands.test.ts`, `oauth-store.test.ts`, `doctor.test.ts`, `install-modes.test.ts` | Apply and Undo with mode and link; Claude Desktop not available; a new `config.toml`; each form of a Windows path; records kept without a key; each new check; `/bin` and `/usr/bin` |
| `safety.test.ts` | real data directory, key, each client file (with `XDG_CONFIG_HOME`, through a link) and service refused |
| `apps/web/test/`: `backup`, `clients`, `pages`, `secrets`, `settings-autostart` `.test.tsx` | the words on both systems; leftover paths; the unavailable card; the sign-in page |

Linux tests that need `/proc` or systemd run on Linux only, by name; those of texts and states run on both.

### Risks

- **A change on Windows by accident:** step 1 alone moves Windows code and is finished first. Later steps edit files both systems share, so the suite runs on Windows after
  each. AC-9.
- **Killing a process that is not ours:** only by session, with the ticks checked, and never a session the given process does not lead.
- **A lost key loses the secrets:** by design; `doctor`, `autostart enable` and the README say to back up both files.
- **systemd differs by version:** 252 on Debian 12, 255 on Ubuntu 24.04, newer on 26.04. Only settings that all of them know are used; each is tried in AC-1's systems.
- **The one check that needs the VPS:** a real restart there (AC-5), by the owner.
- **WSL is not a VPS:** no sign-in through SSH, another kernel. The tunnel is walked with an SSH server inside a throwaway distribution.

### Tried on 2026-12-27

On Ubuntu 24.04 in WSL, in a temporary folder and with units under `/run`, all removed since:

- A process like MCPier was killed with SIGKILL after its launcher had ended and left three processes behind: an ordinary one, one in a process group of its own, one that
  ignores SIGTERM. All were gone 21 ms later.
- With node itself in a folder with a space, `%h`, `$HOME` and an accent in its name, a unit with `:` started and every value arrived exactly; with `$$` in its place it did not
  start. A quote, an apostrophe or a backslash in the path: systemd refused the unit.
- After SIGKILL the unit had restarted within 3 s with none of the old processes left, one in a session of its own included. After a stop, and after an exit with
  code 0, it stayed stopped.
- After five failed starts a manual start was refused, until `reset-failed`. `systemctl --user` worked without the `bus` socket. `loginctl show-user` failed for a user who was
  neither signed in nor lingering.
- Ubuntu's rules let a user turn on lingering without a password.

### Proof

| Criterion | Shown by |
|---|---|
| AC-1 | `linux-try.sh <distribution> smoke` on the three throwaway systems |
| AC-2 | `linux-try.sh <distribution> suite` on Ubuntu 24.04; the skipped tests listed in `build.md` |
| AC-3 | `linux-secrets.test.ts`, `linux-files.test.ts` |
| AC-4 | `linux-secrets.test.ts`, `oauth-store.test.ts` |
| AC-5 | `service-commands.test.ts`; walk on `MCPierTest-2604`: `wsl --terminate`, then `wsl -u root` finds MCPier answering while `loginctl list-sessions` shows no session of `mcpiertest`; the owner restarts the VPS once |
| AC-6 | `linux-processes.test.ts`, `orphans.test.ts`, `gateway-orphans.test.ts`; the smoke install's last step; walk with the service |
| AC-7 | `backup.test.ts`, `backup-commands.test.ts`, `backup.test.tsx`; walk with a backup made on Windows |
| AC-8 | `client-service.test.ts`: bytes, mode and link before, after Apply and after Undo |
| AC-9 | `pnpm test` on Windows, compared by name with `development` |
| AC-10 | `safety.test.ts`, `service-commands.test.ts` |
| AC-11 | `tunnel.test.ts`; walk through `ssh -L` into a throwaway distribution, with the OAuth fixture |

Commands: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `bash scripts/linux-try.sh <distribution> suite|smoke`, `pnpm package:pack`,
`node scripts/smoke-install.mjs`, `node scripts/check-docs.mjs`.

Walk on `MCPierTest-2604`, as `mcpiertest`: install the package; `start`, `status`, a stdio and an HTTP fixture, a secret, `stop`; `autostart enable` with a gateway running; restart the
distribution; kill MCPier; the dashboard and one OAuth sign-in through the tunnel; restore a Windows backup; Apply and Undo for Claude Code on a stand-in file; the key removed
and put back; `autostart disable`; uninstall.

### Rejected alternatives

- **Process groups instead of sessions:** a shell with job control gives its children groups of their own; one of the trial's processes had one.
- **A cgroup of its own for each server without the service:** needs systemd, which is not always there.
- **`setsid` and `pkill` from the shell:** two more programs to find, and nothing to check a reused id with.
- **`Restart=always`:** `mcpier stop` would not stop it.
- **One key for all data directories:** a test or a second MCPier would share the real one.
- **Telling a browser that is not signed in which system this is:** a public answer for one sentence.
- **A second package for Linux:** two releases for one program.

## Decided while building

- **Ending a tree takes the descendants of a session too,** those with a session of their own included, as long as their parent lives.
  The sentinel is left out: it must outlive the gateway it cleans up after.
- **Four more members** of the interface: `ServiceControl.prepare` (throws before anything is changed), `SecretStore.files` (what to back
  up, for `doctor` and `autostart enable`), `SystemRules` (the part of `Platform` that touches nothing, which the fake shares) and
  `platform/test-guard.ts` for the guard's variables, which would otherwise make a cycle of imports.
- **Doctor has two checks more:** `service-state` and `service-path`, split from `service`.
- **A missing command on Windows never sends `exit`:** cross-spawn turns it into an error. Waiting for leftovers counts that as ended.
  Found by an existing test.
- **The package builder** takes code that two of its entries share for a dependency; it now knows its own files.
- **`linux-try.sh`** drops the Windows folders WSL adds to `PATH`, gets pnpm through corepack, and keeps its folder with `KEEP=<name>`.
- **`autostart status`** also says how the service is doing and whether it starts without a sign-in.
- **Tests under root:** Ubuntu in WSL signs in as root, so the test helper takes the root warning out of the output of the CLI.
- **`ServiceControl.prepare`** asks systemd a real question and answers with an `undo`, which puts back what was installed. A socket can be there
  without anybody behind it, and `enable` had stopped MCPier by the time it found out (review).
- **`enable` stops the service before the gateway,** whatever its data directory: it may hold the port.
- **An `xdg-open` that fails** gives the link and the tunnel, as without a browser. On Windows a failure stays an error.
- **A damaged key with nothing stored** fails in `doctor`; the plan had said the first two states pass, and this is the third.
- **Another port asked for while the service runs** is no error: `start` says that it runs, and how to change the port. A bridge with an old port
  in its entry would otherwise stop working.
- **The messages about the key say "and restart MCPier"**, for the servers that failed meanwhile.
- **Only the installed Ubuntu 24.04 is used** (owner, 2026-12-27: "i just want you to test on the installed WSL"). No clean system is downloaded, so AC-1
  is shown on Ubuntu 24.04 only, with the package installed into a temporary folder, and the restart of AC-5 is left for the owner's VPS.

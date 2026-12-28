# System map

_2026-12-10. The profile of the product, its parts, its data, how it runs locally, how it is tested and how it
deploys. Statements are from the code unless marked otherwise. Correct this file when it is wrong; it is read
before everything else._

## Profile

| | |
|---|---|
| What | MCPier: a local MCP gateway for Windows and Linux. Every MCP client connects to one endpoint (`http://127.0.0.1:47800/mcp` or the `mcpier stdio` bridge); MCPier runs the user's stdio and remote MCP servers behind it and exposes a few meta-tools. Managed from a localhost web dashboard and the `mcpier` CLI. |
| Platforms | Windows 10/11, and Linux with glibc (checked on Ubuntu 24.04; change 031), Node.js 24 (`engines: >=24 <25`). npm package `mcpier-gateway` 2.0.0, command `mcpier`; `os: win32, linux`, `cpu: x64, arm64` (`scripts/build-package.mjs`). |
| People | One kind of user: the person on whose Windows account it runs. Callers are MCP clients (Claude Code, Claude Desktop, Codex, Cursor, VS Code, any other), the dashboard (browser sessions) and the CLI (admin token). |
| Money | None. |
| Data | All on the user's machine under `%LOCALAPPDATA%\MCPier\` (or `MCPIER_HOME`): server config, call log with tool arguments and results (redacted, optional, 30-day retention by default), OAuth tokens (encrypted), secrets in Windows Credential Manager, backups of client config files. Nothing is sent to MCPier's author. Export: `mcpier backup`. Deletion: Clear log, retention, removing servers and secrets. |
| Production | The product has no server: it is released as the npm package `mcpier-gateway` and runs on each user's own machine. The website <https://mcpier.mrunal.tech> is on the owner's server, which other sites share. |
| Team | Solo: the owner is also the only engineer and the reviewer, and publishes to npm by hand (owner, 2026-12-10). |

### This machine

Windows 10 Home 10.0.19045, Node 24.21.0, pnpm 12.9.1, Git Bash and PowerShell, Microsoft Edge (used by the
end-to-end test through `playwright-core`). EGM plugin 0.2.0 installed. Docker is not used (SPEC.md 12.1).

### What only the owner can run

- `npm publish` of `mcpier-gateway` (the scripts only pack: `scripts/pack-package.mjs`).
- GitHub repository settings (branch protection, merges to `main`).
- Sign-ins to real OAuth servers (Notion, Atlassian, Canva…) and real client apps for acceptance passes.

## The parts

pnpm workspace (`pnpm-workspace.yaml`: `packages/*`, `apps/*`), TypeScript 6 strict.

| Part | Folder | What it does |
|---|---|---|
| Gateway (core) | `packages/core` | The one Node process: MCP endpoint `/mcp` and `/mcp/p/<profile>`, meta-tools, upstream manager (stdio and Streamable HTTP connectors), OAuth, secrets, call log (SQLite), code-mode sandbox (QuickJS), approvals, firewall, clients, registry, backup, icons, update check, admin API under `/api` with SSE events (Hono on `@hono/node-server`). Windows-only code in `src/platform/windows`. |
| Shared | `packages/shared` | zod schemas and types for config, API and errors, shared by core, CLI and web. |
| CLI | `apps/cli` | `mcpier` command (commander): starts the gateway (the CLI build is also the gateway entry), the stdio bridge, and thin admin-API commands; `doctor`. |
| Dashboard | `apps/web` | React 19 + Vite 8 + React Router + TanStack Query + Tailwind 4 + shadcn/Radix + Motion. Built into `apps/web/dist` and served by the gateway under a strict CSP. |
| Website | `apps/site` | The landing page, documentation and changelog: Astro 7, built into plain HTML files, no server code. Separate from the gateway and the npm package. |
| Test fixtures | `packages/test-fixtures` | Fake MCP servers (stdio, stateless HTTP, legacy HTTP, OAuth, cards, skills), a fake MCP registry, icon host and GitHub. |
| Root tests | `test/` | Shared helpers (temp home, ports, gateway, CLI), package and safety tests, the Edge end-to-end test. |
| Packaging | `scripts/` | `build-package.mjs` (rolldown bundle into `dist/package`), `pack-package.mjs` (`npm pack` into `dist/`), `smoke-install.mjs`, `clean.mjs`. |

## The data

- **`config.json`** in the data directory: servers, settings, per-tool flags, profiles; validated by the shared zod
  schema; reloaded live when edited by hand. Secrets appear only as `secret:<name>` references.
- **`mcpier.db`** (better-sqlite3, WAL): tables `calls`, `searches`, `call_images`, `tool_cache`, `seen_lists`,
  `seen_versions`, `skill_cache`, `skill_findings`, `schema_version`. Forward-only migrations in `packages/core/src/store/database.ts`, currently 9 (7: images
  of calls; 8: the tool versions the owner has seen; 9: skills of servers). A damaged file is renamed `mcpier.db.corrupt-<time>` and recreated.
- **Other files** in the data directory: `admin-token`, `state-key`, `sessions.json`, `oauth\<server>.json`
  (encrypted), `icons\`, `logs\`, `backups\clients\`, `client-changes.json`, `registry-check.json`,
  `update-check.json`, `gateway.pid` (SPEC.md 3.3 lists each).
- **Secrets:** Windows Credential Manager, service `MCPier/` (`packages/core/src/platform/windows/secret-store.ts`); on
  Linux `secrets.json` in the data directory, encrypted, with its key in `~/.config/mcpier/secret-key`
  (`platform/linux/secret-store.ts`).
- **Data directory:** `MCPIER_HOME`, else `%LOCALAPPDATA%\MCPier` (`packages/core/src/platform/windows/index.ts`) or
  `~/.local/share/mcpier` (`platform/linux/folders.ts`).

## Integrations

| Service | Used for | Real locally? | What it receives |
|---|---|---|---|
| npm registry (`https://registry.npmjs.org/mcpier-gateway`) | Daily update check (`packages/core/src/update.ts`) | Yes, from a real gateway; never under the test guard | A plain GET with `user-agent: MCPier/<version>` |
| Official MCP registry (`https://registry.modelcontextprotocol.io/v0.1`) | Search, details, prefill, daily version check of registry servers (`packages/core/src/registry/client.ts`) | Yes; tests use `MCPIER_TEST_REGISTRY_URL` (a fixture) | Search text, server names |
| GitHub (`https://api.github.com`, `https://raw.githubusercontent.com`) | Skills the owner adds from an address, and the daily look for newer versions of them (`packages/core/src/skills/github.ts`) | Yes; tests use `MCPIER_TEST_GITHUB_URL` (a fixture) | The repository's name and path; no account |
| Server websites / icon hosts | Server logos (`packages/core/src/icons/`) | Yes | Plain GETs without credentials |
| The user's MCP servers (stdio processes, remote HTTP, OAuth authorization servers) | What the gateway exists for | Yes: any server added is real | Tool calls and their arguments; OAuth flows |
| Windows Credential Manager | Secrets and the OAuth store key | Yes; the owner allows it in tests (2026-12-10) | Secret values |
| systemd (Linux) | `mcpier autostart`: the user service `mcpier`, and lingering | Yes; tests only `MCPierTest-…` services | Unit file |
| Windows Task Scheduler | `mcpier autostart` logon task | Yes; tests only `MCPierTest-…` tasks | Task definition |
| Client config files (Claude Desktop, Cursor, VS Code, Codex, Claude Code) | Apply / Import / Undo / Restore | Yes; refused under the test guard, tests use `MCPIER_TEST_CLIENT_ROOT` | MCPier's entry |

## How it runs locally

### Once

```
pnpm install
pnpm build
```

### Each time

Use a separate data directory and port: the owner's real gateway runs on 47800 with `%LOCALAPPDATA%\MCPier`, and
this session's own MCP tools go through it. `.dev-home/` (git-ignored) is the development data directory used in
earlier sprints; a fresh temporary folder works too. Git Bash:

```
pnpm build
export MCPIER_HOME=<temp folder or $PWD/.dev-home> MCPIER_PORT=47801
node apps/cli/dist/mcpier.js start --no-open    # MCPier started (pid …). Dashboard: http://127.0.0.1:47801/
node apps/cli/dist/mcpier.js status             # MCPier is running. … Install: repo …
curl -s http://127.0.0.1:47801/healthz          # {"service":"mcpier","version":"2.0.0","status":"ok"}
node apps/cli/dist/mcpier.js open --print-url   # one-time sign-in link for the dashboard
node apps/cli/dist/mcpier.js stop
```

Run on 2026-12-10 with a fresh temporary home: start, status and `/healthz` as shown.

### Local test data

No seed. Walks follow [testing.md](testing.md): a temporary data directory, the stdio fixture, `mcpiertest-…`
secrets. Tests build their own temporary homes (`test/helpers/temp-home.ts`) and run the fixture servers from
`packages/test-fixtures`. Test-only names start with `MCPierTest-` (Credential Manager, logon task). For hands-on
walks, `.dev-home/` holds a working config; clean up by stopping the gateway and removing what the walk added.

## How it is tested

| Check | Command | State (2026-12-10) |
|---|---|---|
| Install | `pnpm install --frozen-lockfile` | Passes |
| Type check | `pnpm typecheck` | Passes, no output beyond the script lines |
| Unit and integration tests | `pnpm test` (builds, then `vitest run`; projects `node` and `web`) | 1615 passed, 4 failed, 5 skipped on 2026-12-11; the 4 are timing failures under the full suite's load that pass alone (TR-016); TR-003 (`listen EACCES`) sometimes |
| Tests without build | `pnpm test:only` | Not run separately |
| End-to-end tests | Part of `pnpm test`: `test/e2e/dashboard.test.ts` drives installed Edge | Passes (18 passed, 1 skipped, 2026-12-11) |
| Lint | `pnpm lint` | Passes (2026-12-11; the kit's scripts are not linted, TR-004) |
| Format | `pnpm format:check` | Passes (2026-12-11; `endOfLine: auto`, the kit's files left out, TR-005) |
| Package | `pnpm package:pack` | Not run in this session |
| Hands-on | By checklist, see [testing.md](testing.md) | Smoke checklist: 16 of 16 pass ([run](runs/2026-12-10-smoke.md)), 2 YOU rows open |

## How it deploys

- **Trigger:** the owner decides on a release.
- **Steps:** `pnpm audit --prod` (what it finds under `packages__core` reaches users), bump versions, `pnpm package:pack` (builds `dist/package` and `dist/mcpier-gateway-<version>.tgz`),
  `node scripts/smoke-install.mjs` [code, not run here], then the owner runs `npm publish` by hand.
- **Who:** the owner only. Claude prepares the release and stops.
- **Check from outside:** `npm view mcpier-gateway version`, then `npm install -g mcpier-gateway` and
  `mcpier --version`.
- **Rollback:** not written down and never practised (see "What is missing").

**The website** goes another way: a merge to `main` that touches it runs `.github/workflows/site.yml`, which builds, checks and
tests it and puts the files into the branch `site-live`. A program on the server looks there every five minutes and switches
to a new state in one step. Way back: revert the merge, or `sudo mcpier-site back` on the server. Details:
[apps/site/server/README.md](../apps/site/server/README.md). After each npm release the website gets a pull request of its
own (CLAUDE.md, Safety).

## Risk areas

- Client config writes (`packages/core/src/clients/`): edits files of other applications; a mistake breaks the
  user's clients. Backups and read-back exist; the test guard refuses real locations.
- Secrets and redaction (`packages/core/src/secrets/`, call log bodies, logs): a leak puts tokens on disk.
- OAuth (`packages/core/src/oauth/service.ts`, 1465 lines): token storage, refresh and step-up.
- Code-mode sandbox (`packages/core/src/code/`): runs model-written scripts.
- Local endpoint protection (Host/Origin checks, admin token, sessions; `packages/core/test/security-review.test.ts`).
- SQLite migrations: forward-only, run at start on every user's database.
- Releases reach every user who updates; there is no staged rollout.

## What is missing

- **A steady test run:** a few tests time out under the full suite's load (TR-016), and two CLI tests sometimes
  cannot bind a port (TR-003).
- **CI for the gateway:** the only workflow is the website's; nothing runs the gateway's checks on a pull request (T-001).
- **Release rollback:** no written procedure (`npm deprecate`, or publishing a fixed patch) and never practised.
- **A seed for hands-on walks:** `.dev-home/` is hand-made and not reproducible.
- **SPEC.md is behind the code:** SPEC.md is the statement of intent (owner, 2026-12-10), but features merged
  after 2.0.0 (approvals, firewall, chat sign-in, cards, accounts, backup) are only in README.md; it still says
  "No approval prompts" (TR-006, T-004).

## Questions

None open. Answered 2026-12-10: SPEC.md stays the statement of intent; `main` is not protected and does not
need to be (pull requests are still the rule in CLAUDE.md).

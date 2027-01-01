# MCPier

A local MCP gateway for Windows and Linux: every MCP client connects to one endpoint, MCPier runs the user's MCP servers behind
it, and the user manages them from a localhost dashboard or the `mcpier` CLI. Published as the npm package
`mcpier-gateway`. A pnpm workspace in TypeScript:

- `packages/core`: the gateway process (Hono, MCP SDK v2, better-sqlite3, QuickJS); code of one system in `src/platform/windows` and `src/platform/linux`.
- `packages/shared`: zod schemas and types shared by every part.
- `apps/cli`: the `mcpier` CLI and stdio bridge (commander).
- `apps/web`: the dashboard (React 19, Vite, TanStack Query, Tailwind, shadcn/Radix).
- `packages/test-fixtures`: fake MCP servers, registry and icon host for tests.
- `apps/site`: the website <https://mcpier.mrunal.tech> (Astro, plain HTML files). Nothing of it is in the gateway or the npm package.

Start with [docs/system-map.md](docs/system-map.md), then [docs/handover.md](docs/handover.md) for where the work
stopped. How work moves and every document's format: [SDLC-GUIDE.md](SDLC-GUIDE.md). `README.md` describes the
features for users; `SPEC.md` (local only, git-ignored) is the statement of intent (owner, 2026-12-10), written up
to 2.0.0: later features are in README.md and the system reviews only.

## Commands

Run from the repository root, in Git Bash or PowerShell. Each exits non-zero on failure.

| Check | Command | Healthy output |
|---|---|---|
| Install | `pnpm install --frozen-lockfile` | `Done in …` |
| **Quick check** (changed modules; while building) | `node scripts/check.mjs` | `PASSED (quick)` |
| **Full check** (everything on this system; once, in the background, when the code is finished) | `node scripts/check.mjs --full` | `PASSED (full)`, about 10 minutes |
| Build | `pnpm build` | no errors |
| Type check | `pnpm typecheck` | only the script lines, no errors |
| Lint | `pnpm lint` | no output after `eslint .` |
| Format | `pnpm format:check` | `All matched files use Prettier code style!` |
| Unit, integration and end-to-end tests | `pnpm test` (builds first; `pnpm test:only` skips the build) | `Tests  … passed` with no failures, about 5.5 min (sometimes fail under load: TR-003, TR-016) |
| Tests on Linux, from Windows | `NODE_DIR=<folder of node> bash scripts/linux-try.sh <WSL distribution> suite` (`smoke` for the package, `update` for updating it) | as the tests; about 7 min |
| Run locally | `MCPIER_HOME=<temp> MCPIER_PORT=47801 node apps/cli/dist/mcpier.js start --no-open` | `MCPier started (pid …)` |
| Package | `pnpm package:pack` | `dist/mcpier-gateway-<version>.tgz` |
| Updating itself, with real npm | `pnpm package:build`, then `node scripts/smoke-update.mjs` | `The update works.`, about 3 min |
| Docs check | `node scripts/check-docs.mjs` | `docs: no findings` |
| Website: build, check, test | `pnpm site:build`, `pnpm site:check` (asks npm for the versions), `pnpm site:test` | `… page(s) built`, `0 problems`, `fail 0` |

## Conventions

- One schema in `packages/shared` per area, used by core, CLI and web (example: `packages/shared/src/profiles.ts`).
- A new admin API area is a `*-routes.ts` file in `packages/core/src/gateway/` registered in `app.ts` (`registerProfileRoutes`) (example:
  `packages/core/src/gateway/profile-routes.ts`), with its API test in `packages/core/test/` (example:
  `profiles-api.test.ts`). Every `/api` route needs the token or a session; a new public route must be added to
  the reviewed list in `packages/core/test/security-review.test.ts`.
- A CLI command is a file in `apps/cli/src/commands/` registered in `apps/cli/src/mcpier.ts` (example:
  `apps/cli/src/commands/profile.ts`); list commands take `--json`. The CLI talks to the gateway's admin API.
- A dashboard page is a file in `apps/web/src/pages/` routed in `apps/web/src/App.tsx` (example:
  `apps/web/src/pages/profiles.tsx`), its test in `apps/web/test/` (example: `profiles.test.tsx`). No inline
  scripts or styles: the CSP forbids them.
- What differs between Windows and Linux lives in `packages/core/src/platform/windows` and `platform/linux`, behind the
  interface in `packages/core/src/platform/types.ts`; tests use `platform/fake`. Sentences that differ take their words
  from `packages/shared/src/system.ts`. A test of one system is skipped by name on the other.
- Tests use a temporary `MCPIER_HOME` and a random port (`test/helpers/temp-home.ts`, `test/helpers/ports.ts`)
  and the fixtures in `packages/test-fixtures`. New SQLite columns are a new migration at the end of
  `packages/core/src/store/database.ts`, never an edit to an old one.
- TypeScript strict; no `any` without a comment saying why.
- Branches `feature/…`, `fix/…`, `hotfix/…`, `chore/…` from `development`; Conventional Commits with the triage ID.
- **`development` first, then `main`** (owner, 2026-12-28). Every change is merged into `development` and tested there,
  together with what is already on it. Only when it looks good there does it go to `main`, by a pull request: from
  `development`, or from that one branch. Nothing reaches `main` without both.
- **Standing go-ahead:** commit and push a task's own branch, and open its pull request into `development`, without
  asking. Ask before every merge, every pull request to `main` and every release. Never push to `development` or
  `main`, force-push, or tag without the owner's word.
- One pull request into `development` per change, its records included. No separate pull request for a part or for the
  records. Its number is the one the triage line names.

## The cycle

1. Every task gets a line in `docs/triage.md` **before any work**, with its path: tiny, light, standard, full or
   release.
2. **Tiny** (only looks or wording; no logic, data or permission change; 3 files or fewer): fix it, check it,
   and the pull request body is the record.
3. **Light** (the product should already behave this way): fix it, write `build.md`.
4. **Standard** (what the product does changes, and nothing in step 5 applies): one `change.md`, approved once, then
   code and `build.md`, in `docs/changes/NNN-short-name/`.
5. **Full** (it touches money, sign-in, permissions or personal data, deletes or migrates data, adds an integration,
   cannot be reverted, or is too big for a `change.md`): `intent.md` and `spec.md`, approved together → `plan.md`,
   approved → code → `build.md`. In MCPier the first group is sign-in, secrets, approvals, the firewall, and backup
   and restore.
6. No product file changes before the plan or `change.md` is approved. Each of `spec.md`, `plan.md` and `change.md`
   gets an EGM review before its approval, without asking (egm-gate skill).
7. **One stop per gate:** every question, with the answer you recommend, comes in the same message as the approval.
8. Read the module's system review (`docs/system-review/`) before changing the module; update it in the same pull
   request.
9. When the build departs from the plan, update the plan in the same commit. If it departs from the spec, stop
   and ask the owner.
10. Plan a change just before building it. Only the next change's intent and spec may be written ahead.
11. When a branch is cut, add it under "In progress" in `docs/handover.md`. At the end of a session, write the
   handover entry, ending with "Slowed down by".
12. Never guess a product decision. Ask, or write the assumption down as an assumption.

## Waiting

- Run anything likely to take over two minutes in the background, and do the next step that does not need it. Its end
  wakes the session: never poll it or sleep for it.
- Every wait has a limit. When it is reached, read the output and find out why; do not start the same wait again.
- When nothing is left but waiting (CI, the owner), end the turn and say what is awaited.

## Done means

- The code that merges has passed the full check once, and its output is shown. Fix the code, not the test. Do not
  repeat a full check on code that has not changed. No CI runs the gateway's checks (T-001), so that run is local.
- A test that only ran out of time in the full check (TR-003, TR-016) is run again alone, its file only; `build.md`
  names it and both results. Any other failure is fixed.
- A change to what differs between Windows and Linux also passes the Linux run (`scripts/linux-try.sh … suite`), once.
- For a bug: a test that failed before the fix and passes after it.
- The changed journey was walked in the running product, including the way back (delete, cancel, undo, sign out),
  with ordinary and awkward data. See [docs/testing.md](docs/testing.md).
- `build.md` is written, with what was **not** checked. The system review is updated.
- A tiny change needs only the type check, lint, a before and after screenshot, and a pull request body that
  says what changed and how it was checked.
- `node scripts/check-docs.mjs` is clean.

## Safety

- Never run a gateway, test or walk against the real data directory `%LOCALAPPDATA%\MCPier` or port 47800: the
  owner's own gateway runs there. Use `MCPIER_HOME` (a temporary folder or `.dev-home/`) and another port. Tests
  enforce this through `MCPIER_TEST_FORBIDDEN_HOME` (`test/setup.ts`).
- On Linux the same holds for `~/.local/share/mcpier`, the key in `~/.config/mcpier` and the service `mcpier`. A test
  service is named `MCPierTest-…` (`MCPIER_TEST_SERVICE` for the CLI) and removed afterwards. The owner's Ubuntu (WSL) is
  used through `scripts/linux-try.sh` only.
- Never write a real config file of any client MCPier supports (`CLIENT_IDS`, `packages/shared/src/clients.ts`) or create a logon
  task other than `MCPierTest-…`; tests use `MCPIER_TEST_CLIENT_ROOT`.
- Windows Credential Manager may be used in tests and walks (owner, 2026-12-10). It is shared by every data
  directory, so a dev gateway sees the owner's real secrets: create only names starting with `mcpiertest-`, delete
  them afterwards, and never replace or delete any other secret or copy its name or value into a file.
- Real even locally: the npm update check, the official MCP registry, GitHub (skills added from an address), icon fetching, and every MCP server or
  OAuth provider added to a gateway. Walks use the fixtures in `packages/test-fixtures`; tests point the registry
  at `MCPIER_TEST_REGISTRY_URL` and GitHub at `MCPIER_TEST_GITHUB_URL`.
- Never sign in as, message or change a real person's account through a real MCP server.
- Releases to npm need the owner's go-ahead each time, and the owner runs `npm publish`. Prepare the release
  (`pnpm package:pack`) and stop there.
- **After each `npm publish`,** one pull request for the website: the version's page in
  `apps/site/src/content/changelog/`, the documentation in `apps/site/src/content/docs/` that changed, and a new look
  at each comparison checked more than three months ago. Not before: the build fails on a version npm does not have.
- A merge to `main` that changes the website's pages is live after `git -C /var/www/mcpier-site pull --ff-only` on the server (owner, 2026-12-29). Pull only
  when the owner says so. A change of the product alone changes nothing on the website.
- Secrets and personal data stay out of the repository, the docs, test snapshots and screenshots.

## Rules learned from production

Each comes from an incident in [docs/lessons.md](docs/lessons.md). None yet.

## Rules from bugs already found

Each comes from a fixed bug; the story is in the change named. None yet.

## Things Claude gets wrong

Added when the same mistake happens twice; removed when it stops applying. None yet.

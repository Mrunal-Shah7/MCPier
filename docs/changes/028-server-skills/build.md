# Build note: Skills and instructions that come with MCP servers (TR-071)

Branch `feature/server-skills`, from `development` at `12692d9`. Built 2026-12-27. Merged onto `development` the
same day. Merged into `main` as PR 44.

## Problem

MCP servers can bring skills, instructions that teach an agent to use them, and usage instructions. MCPier dropped both. What
changes: [spec.md](spec.md).

## Cause

MCPier did not ask servers for either, and told clients only of cards.

## Change

- **Gateway:**
  - `upstream/`: `listSkills`, `readSkill` and `instructions` of a connection, through the SDK's `SkillsClient`; `subscribeToChanges` also
    asks for changed resources.
  - `manager/runtime.ts`, `manager.ts`: when skills are listed and read; `setSkills`, `skillsChanged`, `skillAccount`.
  - `skills/`: `entries.ts` (what is taken, addresses), `service.ts` (what is on offer, scanning, reading), `errors.ts`.
  - `store/`: migration 9, `skill-store.ts`; the Changes list for three kinds; skill rows in the call log.
  - `meta/load-skill.ts` (new): `load_skill`, the native read, every sentence a refused read answers. `meta-tools.ts`: skills in
    `search_tools`, instructions in `list_servers`. `mcp-server.ts`: the endpoint.
  - `gateway/skill-routes.ts`: three routes.
- **Shared:** `skills.ts`; `offerSkills` and `skillSwitches` on a server entry; `load_skill` among the texts for the model.
- **CLI:** `mcpier skills list|show|enable|disable`; two columns in `mcpier changes list`.
- **Dashboard:** the Skills tab; skills and instructions in Changes; Skill rows and their filter in the call log.
- **Test fixtures:** `skill-server.ts`, also as a process that serves a folder; a card tool with a name of the test's choosing.
- **Docs:** README.md; system reviews 01, 03, 04, 05, 06, 07, 09 and 10; the system map.

## How it was checked

- **Commands:** type check, lint, format check: clean. `pnpm test` on the final code: 2043 passed, none failed, 5 skipped.
- **New tests:** `skills.test.ts`, `skills-gateway.test.ts`, `skills-api.test.ts`, `migration-9.test.ts` (core);
  `skills-commands.test.ts` (CLI); `server-skills.test.tsx` (dashboard); cases in `tool-changes.test.ts`, `changes.test.ts` and
  `security-review.test.ts`. The 12 snapshots of change 033 pass unchanged.
- **Fresh checks:** the verifier walked AC-1 to AC-10 on its own gateway: all hold, six minor points. The reviewer named three
  important and four minor ones. All are fixed but one, see "Found while building".
- **Hands-on** (guarded test gateway on 47811, the fixture serving a folder; the built-in browser, dark at 1024 px and light at 390 px):
  - **A real agent:** Claude Code (`claude -p`, only the test gateway's config) was asked three times to file an outage "the way
    this team triages issues". In 3 of 3 runs it found the skill, read both its files with `load_skill`, and called the right tool
    with the title the skill asks for.
  - **Skills tab:** the skill, its files and text, the instructions; an accented description; no sideways scrolling at 390 px.
  - **A changed file:** in the Changes list 2 s after it was saved; the skill stayed on.
  - **An injection** in the second file: a client got the sentence, the skill was off with the reason, the call log said Blocked by
    firewall; switched on again from the CLI. Hostile instructions were left out, with the reason.
  - **The way back:** the skill off and on, the server off and on, the firewall off and on, changes marked as seen, the server
    removed: no skills left.
  - No console errors on these pages; no error in the gateway log.
- **AC-11,** the native way in Claude Code: run by the owner in Claude Code 2.1.347 (Opus 5.5) on 2026-12-27, because `claude -p`
  does not offer skills of servers. `/mcpier:issue-triage` loaded in 3 of 3 runs; each read the skill's second file and called
  `tracker__create_issue` with the title the skill asks for. The call log has the nine rows, all OK.
- **Run log:** none.
- Test data created was removed: servers and gateways stopped, their folders deleted, the ports free.

## Found while building

- Native clients got every field a server put into a skill's entry, also ones nobody scanned. They get only what the extension
  defines now.
- A server that announces a change at every listing kept MCPier listing without a pause, and a read could wait for it for ever.
- Two files whose names differ only in percent signs were mixed up.
- Left as it is: on the Calls page the figures count tool calls, as the spec says, so a page filtered to Skills can show "Calls 0"
  above its rows.

## Not checked

- A real server that publishes skills: only the fixture.
- Skills over stdio: the code is the same as for tools, the fixtures are HTTP.
- VS Code and other clients that know the extension.
- Accessibility with a screen reader.

## Way back

Revert the merge. The two tables and two columns stay in `mcpier.db` and nothing reads them; an older MCPier opens the file as before
and keeps `offerSkills` and `skillSwitches` in `config.json` as keys it does not use.

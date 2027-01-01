---
name: setup-cycle
description: First-time setup of the development cycle in a repository the starter kit was just copied into. For a project with code, fills in CLAUDE.md, the system map, the system reviews, the testing guide and the smoke checklist from the real code. For a new project with no code yet (only product documents such as a PRD, TRD, Design.md and design files), sets the documents up as the source of intent, writes what can be known now, and turns the PRD into a build order. Use once, right after copying the kit, when the docs check warns that the templates are not filled in, or when the user says "set up the cycle", "set up the SDLC here", "fill in the templates".
---

# Set up the cycle in this repository

Run once. Background: `SDLC-GUIDE.md`, section 12 (and 7.18 for product documents); formats in section 7.
Product code is not changed in this step: only `CLAUDE.md` and files under `docs/` (in a new project, possibly
moving the owner's product documents, on their word).

Rules for the whole setup:

- **Write only what you found.** Every statement comes from the code, a config file, a product document or a
  command you ran. Never fill a placeholder with a guess.
- **Run a command before writing it down.** A command that fails, or that you could not run, is written with
  what happened, not as if it works.
- **Ask the owner what the files cannot tell you**, in one batch, after step 3: the product in a sentence and who
  it is for (skip what the PRD already says); who the owner and engineers are (roles); the main and integration
  branch names; where production runs or will run and who may release; which outside services are real locally;
  what must never be run outside a local copy; how test data is marked. Carry on with what does not depend on
  the answers.
- **Keep what is already there.** An existing `CLAUDE.md`, README or docs folder is merged in, not overwritten;
  say what you moved where.
- A template section that does not apply is deleted from `CLAUDE.md`, and says "None" in the docs.

## Steps for every project

1. **Check the copy.** `CLAUDE.md`, `SDLC-GUIDE.md`, `REVIEW.md`, `.gitignore`, `.claude/settings.json`,
   `.claude/skills/`, `scripts/check-docs.mjs` and `docs/` are at the repository root. If the kit was copied in as
   a folder of its own, stop and say so.
   - **Files the kit replaced:** run `git status`. Every file shown as modified (not new) existed before the kit
     was copied over it: `CLAUDE.md`, `.gitignore`, `.claude/settings.json`, a `docs/README.md` are the usual
     ones. For each, read the project's version with `git show HEAD:<path>` and merge it into the kit's: keep the
     project's rules, ignore entries, settings and docs, in the kit's structure. Nothing the project had may be
     lost; list what you merged in the report. If the repository has no commits yet, or had uncommitted changes
     before the copy, say so and ask the owner what existed before.
   - Run `node scripts/check-docs.mjs` to see it works.
   - Run `node scripts/egm-root.mjs`: if EGM is not installed, ask the owner whether to install it
     (`claude plugin install egm@egm --scope project`; the project settings already name its marketplace).
     Without it the cycle works, but EGM reviews and drift checks are skipped.
2. **Read the repository.** Layout, package and build files, scripts, CI workflows, environment examples,
   database schema and migrations, existing README and docs, product documents (PRD, TRD, design documents and
   files), `git log` and branches.
3. **Decide which setup this is**, and say which in one line:
   - **Existing code:** there is product source code (anything beyond the kit, docs, design files and config).
     Follow "Steps for a project with code".
   - **New project:** no product source code yet, only product documents (or nothing). Follow "Steps for a new
     project". If there are neither code nor product documents, ask the owner to describe the product, then
     follow the new-project steps with their answers in place of a PRD.
   If it is unclear (a scaffold with no features, a prototype), ask the owner which.
4. **Ask the owner** the batch of questions above.

## Steps for a project with code

5. **`docs/system-map.md`:** fill in every section. Try the install, build, type check, lint and test commands
   and record each one's state with today's date. Everything the cycle assumes and the project lacks (tests, a
   seed, a test environment, branch protection) goes under "What is missing".
6. **`CLAUDE.md`:** the project description, the commands table (with the healthy output you saw), the
   conventions with one example file each, the safety rules, the branch names. Keep it short: detail belongs in
   the system map. Leave the three rules sections at "None yet". No `<…>` placeholder may remain. Read the "Standing
   go-ahead" to the owner and keep, narrow or remove it on their word.
   **`scripts/check.config.json`:** the base branch; one entry per app or package with the folders it covers and its
   own type check, lint and test commands; under `full`, every check in the commands table except the docs check; a
   time limit of about twice the slowest command. A command that covers several packages must not stop at the first
   that fails (`pnpm -r --no-bail`, `gradlew --continue`): the rest would go unchecked without a word. Tests that write
   to a database named in a config file get a check in front that refuses any but a local one. Run `node scripts/check.mjs --full` once, in the background, and
   write down how long it took. If CI runs the product's checks on pull requests, say whether it runs all of them.
7. **Modules.** Propose a split of the product into modules (usually 4 to 10, by what a user does, plus one for
   the platform: sessions, permissions, jobs). Show the list and get the owner's agreement before writing.
8. **`docs/system-review/NN-module.md`:** one per module from `_template.md`, written from the code, every
   statement marked `[code]` unless seen running. Things that look wrong, or where two parts disagree, are
   `[question]` and listed under "Questions". Fill in the modules table and the status in
   `docs/system-review/README.md`.
9. **`docs/testing.md`:** how the product can be driven hands-on with the tools available in this session
   (a browser, a device, an API client), and its limits.
10. **`docs/system-review/checklists/00-smoke.md`:** from the checklist template, 10 to 15 rows covering launch,
    sign-in, each main area, and sign-out. If the product runs locally, walk it once and log the run in
    `docs/runs/`; if not, say why under "What is missing".
11. **`docs/README.md`:** the project name, the system-review table, every open question grouped by topic, and
    "Later work" (`T-nnn`) from the system map's "What is missing". If there are product documents, list them
    under "Product documents" (see step 18 below for the rules). Delete the "Build order" section.
12. **`REVIEW.md`:** fill in the generated paths under "Do not report".
13. **`docs/triage.md`:** add TR-001 for this setup (light path, verdict `change`). Problems found in the product
    while reading are separate triage lines, state `open`; do not fix them now.
14. **Check the reviews against the code:** run the drift-check skill (`.claude/skills/drift-check/SKILL.md`). The
    reviews were written from the code minutes ago, so every divergence it finds is a mistake in them: fix it
    now. If EGM is not installed, say so in the handover and skip this step.
15. Go to "Finish".

## Steps for a new project

There is no code to describe, so nothing may be written as if it were built. The product documents say what is
intended; the system reviews say only what each module is for and that it is not built yet.

16. **Product documents.** Find every product document: PRD, TRD, `Design.md` or similar, design files (HTML,
    PNG, Figma exports), and anything else the owner wrote about the product.
    - Propose where they live: `docs/product/` for documents and `docs/design/` for design files is the
      default, moving folders whole so links between design files keep working. If they are already in sensible
      places, propose leaving them. Move nothing without the owner's agreement, and use `git mv` so history follows.
    - Do not rewrite them. They are the owner's (`SDLC-GUIDE.md`, 7.18).
17. **Offer an EGM review of the PRD and the TRD** (egm-gate skill, kind `product`), one document at a time,
    asking first as always. Gaps found now cost nothing to fix; the same gaps found during a build cost a
    rework. Fixes are made only with the owner's approval, since the documents are theirs.
18. **`docs/README.md`, "Product documents":** one row per document: path, what it is, owner, the date it was
    last agreed, and its EGM review result (or "not reviewed").
19. **`docs/system-map.md`:** from the TRD and the owner's answers: the profile, the planned parts and stack, the
    data, integrations. Under "How it runs locally" and "How it is tested", write "not built yet" and what the
    TRD plans. Everything the cycle assumes and the project lacks goes under "What is missing".
20. **`CLAUDE.md`:** the project description, the safety rules, the branch names, and the conventions the TRD
    sets. In the commands table, write each planned command with "not built yet" as its healthy output; the
    scaffold change (step 23) replaces them with real ones. Add one line under "The cycle": "Product intent is in
    the documents listed under 'Product documents' in `docs/README.md`; read the section a change comes from."
21. **Modules.** Propose a split from the PRD (usually 4 to 10, by what a user does, plus one for the platform).
    Get the owner's agreement before writing.
22. **System reviews:** one per module from `_template.md`, with only:
    - "What it is for" and "Who uses it, and where", from the PRD, each statement ending with a link to the PRD
      section it comes from;
    - "Planned changes": the build-order items for this module;
    - "How it works", "Rules it enforces", "Problems found", "How to test it": "Not built yet."
    Nothing is marked `[code]`, `[observed]` or `[tested]`: none of it exists yet.
23. **Build order** (`docs/README.md`, "Build order"): split the PRD into features one standard or full change can
    deliver, each small enough to spec in one sitting, and order them by what the TRD says depends on what.
    - **Item 1 is always the scaffold:** the repository layout, the stack the TRD names, the build, type check,
      lint and test commands, and an empty test that passes. Give it a triage line now (light path, state
      `open`); when it is built, its build note puts the real commands into `CLAUDE.md` and
      `scripts/check.config.json`.
    - Every other item: its PRD and design sections, the modules it touches, what it depends on. It gets its
      triage line and change folder when work on it starts, not now.
    - Show the order to the owner and change it until they agree.
24. **`docs/testing.md`:** what the TRD plans for testing and hands-on checks; the rest "not built yet".
    **`docs/system-review/checklists/00-smoke.md`:** leave it for the first change with screens or endpoints.
25. **`docs/triage.md`:** add TR-001 for this setup (light path, verdict `change`), and the scaffold's line.
    Contradictions found between the PRD, TRD and design files are triage lines with verdict `question`, and
    questions in the index; do not settle them yourself.
26. **No drift check:** there is no code to compare with. The docs check starts asking for one once a change has
    been merged.

## Finish

27. **Handover:** write the first entry in `docs/handover.md` (use the handover skill's format), including what
    could not be filled in and why. For a new project, the "Next" line is the scaffold.
28. Run `node scripts/check-docs.mjs` until it prints `docs: no findings`, or only warnings you can explain. Do
    not commit unless the owner asks.

## Report at the end

Which setup this was; what was filled in; what was left and why; the questions waiting for the owner; the
commands that fail today (or "not built yet"); and the first real task you would put through the cycle (for a
new project: the scaffold, then build-order item 2).

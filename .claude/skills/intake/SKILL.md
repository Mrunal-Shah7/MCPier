---
name: intake
description: Record an incoming task (bug report, request, idea, incident, failed checklist row, release) in docs/triage.md, decide its path, and for the full path write intent.md. Use before any work starts on something new, or when the user says "triage this", "new task", "log this bug", "write an intent".
---

# Intake: triage line, then intent

Formats and rules: `SDLC-GUIDE.md`, sections 5, 6.1, 7.1 and 7.2. Do not change any code in this step.

1. Read `docs/triage.md`. If the task is already there, say which line and stop (or mark the new one `duplicate`).
2. Look before judging: read the code involved, or reproduce the problem. Read the module's system review.
   **A build-order item** (a new project's next feature, from "Build order" in `docs/README.md`): its verdict is
   `change` and its path `standard` or `full` (step 3), except the scaffold (`light`). Read the PRD, TRD and design sections its row
   names. Check that the items it needs are merged; if not, say which and stop. Put the triage ID and `building`
   in its row once work starts.
3. Add a row at the top of the table with the next `TR-nnn`: date, source, role that raised it, one sentence in
   their words, module, verdict, **Why** with file and line, path, state `open`.
   - **tiny**: only how something looks or reads (copy, colour, spacing, an icon, a typo), and all of these
     hold: no logic, data, API or permission change; 3 files or fewer; nothing a system review states as a rule
     or as behaviour changes.
   - **light**: the product should already behave this way.
   - **standard**: it changes what the product does, and nothing on the full list applies.
   - **full**: it changes what the product does and any of these holds: it touches money, sign-in, permissions or
     personal data; it deletes or migrates existing data; it adds an outside integration; it cannot be undone with
     a revert; or it will not fit a `change.md` of about 1,000 words.
   - **release**: only the version and release files change; the work in it already merged under its own lines.
   When unsure between two paths, take the bigger one.
4. Tiny or light path: tell the user the verdict and the fix you propose, and stop.
   - **Tiny** then goes: fix, type check and lint, a before and after screenshot (kept out of the repository if it
     shows personal data), and a pull request whose body says what changed, how it was checked and the triage ID.
     No change folder and no build note. If any tiny rule turns out false while working, change the Path to
     `light` and follow the light path from there.
   **Release path:** prepare it as `docs/system-map.md`, "How it deploys" says, run the full check, and open a pull
   request whose body lists the version, the changes in it by triage ID, how it was checked and the way back. No
   change folder. The release itself waits for the named person.
5. Standard and full path: create `docs/changes/NNN-short-name/` (next number), cut the branch, and add its line
   under "In progress" in `docs/handover.md`. Link the folder in the triage row's Change column and add the change to
   `docs/README.md`, "Changes".
   - **Standard:** go on with the plan-change skill, "Standard path". It writes one `change.md`.
   - **Full:** write the intent (step 6).
6. Full path:
   1. Collect what you need to make the problem concrete: who is affected, what success looks like, what must not
      change. Do not guess, and do not ask one at a time: each question goes under "Open questions" with the answer
      you recommend, and the draft is written on that answer. Stop and ask now, everything in one message, only
      when the problem cannot be stated without the answer.
   2. Write `intent.md` from
      `docs/changes/_template/intent.md`. Why and for whom; no solution design. For a build-order item the PRD
      section is the starting point: link it in the "From" line and put the item number in "Build order". Quote
      the PRD rather than restate it, and list under "Open questions" whatever the PRD leaves open.
   3. Leave it `Draft` and go straight on to the spec skill: the owner approves the intent and the spec together. If
      they reject it, set `Rejected` with the reason and the triage state `closed (rejected)`.
7. Run `node scripts/check-docs.mjs`.

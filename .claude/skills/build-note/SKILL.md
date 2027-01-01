---
name: build-note
description: Finish a change - run the full check once, write build.md, have the verifier walk the journey and the reviewer read the diff, update the system review, checklist and triage line, and open the pull request. Use when the code for a fix or feature is written, before opening a pull request, or when the user says "write the build note", "wrap up this change".
---

# Build note: what was built and how it was checked

Formats and rules: `SDLC-GUIDE.md`, sections 6.3 to 6.5, 6.8 and 7.6 to 7.9.

Each check runs once and each journey is walked once. Nothing waits for something it does not need.

1. **Full check, once.** With the quick check clean and the code committed, start `node scripts/check.mjs --full` in
   the background. Its output, headed by the commit, is kept in `.checks/full.txt`. Do not poll it: its end wakes the
   session. Do not change product files while it runs.
   If the project has not set up `scripts/check.config.json`, run every check in `CLAUDE.md`, "Commands", for each app
   the diff touches and save the output to the same file, headed `Commit: <sha>`.
2. **While it runs, write the documents:**
   - `build.md` in the change folder, from `docs/changes/_template/build.md`. A light change has no folder yet:
     create `docs/changes/NNN-short-name/`, link it from the triage row and add it to the index. Results are counts
     and things seen, not "passed" or "works"; leave them open until you have them. "Not checked" is specific and
     honest. "Way back" says how to undo it.
   - The system review of each module touched: a dated "Update" section, marks raised only with evidence, "Planned
     changes" and "Problems found" brought up to date. Checklist rows for new behaviour.
   - Triage lines for anything found and not fixed.
3. **Read the result.** On a failure, fix the code, not the test; use the quick check until it is clean, then run the
   full check again.
4. **The walk and the review, at the same time.** Commit first, so that both read the same code.
   - **Standard and full:** start the `verifier` and the `reviewer` agents together, in the background, with the
     change folder, the branch, its base and `.checks/full.txt`. The verifier walks the journey against the acceptance
     criteria and reads the full check's output; it does not run the checks again. Do not walk the same journey
     yourself as well.
   - **Light:** walk the changed journey yourself as `docs/testing.md` says (the journey, the way back, ordinary and
     awkward data, the module's checklist), while the `reviewer` runs. Use the verifier instead for a change you are
     not sure of.
   - Test data is removed, and checked as gone.
5. **Fix what they found, together:** every failed criterion, and every Important finding or the reason why not. Then
   the quick check, and a second look at only the criteria the fixes touch (send them back to the same verifier).
   **The code that merges must have passed a full check.** If product files changed after the run in
   `.checks/full.txt`, CI's run on the pull request is that check when it runs all of them; otherwise run the full
   check once more.
6. **Finish `build.md`** with the real counts and what the walk showed, and the verifier's remaining "Not checked"
   items. If a checklist was walked, write the run log in `docs/runs/` (template there) and add its line to the index.
   Set the triage state to `built (branch)` and the plan or `change.md` to `Built`.
7. If the same mistake was made twice in this change, add the rule to `CLAUDE.md` with its source.
8. Run `node scripts/check-docs.mjs` until clean.
9. **One pull request for the whole change, records included.** Under the standing go-ahead in `CLAUDE.md`, push the
   branch and open it without asking; if the project has none, ask. The body has what `SDLC-GUIDE.md`, section 10
   lists. Then, as the branch's last commit, write the records as they will be once it merges: triage
   `merged (PR n)`, "Merged as PR n" in `build.md`, the plan or `change.md` `Merged (PR n)`, the branch removed from
   "In progress", the index (and the build-order row) updated, and the handover entry if the session ends here. No
   second pull request is opened for records. A pull request that is closed instead takes its records with it.
10. **Ask for the merge**, once, when CI is green: the pull request, the reviewer's open findings, what was not
    checked. Merge only on the code owner's word. The reviewer's findings do not replace it.

**A new project's scaffold:** its build note lists the real commands with the output they gave, and the same
pull request fills in `scripts/check.config.json` and replaces every "not built yet" row in `CLAUDE.md`'s commands
table and the system map's "How it runs locally" and "How it is tested". **A build-order feature:** the module's
system review stops saying "Not built yet" for what was built; from then on the review, not the PRD, says how the
module behaves.

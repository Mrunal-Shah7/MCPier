---
name: plan-change
description: Full path - write plan.md from the accepted spec.md (files, order of work, risks, proof), get it agreed, then build it. Standard path - write change.md (intent, spec and plan in one document), get it approved once, then build it. Use when a spec has been accepted, when a task was put on the standard path, or when the user says "plan this change", "write the plan".
---

# Plan: how it will be built

Formats and rules: `SDLC-GUIDE.md`, sections 6.3, 7.5 and 7.19. Read, do not edit code, until the plan is agreed.

## Standard path

1. Read the triage line, the module's system review and checklist, `docs/lessons.md`, the rules in `CLAUDE.md`, the
   code and tests it touches, and the product-document sections and design files it comes from.
2. If the change turns out to touch anything on the full path's list (`SDLC-GUIDE.md`, section 5), stop: set the
   triage Path to `full` and follow the intake skill, step 6. Say so to the owner.
3. Write `change.md` from `docs/changes/_template/change.md`. The rules for a spec and for a plan both hold: behaviour
   as a user sees it, "What will not change", checkable acceptance criteria each with its proof, and no choice left
   to whoever builds it. Every question carries the answer you recommend, and the draft is written on it.
4. Run the EGM gate on `change.md` (`.claude/skills/egm-gate/SKILL.md`): one review, covering the spec part and the
   plan part. It does not ask first.
5. **One message, one approval.** Show the change: the questions with their recommended answers, the concerns, EGM's
   escalated findings and its blockers with what was done about each, and what you are least sure of. On the owner's
   word write the answers in and set `**Status:** Approved (owner, date)`.
6. Add the change to "Planned changes" in each affected system review, then go to "Build".

## Full path

1. Check `spec.md` says `**Status:** Accepted`. If not, stop and say so.
   **Plan just before building:** if another change must merge first, stop; the plan is written when this change's
   turn comes. A plan or spec written earlier is checked against the integration branch and the current system
   reviews first, and corrected.
2. Read the spec, the code it touches, the tests around it, and the module's system review and checklist. If the
   project has a TRD, read the sections on the stack, data and parts this change uses: the plan follows the TRD,
   and a departure from it goes under "Rejected alternatives" with the reason, for the owner to see.
3. Write `plan.md` from `docs/changes/_template/plan.md`:
   - every file that changes, and any migration;
   - an order of work in which each step leaves the checks passing;
   - risks: what could break, how it would be noticed, which step is riskiest;
   - proof: each acceptance criterion mapped to a test or checklist row, plus the hands-on journey and its way
     back;
   - alternatives rejected, and why;
   - every section under the one `## Detailed Implementation Plan` heading, as the template has it (EGM finds
     the plan by that heading).
   No choice may be left to whoever builds it: a schema, an API path, a dependency, an edge case.
4. Run the EGM gate: follow `.claude/skills/egm-gate/SKILL.md` on `plan.md`, in this session. It does not ask first.
5. **One message, one approval.** Show the plan: what you are least sure of, every question, EGM's escalated findings
   and its blockers with what was done about each. Change it until the engineer agrees, then set
   `**Status:** Agreed (engineer, date)`. The status cannot become Agreed while the EGM line says "not run".

## Build

1. Commit the approved document on the change's branch (cut at intake). Set the triage state to `building` and the
   plan or `change.md` to `Building`.
2. Build in the plan's order. After each step run the quick check (`node scripts/check.mjs`): the changed modules
   only. The full check runs once, when the code is finished (build-note skill).
3. The whole change is one branch and one pull request, however many steps it has.
4. A departure from the plan goes under "Decided while building" in the same commit as the code. A departure from the
   spec, or from the behaviour part of `change.md`: stop and ask the owner.
5. When the code is finished, go straight on to the build-note skill.

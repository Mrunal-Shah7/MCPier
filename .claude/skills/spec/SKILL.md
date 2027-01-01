---
name: spec
description: Full path only. Turn intent.md into spec.md (what the product will do, acceptance criteria, concerns, questions for the owner), writing review.md first when current behaviour is unclear, run its EGM review and get both approved together. Use once an intent is written, or when the user says "write the spec", "spec this change".
---

# Spec: what the product will do

Formats and rules: `SDLC-GUIDE.md`, sections 6.2, 7.3 and 7.4. Do not change any code in this step.

1. Check `intent.md` is in the change folder and is `Draft` or `Accepted`. If not, stop and say so. A standard change
   has no spec: use the plan-change skill.
2. Read: the intent; the system review of every module it touches; `docs/lessons.md`; the rules in `CLAUDE.md`;
   the code paths involved; and the product-document sections the intent's "From" line links, with the design
   files for any screen (HTML and PNG: describe what they show in the spec's words, with the file named).
   Where the spec departs from the PRD or the design, say so under "Concerns": the owner decides, and if the
   PRD itself should change, that is the owner's edit (`SDLC-GUIDE.md`, 7.18).
3. If today's behaviour is unclear or disputed, or the owner must choose between approaches, write `review.md`
   first from the template. The choice between approaches becomes a question in the spec.
4. Write `spec.md` from `docs/changes/_template/spec.md`:
   - behaviour as a user or caller sees it: exact words, status codes, fields;
   - "What will not change" is required;
   - edge cases: empty, very long, accented, duplicate, simultaneous, signed out, existing data;
   - other ways the product could behave, and why not ("Alternatives considered");
   - what could go wrong for people or data ("Risks and limits");
   - numbered acceptance criteria, each checkable by a test or a checklist row;
   - under "Concerns", anything that contradicts a rule, a lesson, a policy or another module;
   - the affected modules linked in the header, so reviewers get their system reviews.
5. Every product decision you could not find an answer to goes under "Questions for the owner", with the answer you
   recommend, and in `docs/README.md`, "Questions". Write the draft on the recommended answers. Never settle one
   silently.
6. Run the EGM gate: follow `.claude/skills/egm-gate/SKILL.md` on `spec.md`, in this session. It does not ask first.
   While its reviewers run, read the code the plan will need.
7. **One message, one approval.** Show the intent and the spec together: every open question of both with its
   recommended answer, the concerns, then EGM's escalated findings and its blockers with what was done about each.
   Ask the owner once, for the answers and the approval. Write each answer under its question (role, date), remove
   them from the index, correct both documents where an answer differs from the recommendation, and only on the
   owner's word set `**Status:** Accepted (owner, date)` in both. The spec cannot become Accepted while its EGM line
   says "not run". An answer that changes what the spec is about needs the corrected spec shown again.
8. Add the change to "Planned changes" in each affected system review.
9. Run `node scripts/check-docs.mjs`, commit both documents on the change's branch, and go on to the plan-change
   skill if the change is to be built now. A spec written ahead stops here (`SDLC-GUIDE.md`, 6.3, "Writing ahead").

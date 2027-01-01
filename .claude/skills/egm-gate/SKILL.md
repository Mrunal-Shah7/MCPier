---
name: egm-gate
description: Run an EGM (Elephant-Goldfish Model) fresh-context review of a change's spec.md, plan.md or change.md before its approval gate, or of a product document (PRD, TRD), resolve the findings in this session, and record the result. Called from the spec and plan-change skills on every standard and full change and from setup-cycle for a new project's PRD and TRD; also use when the user says "run EGM on this spec/plan/PRD", "goldfish review", "review the design".
---

# EGM gate: a fresh-context review before the spec or plan is approved

Rules: `SDLC-GUIDE.md`, section 6.7. Every full change gets this review for its `spec.md` and its `plan.md`, and every
standard change for its `change.md`, unless the owner has said to skip it. It informs the owner or engineer; it never
approves anything.

## Inputs

- **Target:** `spec.md`, `plan.md` or `change.md` in `docs/changes/NNN-name/`, or a product document listed
  under "Product documents" in `docs/README.md`.
- **Kind:** `spec`, `plan` or `change` from the file name; `product` for a product document. A product document is
  reviewed like a spec (it says what the product should do); a TRD that has its own
  `## Detailed Implementation Plan` (or "Implementation Plan", "Work Breakdown") section also gets the plan
  stage on that section.

## 1. Run it or skip it

- **`spec`, `plan`, `change`: do not ask.** Say in one line that the review is starting, and go on. Skip it only when
  the owner has said so, for this change or in `CLAUDE.md`; never on your own judgement.
- **`product`:** the document is the owner's, so ask one question and wait: "EGM review of `<target>`: <four stages,
  about 6 fresh reviewers | TRD with a plan section: five stages, about 9>, on this session's model. Run it now, or
  skip it?"

A skip is recorded as `skipped (<role>, YYYY-MM-DD): <reason>`: in the target's `**EGM review:**` header line, or for
a product document in the "EGM review" column of "Product documents". Then stop.

## 2. Find EGM

Run `node scripts/egm-root.mjs`. It prints EGM's install folder (call it `ROOT`). If it fails, stop: tell the
user what it printed, and that the review can be run by hand with `/egm:egm-review <target>`. Never guess the
folder or search for another copy.

## 3. Prepare

- Report folder (git-ignored), created now; EGM writes every report there, as the "EGM artifact directory" for
  this run:
  - `spec`, `plan`, `change`: `docs/changes/NNN-name/egm/<kind>/`;
  - `product`: `docs/egm/<document name>/`.
- Reviewer context (EGM calls it `GoldfishContext`), absolute paths only:
  - `spec`: `intent.md`, `CLAUDE.md`, the system review of each affected module, and the product-document
    sections the intent's "From" line links;
  - `plan`: `spec.md`, `CLAUDE.md`, the system review of each affected module, and the TRD sections the change
    relies on;
  - `change`: `CLAUDE.md`, the system review of each affected module, and the product-document sections its "From"
    line links;
  - `product`: the other product documents (for the PRD: the TRD and `Design.md`; for the TRD: the PRD), so the
    reviewers can see where they disagree. Not the design images: reviewers check text.
  Files the target links inside the repository are added by EGM itself. Do not add conversation history, logs or
  your own reasoning: the point is that the reviewers do not have it.

## 4. Run EGM's review, as one combined report

Read `ROOT/docs/claude.md`, then `ROOT/skills/egm-review/SKILL.md`, and follow that skill in this session, with
these choices made for it (so it does not ask):

- `TargetFile` = the target; `GoldfishContext` = the list above.
- `spec`: stages 5, 6, 7 and 8 ("Feature spec only"), run without stopping between stages, as its
  "Uninterrupted Full Flow" describes, but ending after stage 8. `FeatureRange` is the whole file.
- `plan`: stage 9 only ("Implementation plan only"). The plan's `## Detailed Implementation Plan` heading marks
  `DetailedRange`.
- `change`: all five stages without stopping ("Consolidated report"), with the split at the
  `## Detailed Implementation Plan` heading: `FeatureRange` is everything before it, `DetailedRange` the rest. It is
  the same reviewers a spec and a plan get, in one run.
- `product`: stages 5 to 8 as for a spec. For a TRD with a plan section, all five stages without stopping
  ("Consolidated report"), with the split at that section's heading.
- Spawn EGM's registered reviewers (`egm:egm-zoom-out`, `egm:egm-design` and the rest) with the Agent tool, a new
  one for each review. Never answer as a reviewer yourself: a review in this context is not a goldfish review.
- Keep EGM's order between stages. Reviewers within a stage run in parallel, in the background; do not poll them:
  each one's end wakes the session. Meanwhile do work that does not change the target.
- Then write the stage reports and `consolidated_review_report.md` into the report folder.

Where EGM's skill and this one differ on these choices, this one wins; for everything else, follow EGM.

## 5. Resolve in this session

Read `ROOT/skills/egm-resolve/SKILL.md` and follow it on the consolidated findings. You wrote the target, so you
are the elephant: sort each finding into fix, contest (with evidence the reviewer could read), escalate (needs the
owner's knowledge) or decline (a nit). Its report, `goldfish_review_report.md`, goes in the report folder.

**`spec`, `plan`, `change`:** there is no separate stop here, although EGM's skill has one. Apply the fixes yourself;
the approver sees the result at the document's own gate and can overrule any of it.
- Escalate, never fix, a finding that needs the owner's knowledge, that would change something the owner has said or
  approved, or (in a plan) that would change what the product does.
- At the gate, show the escalated findings and every blocker, each with what was done about it. Give the rest as
  counts, with the report's path.
- An escalated finding's answer comes with the approval; correct the document before its status changes.

**`product`:** the document is the owner's. Show the escalated findings first, then propose each fix and apply only
the ones the owner approves, one by one. A finding where two product documents disagree is escalated to the owner,
never settled by picking one.

Re-run a stage at most once, as EGM's own rule says.

## 6. Record the result

The result is one line:

`<kind> YYYY-MM-DD: <n> blocker, <n> major, <n> nit; <n> fixed, <n> contested, <n> escalated, <n> declined`

- `spec`, `plan`, `change`: replace the target's header line with `**EGM review:** <that line>`.
- `product`: put it in the document's "EGM review" column under "Product documents" in `docs/README.md`. Do not
  add lines to the owner's document.

Escalated findings go under the target's "Questions for the owner" (spec, change) or "Risks" (plan) until the owner
answers them at the gate, or, for a product document, the index's "Questions" and a triage line with verdict `question`. Then tell the user the target is ready for its gate. Run `node scripts/check-docs.mjs`.

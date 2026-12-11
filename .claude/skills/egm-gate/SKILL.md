---
name: egm-gate
description: Run an EGM (Elephant-Goldfish Model) fresh-context review of a change's spec.md or plan.md before its approval gate, or of a product document (PRD, TRD), resolve the findings in this session, and record the result. Called from the spec and plan-change skills on every full-path change and from setup-cycle for a new project's PRD and TRD; also use when the user says "run EGM on this spec/plan/PRD", "goldfish review", "review the design".
---

# EGM gate: a fresh-context review before the spec or plan is approved

Rules: `SDLC-GUIDE.md`, section 6.7. Every full-path change gets this review for its `spec.md` and its `plan.md`,
unless the owner declines it. It informs the owner or engineer; it never approves anything.

## Inputs

- **Target:** `docs/changes/NNN-name/spec.md`, `docs/changes/NNN-name/plan.md`, or a product document listed
  under "Product documents" in `docs/README.md`.
- **Kind:** `spec` or `plan` from the file name; `product` for a product document. A product document is
  reviewed like a spec (it says what the product should do); a TRD that has its own
  `## Detailed Implementation Plan` (or "Implementation Plan", "Work Breakdown") section also gets the plan
  stage on that section.

## 1. Ask first, every time

Ask the user one question, and wait:

> EGM review of `<target>`: <spec or product: four stages, about 6 fresh reviewers | plan: one stage, 3 fresh
> reviewers | TRD with a plan section: five stages, about 9>, on this session's model. Run it now, or skip it?

Options: **Run it**, **Skip it**. On skip, ask for the reason in one line (or take the one they gave) and record
`skipped (<role>, YYYY-MM-DD): <reason>`: in the target's `**EGM review:**` header line for a spec or plan, in the
"EGM review" column of "Product documents" for a product document. Then stop.

## 2. Find EGM

Run `node scripts/egm-root.mjs`. It prints EGM's install folder (call it `ROOT`). If it fails, stop: tell the
user what it printed, and that the review can be run by hand with `/egm:egm-review <target>`. Never guess the
folder or search for another copy.

## 3. Prepare

- Report folder (git-ignored), created now; EGM writes every report there, as the "EGM artifact directory" for
  this run:
  - `spec`, `plan`: `docs/changes/NNN-name/egm/<kind>/`;
  - `product`: `docs/egm/<document name>/`.
- Reviewer context (EGM calls it `GoldfishContext`), absolute paths only:
  - `spec`: `intent.md`, `CLAUDE.md`, the system review of each affected module, and the product-document
    sections the intent's "From" line links;
  - `plan`: `spec.md`, `CLAUDE.md`, the system review of each affected module, and the TRD sections the change
    relies on;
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
- `product`: stages 5 to 8 as for a spec. For a TRD with a plan section, all five stages without stopping
  ("Consolidated report"), with the split at that section's heading.
- Spawn EGM's registered reviewers (`egm:egm-zoom-out`, `egm:egm-design` and the rest) with the Agent tool, a new
  one for each review. Never answer as a reviewer yourself: a review in this context is not a goldfish review.
- Keep EGM's order between stages; reviewers within a stage may run in parallel.
- Then write the stage reports and `consolidated_review_report.md` into the report folder.

Where EGM's skill and this one differ on these choices, this one wins; for everything else, follow EGM.

## 5. Resolve in this session

Read `ROOT/skills/egm-resolve/SKILL.md` and follow it on the consolidated findings. You wrote the target, so you
are the elephant: sort each finding into fix, contest (with evidence the reviewer could read), escalate (needs the
owner's knowledge) or decline (a nit). Its report, `goldfish_review_report.md`, goes in the report folder.

This is the one point where the user decides: show the escalated findings first, then let them accept the fixes,
go through them one by one, or continue without changes. Apply only what they approve. Re-run a stage at most
once, as EGM's own rule says.

Fixes that change what the product does, in a plan, are spec changes: stop and ask the owner (`SDLC-GUIDE.md`,
6.3). A product document is the owner's: propose each fix and apply only the ones the owner approves, one by one.
A finding where two product documents disagree is escalated to the owner, never settled by picking one.

## 6. Record the result

The result is one line:

`<kind> YYYY-MM-DD: <n> blocker, <n> major, <n> nit; <n> fixed, <n> contested, <n> escalated, <n> declined`

- `spec`, `plan`: replace the target's header line with `**EGM review:** <that line>`.
- `product`: put it in the document's "EGM review" column under "Product documents" in `docs/README.md`. Do not
  add lines to the owner's document.

Escalated findings the owner has not answered go under the target's "Questions for the owner" (spec), "Risks"
(plan), or, for a product document, the index's "Questions" and a triage line with verdict `question`. Then tell the user the target is ready for its gate. Run `node scripts/check-docs.mjs`.

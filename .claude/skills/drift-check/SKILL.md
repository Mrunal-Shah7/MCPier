---
name: drift-check
description: Compare the system reviews (docs/system-review/) with the current code using EGM's drift report, turn each real divergence into a triage line, and record the check in the index. Use monthly (the session-start check warns when one is due), at the end of setup-cycle, before a release, or when the user says "check for drift", "do the docs match the code".
---

# Drift check: do the system reviews still match the code?

Rules: `SDLC-GUIDE.md`, section 6.6. Read-only for product code: this step writes only the report, triage lines,
system-review corrections the owner agrees to, and the index line.

1. Run `node scripts/egm-root.mjs` to find EGM's folder (`ROOT`). If it fails, stop and say what it printed.
2. Read `ROOT/docs/claude.md`, then `ROOT/skills/egm-drift-report/SKILL.md`, and follow it on
   `docs/system-review/` (module files only: not `README.md`, `_template.md` or `checklists/`). Its report goes in
   `docs/drift/` (git-ignored): that folder is the "EGM artifact directory" for this run.
3. Sort each divergence it reports. EGM is strict: it also reports code that no review mentions.
   - **The code is wrong** (the review states intended behaviour, marked `[confirmed]`): a triage line, verdict
     `bug`.
   - **The review is wrong or out of date** (marked `[code]` or `[observed]`, and the code is what was meant): a
     correction to the review, shown to the owner first; it goes in a light change.
   - **Not clear which is right:** a `[question]` in the review and a line in the index's "Questions".
   - **Code no review mentions:** one line under "Not yet checked" in the module's review, if it matters; drop it
     if it does not.
4. Add a row at the top of the "Drift checks" table in `docs/README.md`: date, modules checked, divergences found,
   and the triage IDs opened (or "none").
5. Run `node scripts/check-docs.mjs`.

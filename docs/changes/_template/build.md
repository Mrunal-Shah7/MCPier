# Build note: <title> (TR-nnn)

Branch `<type/name>`, from `<base>`. Built YYYY-MM-DD. <In the pull request's last commit: Merged as PR n.>

<!-- Required for every light, standard and full change, in the same pull request as the code.
     Nothing is added after the merge. -->

## Problem

<As people saw it. For a standard or full change, one line and a link to change.md or spec.md.>

## Cause

<For a bug: the cause with file and line. For a feature: what was missing.>

## Change

- **<App or module>:**
  - `<file>`: <what changed and why.>
- **Docs:** <system reviews, checklists updated.>

## How it was checked

- **Full check** (commit `<sha>`, <local or CI>, <n> minutes): <type check: clean. Unit tests: n passed. End-to-end: n
  passed. New tests: names.>
- **Hands-on** (<by the verifier or the builder; build, device or browser, backend, account>):
  - **<Journey>:** <what was done and what was seen.>
  - **The way back:** <delete, cancel, undo.>
  - **Awkward data:** <long, accented, empty.>
- **Run log:** <link, or "none">.
- Test data created was removed: <what, and how it was checked as gone>.

## Found while building

- <Fixed here, or opened as TR-nnn. "Nothing" if nothing.>

## Not checked

- <What nobody ran or saw, and why.>

## Way back

<How to undo it: revert the merge, migration down, rollback. What happens to data written meanwhile.>

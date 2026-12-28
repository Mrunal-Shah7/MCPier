# Spec: Export the call log

**Status:** Accepted (owner, 2026-12-28)
**Triage:** [TR-094](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-28
**Modules:** [06 call log and usage](../../system-review/06-call-log-and-usage.md)
**EGM review:** skipped (Claude, 2026-12-28): the owner asked for it to be finished in this run; a fresh reviewer reads the finished change instead

## Summary

The Calls page gets **Export…**: it saves the calls, or the searches, that the filters show. `mcpier calls export` does the same in a terminal.

## What will change

- **Calls page:** a button **Export…** beside the title, for the tab that is open. A dialog asks for the format, JSON or CSV,
  and for calls whether arguments and results go along: "Include arguments and results". That box is not ticked, and says that they can hold private data.
  "Export" saves `mcpier-calls-<date>.json` or `.csv`, or `mcpier-searches-…`.
- **What is in it:** every record that matches the filters, not only the page shown, newest first. The calls a script made are included, each with the script's id.
- **JSON:** `{ "format": "mcpier-calls", "exportedAt", "calls": [ … ] }`, each call as the API gives it; with bodies also `arguments` and `result`, each as
  `{ text, truncated }`. Searches: `mcpier-searches`, `searches`.
- **CSV:** a first line of names, one line for each record, UTF-8 with the mark that Excel needs.
- **API:** `GET /api/calls/export` and `GET /api/searches/export` with the filters of the lists, `format=json|csv` and for calls `bodies=true`.
- **CLI:** `mcpier calls export [file]` with `--format`, `--searches`, `--bodies`, `--since <time>`, `--until <time>`, `--server`, `--client`, `--tool`, `--outcome`,
  `--profile`, `--force`. Without a file it takes the name above; `-` writes to standard output. An existing file is not replaced without `--force`.

## What will not change

- **What is recorded,** for how long, and what is redacted before it is stored.
- **Images** in results stay in the dashboard; the export does not hold them.

## Rules and edge cases

- A cell that a spreadsheet would run as a formula (it begins with `=`, `+`, `-`, `@`, a tab or a line break) gets a `'` in front: a model or a server wrote that text.
- Nothing matches: a file with no records.
- When the database cannot be used, the answer is the one of the list.
- Calls made while it is written may be missing.

## Alternatives considered

- **Only what is on the page:** 50 rows are not the log.
- **A database copy:** holds everything, in a form that few can open.

## Risks and limits

- **Arguments and results are private data** in a file outside MCPier. The box is off, and says so.

## Acceptance criteria

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | Calls are exported with filters | Exactly the matching calls, more than one page of them, a script's own calls included | core test |
| AC-2 | JSON without and with bodies | It parses; bodies only when asked for | core test |
| AC-3 | CSV with quotes, commas, line breaks, accents and a formula | It reads back the same; the formula is defused | core test |
| AC-4 | Without a token | 401 | security review test |
| AC-5 | The dialog on both tabs | The link has the filters, format and choice | web test, walk |
| AC-6 | `mcpier calls export` to a new file, an existing one, `-` | Written; refused without `--force`; printed | CLI test |

## Concerns

None.

## Questions for the owner

None open. The owner left the details to Claude ("changes and fixes that i want you to finish in this run"); what was decided is above and in the build note.

## Revisions

None.

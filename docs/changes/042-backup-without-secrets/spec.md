# Spec: A backup with or without secrets

**Status:** Accepted (owner, 2026-12-28)
**Triage:** [TR-095](../../triage.md) · **Intent:** [intent.md](intent.md) · **Written:** 2026-12-28
**Modules:** [09 backup and restore](../../system-review/09-backup-and-restore.md)
**EGM review:** skipped (Claude, 2026-12-28): the owner asked for it to be finished in this run; a fresh reviewer reads the finished change instead

## Summary

**Back up** asks whether secrets go along. Without them the file names the secrets and holds no value, and no passphrase is asked for.

## What will change

- **Dashboard:** when the chosen servers use stored secrets, a box "Include their secrets (n), encrypted with a passphrase", ticked. Without the tick the
  passphrase fields go, and a line says "The file names them without their values. After a restore, add them on the Secrets page."
- **CLI:** `mcpier backup --no-secrets`.
- **API:** `secrets: false` in the request; left out it means true.
- **Values typed into a server's entry** instead of the secret store are part of the entry and stay in the file, as today. When a backup without secrets
  still holds some that look like credentials, the dashboard and the CLI name their places, never the values. They always say that what is typed into an
  entry is in the file as it is.

## What will not change

- **The file's format:** a secret that is not in it is already known, as "not in the backup". Any MCPier since 2.1.0 restores it.
- **Restore,** which already names the secrets that are missing and keeps those that are here.

## Rules and edge cases

- Servers without secrets: no box, as today no passphrase.
- A passphrase given together with `secrets: false` is not used.
- What looks like a credential goes by the name of a variable, header, argument or address parameter, and by a password in an address; OAuth client
  secrets count too.

## Alternatives considered

- **Taking typed-in values out as well:** the restored server would lack a value without saying which, and the entry would no longer be the one that was backed up.
- **Two files:** more to keep together.

## Risks and limits

- **A file without secrets may feel safe to publish.** Names, addresses, paths and typed-in values are still in it, and both places say so. What looks like
  a credential is named; that can miss some.

## Acceptance criteria

| ID | When | Then | Checked by |
|---|---|---|---|
| AC-1 | Backup with the box ticked, or nothing said | As before, passphrase included | existing tests |
| AC-2 | Without secrets | No passphrase is needed, no value is in the file, not even encrypted | core test |
| AC-3 | It is restored where the secrets are missing, and where they are there | They are named as missing; those here are kept | core test |
| AC-4 | A server holds a typed-in token | Its place is named, not its value | shared, CLI and web tests |
| AC-5 | The dialog, tick on and off | Fields and button follow | web test, walk |

## Concerns

None.

## Questions for the owner

None open. The owner left the details to Claude ("changes and fixes that i want you to finish in this run"); what was decided is above and in the build note.

## Revisions

None.

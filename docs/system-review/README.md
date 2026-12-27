# System review

The source of truth for how the product behaves, one document per module. Read the module's document before
changing it, and update it in the same pull request. Template: [_template.md](_template.md). Rules:
[SDLC-GUIDE.md, 7.7](../../SDLC-GUIDE.md#77-docssystem-reviewnn-modulemd-how-a-module-behaves).

## Marks

Every statement carries one mark:

- **[confirmed]**: intended behaviour, said by the owner or the team;
- **[observed]**: seen in the running product or a real request, not yet confirmed as intended;
- **[tested]**: held by an automated test (name it);
- **[code]**: read in the code, not run;
- **[question]**: looks wrong, or two parts disagree; listed under "Questions" and in the index.

When a question is answered, write the answer into the review, re-mark the statement, and remove the question
from `docs/README.md`.

## Modules

| # | Module | Code it covers |
|---|---|---|
| 01 | [Servers](01-servers.md) | `packages/core/src/{config-service,config-store}.ts`, `manager/`, `upstream/`, `icons/`, `gateway/routes.ts`, `gateway/account-routes.ts`; `apps/cli/src/commands/{server,account}.ts`; `apps/web/src/pages/{servers,add-server,server-detail}.tsx` |
| 02 | [Sign-in and secrets](02-sign-in-and-secrets.md) | `packages/core/src/oauth/`, `secrets/`, `platform/windows/secret-store.ts`, `gateway/oauth-*.ts`; `apps/cli/src/commands/{auth,secret}.ts`; `apps/web/src/pages/secrets.tsx`, `components/authorization.tsx` |
| 03 | [Client endpoint and meta-tools](03-client-endpoint-and-meta-tools.md) | `packages/core/src/meta/` (except `execute.ts`, `firewall.ts`), `gateway/mcp-endpoint.ts`, `manager/catalog.ts`; `apps/cli/src/commands/tools.ts`; `apps/web/src/pages/{tools,tester}.tsx` |
| 04 | [Code mode](04-code-mode.md) | `packages/core/src/code/`, `meta/execute.ts`; `apps/cli/src/commands/exec.ts`; Script mode in `apps/web/src/pages/tester.tsx` |
| 05 | [Approvals and firewall](05-approvals-and-firewall.md) | `packages/core/src/approvals/`, `meta/firewall.ts`, `gateway/approval-routes.ts`; `apps/web/src/components/approval-prompts.tsx` |
| 06 | [Call log and usage](06-call-log-and-usage.md) | `packages/core/src/store/`, `meta/recorder.ts`, `gateway/call-log-routes.ts`; `apps/web/src/pages/{call-log,usage}.tsx`, `components/{activity,call-detail,charts}.tsx` |
| 07 | [Profiles](07-profiles.md) | `packages/core/src/gateway/profile-routes.ts`, `meta/profiles.ts`; `packages/shared/src/profiles.ts`; `apps/cli/src/commands/profile.ts`; `apps/web/src/pages/profiles.tsx` |
| 08 | [Clients and registry](08-clients-and-registry.md) | `packages/core/src/clients/`, `registry/`, `gateway/{client,registry}-routes.ts`; `apps/cli/src/commands/{clients,connect,registry}.ts`; `apps/web/src/pages/{clients,client-import}.tsx`, `components/registry.tsx` |
| 09 | [Backup and restore](09-backup-and-restore.md) | `packages/core/src/backup/`, `gateway/backup-routes.ts`; `apps/cli/src/commands/backup.ts`; `apps/web/src/components/backup.tsx` |
| 10 | [Platform](10-platform.md) | `packages/core/src/gateway/` (the rest), `sessions.ts`, `admin-token.ts`, `data-dir.ts`, `update.ts`, `autostart.ts`, `install.ts`, `platform/`; `apps/cli/src/` (the rest, `bridge.ts`, `doctor/`); `apps/web/src/` shell and `pages/settings.tsx`; `scripts/` |
| 11 | [Website](11-website.md) | `apps/site/`, `.github/workflows/site.yml` |

Cutting across modules: `packages/shared/src/` holds each module's schema (named in its review); the `settings`
object in `config.json` is described in the module that owns each key.

## Status

Made on 2026-12-10 from the code, with SPEC.md (2.0.0, 2026-10-28) and README.md for intent where the code
agreed. Approvals, firewall, cards, accounts, backup and chat sign-in were merged after SPEC.md's last update and
are described from the code and README.md only. Every module except 05 was walked once by the smoke checklist on
2026-12-10 ([run](../runs/2026-12-10-smoke.md)); module 05 only had its settings seen. No module has its own
checklist yet.

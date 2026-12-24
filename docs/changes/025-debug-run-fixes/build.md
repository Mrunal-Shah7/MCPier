# Build note: The bugs of the debug run (TR-059 to TR-066, TR-068, TR-069)

Branch `fix/debug-run-59`, from `main` at `1f5e9e5`. Built 2026-12-24 and 2026-12-25.
Merged as PR 40 (merge `a824982`).

## Problem

A debug run over the code, a test gateway and the owner's own dashboard found 59 bugs. The owner asked for all of them
to be fixed ("Fix all 59"). This change fixes 55. The other four (3, 17, 18, 39) change what MCPier does and are
[change 026](../026-debug-run-behaviour/spec.md). The numbers are the ones in the list the owner was given; the tests carry them.

## Cause and change

**Servers (TR-059)**

- **5:** `ServerRuntime.stop()` closed only a connector that had finished connecting. It now closes the one being opened
  too, and `StdioConnector.close()` ends a process that is still starting.
- **6:** `restart()` started again without looking whether a stop came in between. It now does.
- **7:** a health check ran during a call, and one missed answer disconnected the server (66 times for GitHub in the owner's
  log). A server answering a call is not checked, and a missed check is made once more after 10 s before disconnecting.
- **23, 51:** `restartReferencing` restarted every server whose accounts use the secret, also stopped ones, and named
  disabled ones. It restarts only the connections that use it and are running, and answers those.
- **24:** the `server_status` event had no uptime; the dashboard now counts it from the status's own time.
- **29:** a legacy HTTP session that could not be opened again left the server "ready"; the connector now reports it lost.
- **53:** a removed server's or account's log files are deleted.

**Accounts and sign-in (TR-060)**

- **1:** `call_tool` left the account out when it was `default`, so the manager used the server's default account, past a
  profile's limit. It is always named.
- **16:** a registration the provider answers `invalid_client` or `unauthorized_client` for is dropped, one whose secret
  expired is not reused, and after two sign-ins in a row that never came back MCPier registers again.
- **19:** header names are merged ignoring case; saving one twice is refused (an old config with one still loads).
- **20:** deleting a server revokes and forgets its sign-ins, as removing an account did.
- **34:** an account's own `oauth` counts when it follows an OAuth server.

**Profiles and backup (TR-061)**

- **9:** a backup keeps a profile's account limits, under the new name for a renamed server.
- **10:** removing an account takes it out of profile rules. When it is the only account a profile may use, the removal is
  refused (409) and names the profile: dropping the limit would open the profile to the other accounts.
- **11:** deleting a server removes its account rule from profiles.

**Registry, icons and clients (TR-062)**

- **14:** an entry at `/mcp` is MCPier's only on MCPier's own port (or by its name).
- **31, 58:** update information names the registry entry it is about; a check that reached nothing is repeated in an hour.
- **32:** themed icons are `<server>.light.png`, which no server name can be.
- **37:** an update keeps the arguments and the command the user set.
- **46, 57:** the version list keeps the real latest version; the new secret's name fits the limit.
- **47:** several words are searched joined and by the longest one, keeping entries with every word.
- **52:** undoing the Apply that made a file removes the file, unless something else is in it.

**Search, call log and usage (TR-063)**

- **15:** the earlier period counts only when the log still holds all of it.
- **21:** symbols are not words. **22:** account and outcome filters include calls inside scripts, and "own account"
  leaves scripts out. **30:** a locked or unreachable database is left alone. **55:** `list_servers` names `execute` in
  code-only mode.

**CLI (TR-064)**

- **2:** the CLI talks to the gateway on the port it really uses (`runningPort`: `gateway.pid`, checked with the gateway's
  own status); `status` and `start` say how the new port comes into use.
- **27:** `connect` points at `mcpier apply`. **28:** `tools call` prints the server's question and exits 1; most
  servers refuse a caller that cannot answer, and that error now says in plain words what to do.

**Dashboard forms (TR-065)**

- **8:** Change sign-in shows the stored client and keeps its secret. **12:** Settings keeps edits when a switch or
  another tab changes something, and shows changes made elsewhere as saved. **13:** Settings, Add server and the profile
  editor ask before leaving with changes, also through quick search.
- **36:** an optional registry value left as it came is not saved. **38:** Paste JSON goes on with the servers not saved.
- **40:** secret fields are masked text fields, so a browser takes no form for a sign-in. **41:** a name that exists says so,
  and the button says Replace. **42:** the tick is cleared on every way out.
- **43, 59:** Run waits for valid JSON; a cleared list text is an empty text.
- **44, 45:** what the JSON tab changed is saved with the form; a cleared time limit goes back to the default.
- **48:** the Add page is `/servers/+new`; `/servers/new` still leads there unless a server is named "new".
- **50:** the import list stays while the next preview loads. **54:** Enter opens the backup; singular and plural, in
  `mcpier backup` too.
- **TR-068:** Run in Try a tool did nothing when pressed within 0.3 s of typing: it trusted the check of the text before.
  It no longer goes by that old answer; the gateway refuses what does not fit.
- **TR-069:** a live call that arrived while its list was being fetched was taken off again by the older answer. The list
  is now fetched once more after such an answer (`catchUpAfterFetch` in `lib/call-log.ts`).

**Dashboard layout and live updates (TR-066)**

- **4:** all tabs share one event stream (`lib/shared-events.ts`: a Web Lock and a BroadcastChannel); the next tab takes
  over when the one holding it closes. **33:** the gateway drops an unanswered approval on time and says so.
- **25:** quick search opens empty and scrolls to the choice. **26:** the search box keeps its height; a card's chart sits
  beside its text. **35:** an error while drawing shows a message in the page (`error-boundary.tsx`); a backup without a
  profiles list opens. **49:** a new page starts at its top. **56:** the Calls charts follow the profile, and are left
  out for ranges they do not have.

## How it was checked

- **Commands** (the whole branch, with change 026): type check, lint, format and docs check: clean. Full suite on
  2026-12-25: 1837 passed, 3 failed, 5 skipped. The three are script tests whose fixture server has 300 ms to answer; on
  the busy machine its tool list came back empty. They pass alone (38 passed).
- **Browser tests under load** (four busy processes beside them): six runs, 5e passed in all. In one of them the last
  check counted four "401" answers after signing out where it allows two: requests already on their way.
- **New tests:** `packages/core/test/debug-run.test.ts` (20), `apps/web/test/debug-run.test.tsx` (16),
  `apps/cli/test/port-change.test.ts` (2), and one block each in `backup`, `usage` and `client-service`. Run on the old
  code, all 20 gateway tests and 13 of the then 15 dashboard tests failed; the two others were the event-stream test (it
  tests a new file) and 24, tightened since. The CLI, backup, usage and client tests, 8 and the new 24 were not run on the old code.
- **Added on 2026-12-25,** for the fixes that had no test: 28, 29, 50, 54, 55, 56, 57 (in `commands`, `connectors`, `clients`,
  `backup`, `meta-tools`, `call-log`, `registry`) and TR-068 and TR-069. Those of TR-068 and TR-069
  were run without their fix, and failed.
- **Tests changed on purpose:** `connect-search` (27), `clients-commands` (52), `icons` (32), `backup.test.tsx` and `backup-commands` (54).
- **Hands-on** (test gateway on 47811 with fixture servers and a fake secret store, built-in browser):
  - **Many tabs:** eight open tabs, a request answered in 49 ms, every tab live, another took over when the first closed.
  - **The way back:** a server enabled in one tab and disabled in another showed so everywhere.
  - **Enter in the restore dialog (54):** opened a real backup file made with `mcpier backup`.
  - **Also seen:** 12, 13, 24, 25, 26, 41, 46, 47, 48, 49 and the masked field of 40, at 1280 x 560 and 1000 x 700.
- Test data removed: the gateway stopped and its folder deleted; the owner's gateway was not touched.

## Found while building

- The dashboard tests' random failures (TR-016) came from Testing Library's one-second wait: with five seconds in
  `apps/web/test/setup.ts`, 25 of 26 failures of one run went away and the last was a real wording change.
- Under load, browser test 5e (a call appears live) failed now and then. Two causes found by reading and fixed: TR-069,
  and a tab whose event stream opens late (more than 0.25 s after the page) now fetches its data again.
- Adding an account also overwrote an existing secret of the same name; it now takes a free name.
- The Settings bar said a port change restarts MCPier; it does not, and the text now says so.

## Not checked

- Signing in at a real OAuth provider, and the "client forgotten" page of a real one (16).
- That Chrome's own password manager stays away (40): shown as a masked text field in the built-in browser; the owner's
  Chrome shows it only after an update.
- Writing the real Claude Desktop, Codex or Claude Code files.

## Way back

Revert the merge. No database migration. Themed icon files are fetched again under either name.

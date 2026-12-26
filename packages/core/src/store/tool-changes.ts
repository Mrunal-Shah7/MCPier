import {
  type ChangeCounts,
  type ChangeEntry,
  type ChangeState,
  type ChangeWarning,
  type MarkSeenResponse,
} from '@mcpier/shared';
import type { Logger } from '../logger.js';
import { scanDefinition } from '../meta/firewall.js';
import type { Tool } from '../upstream/types.js';
import type { Db } from './database.js';
import { definitionFrom, versionKey, versionsOf } from './tool-versions.js';

/** The kind of thing these rows are about. Change 028 adds skills and instructions. */
const KIND = 'tool';

/**
 * How many tools that came and went without ever being seen are kept for a server. A server that makes
 * up new names at every listing would fill the database with them; the newest are enough to show it.
 */
export const MAX_PASSING_TOOLS = 100;

/** One row of `seen_versions`. The versions are JSON (`versionsOf`). */
interface Row {
  name: string;
  seen: string | null;
  latest: string | null;
  between_version: string | null;
  warned_version: string | null;
  warning: string | null;
  state: ChangeState | null;
  times: number;
  revision: number;
  found_at: number | null;
  changed_at: number | null;
}

/** What a listing is compared with. The other versions are read only to be shown. */
type Compared = Pick<Row, 'name' | 'seen' | 'latest' | 'state' | 'times' | 'found_at'>;

function stateOf(seen: string | null, latest: string | null): ChangeState {
  if (seen === latest) return 'back';
  if (seen === null) return 'new';
  return latest === null ? 'gone' : 'changed';
}

const iso = (ms: number | null) => new Date(ms ?? 0).toISOString();

/** What is listed for a server, before any setting is applied. */
export type RawCounts = Omit<ChangeCounts, 'silenced'>;

/**
 * The version of each tool the owner has seen and the latest one, in `mcpier.db`, and the list of
 * tools where they differ (change 029). Knows nothing of settings: the manager applies those.
 */
export class ToolChanges {
  private readonly countCache = new Map<string, RawCounts>();
  private readonly statements;

  constructor(
    private readonly db: Db,
    private readonly logger: Logger,
    private readonly now: () => number = Date.now,
  ) {
    this.statements = {
      compared: db.prepare(
        `SELECT name, seen, latest, state, times, found_at FROM seen_versions
         WHERE server = ? AND kind = '${KIND}'`,
      ),
      listed: db.prepare(
        `SELECT * FROM seen_versions WHERE server = ? AND kind = '${KIND}' AND state IS NOT NULL`,
      ),
      started: db.prepare(`SELECT 1 FROM seen_lists WHERE server = ? AND kind = '${KIND}'`),
      // Over every kind, so one number covers all that a server lists.
      revision: db.prepare('SELECT MAX(revision) AS revision FROM seen_lists WHERE server = ?'),
      setRevision: db.prepare(
        `INSERT INTO seen_lists (server, kind, revision) VALUES (?, '${KIND}', ?)
         ON CONFLICT (server, kind) DO UPDATE SET revision = excluded.revision`,
      ),
      addSeen: db.prepare(
        `INSERT OR IGNORE INTO seen_versions (server, kind, name, seen, latest) VALUES (?, '${KIND}', ?, ?, ?)`,
      ),
      // The version before becomes the one in between, and is remembered when it had a warning.
      put: db.prepare(
        `INSERT INTO seen_versions (server, kind, name, latest, warning, state, times, revision, found_at,
           changed_at)
         VALUES (@server, '${KIND}', @name, @latest, @warning, @state, @times, @revision, @found_at, @changed_at)
         ON CONFLICT (server, kind, name) DO UPDATE SET
           between_version = seen_versions.latest,
           warned_version = CASE WHEN seen_versions.warning IS NOT NULL THEN seen_versions.latest
                                 ELSE seen_versions.warned_version END,
           latest = excluded.latest, warning = excluded.warning, state = excluded.state,
           times = excluded.times, revision = excluded.revision, found_at = excluded.found_at,
           changed_at = excluded.changed_at`,
      ),
      dropPassing: db.prepare(
        `DELETE FROM seen_versions WHERE server = @server AND kind = '${KIND}' AND name IN (
           SELECT name FROM seen_versions
           WHERE server = @server AND kind = '${KIND}' AND seen IS NULL AND latest IS NULL
           ORDER BY changed_at DESC, name LIMIT -1 OFFSET ${MAX_PASSING_TOOLS})`,
      ),
      markable: db.prepare(
        `SELECT name, state FROM seen_versions
         WHERE server = ? AND kind = '${KIND}' AND state IS NOT NULL AND revision <= ? ORDER BY name`,
      ),
      dropGone: db.prepare(
        `DELETE FROM seen_versions
         WHERE server = ? AND kind = '${KIND}' AND state IS NOT NULL AND revision <= ? AND latest IS NULL`,
      ),
      mark: db.prepare(
        `UPDATE seen_versions SET seen = latest, state = NULL, times = 0, between_version = NULL,
           warned_version = NULL, warning = NULL
         WHERE server = ? AND kind = '${KIND}' AND state IS NOT NULL AND revision <= ?`,
      ),
      left: db.prepare(
        `SELECT COUNT(*) AS n FROM seen_versions WHERE server = ? AND kind = '${KIND}' AND state IS NOT NULL`,
      ),
      counts: db.prepare(
        `SELECT COALESCE(SUM(state IN ('changed', 'back')), 0) AS changed,
                COALESCE(SUM(state = 'new'), 0) AS added,
                COALESCE(SUM(state = 'gone'), 0) AS removed,
                COALESCE(SUM(warning IS NOT NULL OR warned_version IS NOT NULL), 0) AS warned
         FROM seen_versions WHERE server = ? AND state IS NOT NULL`,
      ),
      servers: db.prepare('SELECT server FROM seen_lists UNION SELECT server FROM seen_versions'),
      forgetLists: db.prepare('DELETE FROM seen_lists WHERE server = ?'),
      forgetVersions: db.prepare('DELETE FROM seen_versions WHERE server = ?'),
    };
  }

  /**
   * Compares a listing with the latest versions kept. True when it changed something the owner has not
   * seen; false for a server's first listing (its starting point), when nothing changed, and when it
   * failed. Never throws: it runs inside a tool listing, which must reach the agents whatever happens here.
   */
  record(server: string, tools: readonly Tool[]): boolean {
    try {
      const listed = versionsOf(tools);
      const found = this.db.transaction(() => this.compare(server, listed))();
      if (!found) return false;
      this.countCache.delete(server);
      this.logger.info({ server, ...found }, 'Tools changed');
      return true;
    } catch (error) {
      this.countCache.delete(server);
      this.logger.warn(
        { server, err: { message: (error as Error).message } },
        'Could not compare the tools with the ones seen before',
      );
      return false;
    }
  }

  /** Writes what a listing changed; how much, or undefined when there was nothing to list. */
  private compare(
    server: string,
    listed: ReadonlyMap<string, string>,
  ): { changed: number; added: number; removed: number } | undefined {
    if (!this.statements.started.get(server)) {
      this.statements.setRevision.run(server, this.revision(server));
      for (const [name, json] of listed) this.statements.addSeen.run(server, name, json, json);
      return undefined;
    }
    const rows = new Map((this.statements.compared.all(server) as Compared[]).map((row) => [row.name, row]));
    const revision = this.revision(server) + 1;
    const now = this.now();
    const found = { changed: 0, added: 0, removed: 0 };
    const change = (name: string, row: Compared | undefined, latest: string | null) => {
      // The name is read too: the model sees it, whatever characters it holds.
      const warning = latest === null ? undefined : scanDefinition([name, definitionFrom(latest)]);
      this.statements.put.run({
        server,
        name,
        latest,
        warning: warning ? JSON.stringify(warning) : null,
        state: stateOf(versionKey(row?.seen ?? null), versionKey(latest)),
        times: (row?.times ?? 0) + 1,
        revision,
        found_at: row?.state ? row.found_at : now,
        changed_at: now,
      });
      if (latest === null) found.removed++;
      else if (row?.latest) found.changed++;
      else found.added++;
    };
    for (const [name, json] of listed) {
      const row = rows.get(name);
      if (row && row.latest !== null && (row.latest === json || versionKey(row.latest) === versionKey(json)))
        continue;
      change(name, row, json);
    }
    for (const [name, row] of rows) {
      // One that was gone already is not counted again.
      if (row.latest !== null && !listed.has(name)) change(name, row, null);
    }
    if (found.changed + found.added + found.removed === 0) return undefined;
    this.statements.dropPassing.run({ server });
    this.statements.setRevision.run(server, revision);
    return found;
  }

  private revision(server: string): number {
    return (this.statements.revision.get(server) as { revision: number | null }).revision ?? 0;
  }

  /** A server's list, newest change first, with every warning (settings are the manager's). */
  list(server: string): { revision: number; entries: ChangeEntry[] } {
    const rows = this.statements.listed.all(server) as Row[];
    rows.sort((a, b) => (b.changed_at ?? 0) - (a.changed_at ?? 0) || a.name.localeCompare(b.name));
    return {
      revision: this.revision(server),
      entries: rows.map((row) => {
        const earlier = row.warned_version === null ? undefined : definitionFrom(row.warned_version);
        const earlierWarning = earlier && scanDefinition([row.name, earlier]);
        return {
          name: row.name,
          state: row.state!,
          foundAt: iso(row.found_at),
          changedAt: iso(row.changed_at),
          times: row.times,
          ...(row.seen !== null ? { before: definitionFrom(row.seen) } : {}),
          ...(row.latest !== null ? { after: definitionFrom(row.latest) } : {}),
          ...(row.state === 'back' && row.between_version !== null
            ? { between: definitionFrom(row.between_version) }
            : {}),
          ...(row.warning !== null ? { warning: JSON.parse(row.warning) as ChangeWarning } : {}),
          ...(earlier && earlierWarning
            ? { earlierWarning: { version: earlier, warning: earlierWarning } }
            : {}),
        };
      }),
    };
  }

  /** How much is listed for a server. Kept in memory: a server's summary is read on every call. */
  counts(server: string): RawCounts {
    let counts = this.countCache.get(server);
    if (!counts) {
      try {
        counts = this.statements.counts.get(server) as RawCounts;
      } catch (error) {
        this.logger.warn(
          { server, err: { message: (error as Error).message } },
          'Could not count the tool changes',
        );
        return { changed: 0, added: 0, removed: 0, warned: 0 };
      }
      this.countCache.set(server, counts);
    }
    return counts;
  }

  /** Marks as seen what the list showed at `revision`; what changed again since stays listed. */
  markSeen(server: string, revision: number): MarkSeenResponse {
    const answer = this.db.transaction(() => {
      const marked = this.statements.markable.all(server, revision) as MarkSeenResponse['marked'];
      this.statements.dropGone.run(server, revision);
      this.statements.mark.run(server, revision);
      return { marked, left: (this.statements.left.get(server) as { n: number }).n };
    })();
    this.countCache.delete(server);
    return answer;
  }

  /** Forgets a removed server: one added later under its name starts afresh. */
  forget(server: string): void {
    this.countCache.delete(server);
    try {
      this.db.transaction(() => {
        this.statements.forgetLists.run(server);
        this.statements.forgetVersions.run(server);
      })();
    } catch (error) {
      this.logger.warn(
        { server, err: { message: (error as Error).message } },
        'Could not forget the tools of a removed server',
      );
    }
  }

  /** Forgets every server but these (servers removed from config.json while MCPier was off). */
  keepOnly(names: readonly string[]): void {
    const kept = new Set(names);
    try {
      const known = this.statements.servers.all() as { server: string }[];
      for (const { server } of known) if (!kept.has(server)) this.forget(server);
    } catch (error) {
      this.logger.warn({ err: { message: (error as Error).message } }, 'Could not tidy the tool versions');
    }
  }
}

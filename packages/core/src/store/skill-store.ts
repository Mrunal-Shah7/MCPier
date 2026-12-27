import type { ChangeWarning, SkillFinding } from '@mcpier/shared';
import type { Logger } from '../logger.js';
import type { SkillList } from '../skills/entries.js';
import type { Db } from './database.js';

/** What was last known of a server's own account. */
export interface StoredSkills {
  list?: SkillList;
  instructions?: string;
  instructionsWarning?: ChangeWarning;
}

/** Where the skill service keeps its knowledge between runs. */
export interface SkillStore {
  /** Every server's, at start. Rows of any other server are deleted. */
  loadAll(servers: readonly string[]): {
    skills: Map<string, StoredSkills>;
    /** By server, then skill; oldest first. */
    findings: Map<string, Map<string, SkillFinding>>;
  };
  saveList(server: string, list: SkillList): void;
  saveInstructions(server: string, text: string | undefined, warning: ChangeWarning | undefined): void;
  saveFinding(server: string, skill: string, finding: SkillFinding): void;
  deleteFinding(server: string, skill: string): void;
  forget(server: string): void;
}

/**
 * The skills and instructions each server last sent, and what the firewall found in them, in `mcpier.db`
 * (migration 9). Nothing here throws: without the database the service goes on from memory.
 */
export class SqliteSkillStore implements SkillStore {
  private readonly statements;

  constructor(
    db: Db,
    private readonly logger: Logger,
    private readonly now: () => number = Date.now,
  ) {
    this.statements = {
      cached: db.prepare('SELECT * FROM skill_cache'),
      found: db.prepare('SELECT * FROM skill_findings ORDER BY found_at, skill'),
      list: db.prepare(
        `INSERT INTO skill_cache (server, listing) VALUES (?, ?)
         ON CONFLICT (server) DO UPDATE SET listing = excluded.listing`,
      ),
      instructions: db.prepare(
        `INSERT INTO skill_cache (server, instructions, instructions_warning) VALUES (?, ?, ?)
         ON CONFLICT (server) DO UPDATE SET instructions = excluded.instructions,
           instructions_warning = excluded.instructions_warning`,
      ),
      finding: db.prepare(
        `INSERT OR REPLACE INTO skill_findings (server, skill, file, warning, found_at) VALUES (?, ?, ?, ?, ?)`,
      ),
      dropFinding: db.prepare('DELETE FROM skill_findings WHERE server = ? AND skill = ?'),
      forgetCache: db.prepare('DELETE FROM skill_cache WHERE server = ?'),
      forgetFindings: db.prepare('DELETE FROM skill_findings WHERE server = ?'),
    };
  }

  private safely<T>(what: string, server: string | undefined, run: () => T): T | undefined {
    try {
      return run();
    } catch (error) {
      this.logger.warn(
        { ...(server ? { server } : {}), err: { message: (error as Error).message } },
        `Could not ${what} the skills`,
      );
      return undefined;
    }
  }

  loadAll(servers: readonly string[]): ReturnType<SkillStore['loadAll']> {
    const known = new Set(servers);
    const skills = new Map<string, StoredSkills>();
    const findings = new Map<string, Map<string, SkillFinding>>();
    this.safely('read', undefined, () => {
      const gone = new Set<string>();
      const parse = <T>(json: string | null): T | undefined => {
        try {
          return json === null ? undefined : (JSON.parse(json) as T);
        } catch {
          return undefined; // the next listing replaces it
        }
      };
      for (const row of this.statements.cached.all() as {
        server: string;
        listing: string | null;
        instructions: string | null;
        instructions_warning: string | null;
      }[]) {
        if (!known.has(row.server)) {
          gone.add(row.server);
          continue;
        }
        const list = parse<SkillList>(row.listing);
        const warning = parse<ChangeWarning>(row.instructions_warning);
        skills.set(row.server, {
          ...(list ? { list } : {}),
          ...(row.instructions !== null ? { instructions: row.instructions } : {}),
          ...(warning ? { instructionsWarning: warning } : {}),
        });
      }
      for (const row of this.statements.found.all() as {
        server: string;
        skill: string;
        file: string;
        warning: string;
      }[]) {
        const warning = parse<ChangeWarning>(row.warning);
        if (!known.has(row.server)) gone.add(row.server);
        else if (warning) {
          let own = findings.get(row.server);
          if (!own) findings.set(row.server, (own = new Map()));
          own.set(row.skill, { file: row.file, warning });
        }
      }
      for (const server of gone) this.forget(server);
    });
    return { skills, findings };
  }

  saveList(server: string, list: SkillList): void {
    this.safely('store', server, () => this.statements.list.run(server, JSON.stringify(list)));
  }

  saveInstructions(server: string, text: string | undefined, warning: ChangeWarning | undefined): void {
    this.safely('store', server, () =>
      this.statements.instructions.run(server, text ?? null, warning ? JSON.stringify(warning) : null),
    );
  }

  saveFinding(server: string, skill: string, finding: SkillFinding): void {
    this.safely('store', server, () =>
      this.statements.finding.run(server, skill, finding.file, JSON.stringify(finding.warning), this.now()),
    );
  }

  deleteFinding(server: string, skill: string): void {
    this.safely('store', server, () => this.statements.dropFinding.run(server, skill));
  }

  forget(server: string): void {
    this.safely('forget', server, () => {
      this.statements.forgetCache.run(server);
      this.statements.forgetFindings.run(server);
    });
  }
}

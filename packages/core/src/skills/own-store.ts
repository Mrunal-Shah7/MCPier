// The files of the owner's skills on disk (change 034): one JSON file for each skill, with every file of it
// inside. So no path of a skill ever becomes a path on this computer, where it could be a reserved name,
// differ from another only in case, or lead out of the folder.
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { FileSecurity } from '../platform/index.js';
import type { SkillFiles } from './own-files.js';

const PREFIX = 'skill-';

export class OwnSkillStore {
  constructor(
    private readonly dir: string,
    private readonly security: Pick<FileSecurity, 'replaceFile'>,
  ) {}

  private file(name: string): string {
    return join(this.dir, `${PREFIX}${name}.json`);
  }

  /** Undefined when they are not there or cannot be read. */
  load(name: string): SkillFiles | undefined {
    try {
      const { files } = JSON.parse(readFileSync(this.file(name), 'utf8')) as {
        files: Record<string, string>;
      };
      return new Map(Object.entries(files).map(([path, data]) => [path, Buffer.from(data, 'base64')]));
    } catch {
      return undefined;
    }
  }

  save(name: string, files: SkillFiles): void {
    mkdirSync(this.dir, { recursive: true });
    const all = Object.fromEntries([...files].map(([path, data]) => [path, data.toString('base64')]));
    this.security.replaceFile(
      this.file(name),
      Buffer.from(JSON.stringify({ version: 1, files: all }), 'utf8'),
    );
  }

  remove(name: string): void {
    rmSync(this.file(name), { force: true });
  }
}

import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  lstatSync,
  promises as fs,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { FileAccess, FileSecurity } from '../types.js';

/** Where a file really is: the target of a symbolic link, which is refused when it does not exist. */
export function linkTarget(path: string): string {
  try {
    if (!lstatSync(path).isSymbolicLink()) return path;
  } catch {
    return path;
  }
  try {
    return realpathSync(path);
  } catch {
    throw new Error(`${path} is a link to ${readlinkSync(path)}, which does not exist.`);
  }
}

/**
 * A new temporary file beside the file, then a rename into place. A link stays a link: its target
 * is replaced. The file keeps its mode, and is never readable by others in between.
 */
export function replaceFile(path: string, bytes: Buffer): void {
  const file = linkTarget(path);
  const temp = join(dirname(file), `.${basename(file)}.mcpier-${randomBytes(4).toString('hex')}.tmp`);
  try {
    writeFileSync(temp, bytes, { mode: 0o600, flag: 'wx' });
    const before = statSync(file, { throwIfNoEntry: false });
    if (before) chmodSync(temp, before.mode & 0o777);
    renameSync(temp, file);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

export const linuxFileSecurity: FileSecurity = {
  checkEveryStart: true,
  replaceFile,

  async restrictToCurrentUser(path: string, kind: 'file' | 'directory'): Promise<void> {
    const mode = kind === 'directory' ? 0o700 : 0o600;
    let problem: string | undefined;
    try {
      await fs.chmod(path, mode);
      // Some mounts accept a mode and change nothing.
      const now = (await fs.stat(path)).mode & 0o777;
      if (now !== mode) problem = `its mode stays ${now.toString(8)}`;
    } catch (error) {
      problem = (error as Error).message;
    }
    if (problem) throw new Error(`Could not restrict access to ${path}: ${problem}`);
  },

  async describeAccess(path: string): Promise<FileAccess> {
    const { mode, uid } = await fs.stat(path);
    const others = [
      ...(uid !== process.getuid!() ? [`its owner (user ${uid})`] : []),
      ...(mode & 0o070 ? ['its group'] : []),
      ...(mode & 0o007 ? ['every user'] : []),
    ];
    return { restricted: others.length === 0, others, protectedFromInheritance: true };
  },
};

import { randomBytes } from 'node:crypto';
import { renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

/** A new temporary file in the same folder, then a rename into place (a retry or two if it is busy). */
export function replaceFile(file: string, bytes: Buffer): void {
  const temp = join(dirname(file), `.${basename(file)}.mcpier-${randomBytes(4).toString('hex')}.tmp`);
  writeFileSync(temp, bytes);
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(temp, file);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= 5 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) {
        try {
          unlinkSync(temp);
        } catch {
          // Already gone.
        }
        throw error;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

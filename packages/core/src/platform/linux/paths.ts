// Paths on Linux differ when their letters' case differs.
import { posix } from 'node:path';

export function samePath(a: string, b: string): boolean {
  return a === b;
}

/** `path` is `parent` or below it; both are resolved first. */
export function isInside(path: string, parent: string): boolean {
  const a = posix.resolve(path);
  const b = posix.resolve(parent);
  return a === b || a.startsWith(b.endsWith('/') ? b : `${b}/`);
}

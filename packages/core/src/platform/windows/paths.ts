// Paths compare as Windows does: case and slashes do not matter.
import { resolve, sep } from 'node:path';

export function samePath(a: string, b: string): boolean {
  return a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase();
}

/** `path` is `parent` or below it; both are resolved first. */
export function isInside(path: string, parent: string): boolean {
  const a = resolve(path).toLowerCase();
  const b = resolve(parent).toLowerCase();
  return a === b || a.startsWith(b.endsWith(sep) ? b : b + sep);
}

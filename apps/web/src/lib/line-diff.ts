// Which lines of two texts differ, for the side-by-side view of a changed tool.

/** Above this product of line counts nothing is marked: the table would take too much memory. */
export const MAX_DIFF_CELLS = 4_000_000;

export interface MarkedLine {
  text: string;
  changed: boolean;
}

/** Both texts by line, with the lines outside their longest common subsequence marked as changed. */
export function changedLines(before: string, after: string): { before: MarkedLine[]; after: MarkedLine[] } {
  const a = before.split('\n');
  const b = after.split('\n');
  const all = (lines: string[], changed: boolean) => lines.map((text) => ({ text, changed }));
  if (a.length * b.length > MAX_DIFF_CELLS) return { before: all(a, false), after: all(b, false) };
  // lengths[i][j]: the longest common subsequence of a from i and b from j, in one flat table.
  const width = b.length + 1;
  const lengths = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lengths[i * width + j] =
        a[i] === b[j]
          ? lengths[(i + 1) * width + j + 1]! + 1
          : Math.max(lengths[(i + 1) * width + j]!, lengths[i * width + j + 1]!);
  const left = all(a, true);
  const right = all(b, true);
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) left[i++]!.changed = right[j++]!.changed = false;
    else if (lengths[(i + 1) * width + j]! >= lengths[i * width + j + 1]!) i++;
    else j++;
  }
  return { before: left, after: right };
}

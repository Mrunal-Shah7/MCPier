import { revealHidden, type ServerSummary, type UpdateStatus } from '@mcpier/shared';

/** A plain-text table with a header row; columns padded to their widest cell. */
export function table(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const widths = headers.map((header, column) =>
    Math.max(header.length, ...rows.map((row) => (row[column] ?? '').length)),
  );
  const line = (cells: readonly string[]) =>
    cells
      .map((cell, column) => (column === cells.length - 1 ? cell : cell.padEnd(widths[column]!)))
      .join('  ')
      .trimEnd();
  return [line(headers), ...rows.map(line)].join('\n');
}

/** First line of a text, cut to `max` characters with an ellipsis. */
export function shorten(text: string | undefined, max = 60): string {
  if (!text) return '';
  const first = text.split('\n')[0]!.trim();
  return first.length > max ? `${first.slice(0, max - 1)}…` : first;
}

export function statusLine(server: ServerSummary): string {
  const detail = server.status.detail ? `: ${server.status.detail}` : '';
  return `${server.name} is ${server.status.state}${detail}`;
}

/** Prints a JSON value for `--json`. */
export function printJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

/**
 * JSON with every invisible and control character escaped, for text that may come from someone else:
 * JSON itself leaves some that a terminal acts on (U+007F to U+009F) or that reorder what is shown.
 */
export function jsonSafe(value: unknown, indent?: number): string {
  return JSON.stringify(value, null, indent).replace(/[^\n\x20-\x7E]/gu, (char) =>
    revealHidden(char) === char
      ? char
      : Array.from(
          { length: char.length },
          (_, i) => `\\u${char.charCodeAt(i).toString(16).padStart(4, '0')}`,
        ).join(''),
  );
}

/** `printJson` for text that may come from someone else (`jsonSafe`). */
export function printJsonSafe(value: unknown): void {
  console.log(jsonSafe(value, 2));
}

/** The update line of `mcpier status` and `mcpier doctor`, with the command for the install mode. */
export function updateLine(update: UpdateStatus): string {
  if (!update.enabled) {
    return update.note ?? 'Update checks are off (turn them on in Settings, or set "updateCheck": true).';
  }
  if (update.available && update.latest) {
    return `MCPier ${update.latest} is available (this is ${update.current}). To update: ${update.install?.possible ? 'mcpier update' : update.command}`;
  }
  if (update.checkedAt) {
    return `MCPier ${update.current} is up to date (checked ${new Date(update.checkedAt).toLocaleString()}).`;
  }
  return 'MCPier has not checked for updates yet.';
}

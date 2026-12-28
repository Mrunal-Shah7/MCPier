// The call log and the search log as a file (change 041): JSON for a program, CSV for a spreadsheet.
// Records are read a page at a time while the file is written, so a long log never fills the memory.
import {
  type CallExportFormat,
  type CallListItem,
  type ExportedCall,
  type SearchSummary,
} from '@mcpier/shared';
import type { CallFilter, CallLog, SearchFilter } from './call-log.js';

/** With bodies a call can hold 128 KB. */
const PAGE = 200;
const PAGE_WITH_BODIES = 25;

/** Excel takes a file without this mark for one of an older encoding. */
const BYTE_ORDER_MARK = '\uFEFF';

type Cell = string | number | boolean | undefined;

/**
 * One cell. The text comes from models and servers: what a spreadsheet would run as a formula gets a `'`
 * in front. `;` and tabs are quoted too: some spreadsheets take them for the end of a cell.
 */
function csvCell(value: Cell): string {
  if (value === undefined) return '';
  if (typeof value !== 'string') return String(value);
  const text = /^[=+\-@\t\r\n]/.test(value) ? `'${value}` : value;
  return /[",;\t\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
const csvLine = (cells: readonly Cell[]) => `${cells.map(csvCell).join(',')}\r\n`;

const kindOf = (call: CallListItem) =>
  call.script
    ? 'script'
    : call.skill !== undefined
      ? 'skill'
      : call.parentId !== undefined
        ? 'in script'
        : 'tool';

const CALL_COLUMNS: [name: string, of: (call: ExportedCall) => Cell][] = [
  ['id', (call) => call.id],
  ['time', (call) => call.at],
  ['client', (call) => call.client.name],
  ['client version', (call) => call.client.version],
  ['kind', kindOf],
  ['tool', (call) => call.tool],
  ['server', (call) => call.server],
  ['account', (call) => call.account],
  ['profile', (call) => call.profile],
  ['outcome', (call) => call.outcome],
  ['duration ms', (call) => call.durationMs],
  ['result bytes', (call) => call.resultBytes],
  ['estimated tokens', (call) => call.estimatedTokens],
  ['error', (call) => call.errorMessage ?? call.errorText],
  ['error code', (call) => call.errorCode],
  ['script id', (call) => call.parentId],
  ['skill file', (call) => call.skill],
];
const BODY_COLUMNS: typeof CALL_COLUMNS = [
  ['arguments', (call) => call.arguments?.text],
  ['arguments cut', (call) => call.arguments?.truncated],
  ['result', (call) => call.result?.text],
  ['result cut', (call) => call.result?.truncated],
];
const SEARCH_COLUMNS: [name: string, of: (search: SearchSummary) => Cell][] = [
  ['id', (search) => search.id],
  ['time', (search) => search.at],
  ['client', (search) => search.client.name],
  ['client version', (search) => search.client.version],
  ['query', (search) => search.query],
  ['server', (search) => search.server],
  ['profile', (search) => search.profile],
  ['results', (search) => search.results.join(' ')],
  ['result count', (search) => search.resultCount],
  ['duration ms', (search) => search.durationMs],
  ['follow-up', (search) => search.followup],
  ['called tool', (search) => search.calledTool],
  ['rank', (search) => search.rank],
  ['script id', (search) => search.parentId],
];

function* written<T>(
  pages: Iterable<T[]>,
  format: CallExportFormat,
  columns: [string, (record: T) => Cell][],
  head: { format: string; exportedAt: string },
  member: string,
): Generator<string> {
  if (format === 'csv') {
    yield BYTE_ORDER_MARK + csvLine(columns.map(([name]) => name));
    for (const page of pages)
      yield page.map((record) => csvLine(columns.map(([, of]) => of(record)))).join('');
    return;
  }
  yield `${JSON.stringify(head).slice(0, -1)},${JSON.stringify(member)}:[`;
  let first = true;
  for (const page of pages) {
    yield page
      .map((record) => {
        const comma = first ? '' : ',';
        first = false;
        return `${comma}\n${JSON.stringify(record)}`;
      })
      .join('');
  }
  yield '\n]}\n';
}

/** The calls that match, newest first, with the calls that scripts made. */
export function exportCalls(
  log: CallLog,
  filter: CallFilter,
  options: { format: CallExportFormat; bodies: boolean; exportedAt: string },
): Generator<string> {
  function* pages(): Generator<ExportedCall[]> {
    let cursor: string | undefined;
    do {
      const page = log.listCalls({
        ...filter,
        inner: true,
        limit: options.bodies ? PAGE_WITH_BODIES : PAGE,
        ...(cursor ? { cursor } : {}),
      });
      const bodies = options.bodies ? log.bodiesOf(page.calls.map(({ id }) => id)) : undefined;
      yield page.calls.map((call) => ({ ...call, ...bodies?.get(call.id) }));
      cursor = page.nextCursor;
    } while (cursor);
  }
  return written(
    pages(),
    options.format,
    options.bodies ? [...CALL_COLUMNS, ...BODY_COLUMNS] : CALL_COLUMNS,
    { format: 'mcpier-calls', exportedAt: options.exportedAt },
    'calls',
  );
}

/** The searches that match, newest first. */
export function exportSearches(
  log: CallLog,
  filter: SearchFilter,
  options: { format: CallExportFormat; exportedAt: string },
): Generator<string> {
  function* pages(): Generator<SearchSummary[]> {
    let cursor: string | undefined;
    do {
      const page = log.listSearches({ ...filter, limit: PAGE, ...(cursor ? { cursor } : {}) });
      yield page.searches;
      cursor = page.nextCursor;
    } while (cursor);
  }
  return written(
    pages(),
    options.format,
    SEARCH_COLUMNS,
    { format: 'mcpier-searches', exportedAt: options.exportedAt },
    'searches',
  );
}

/** What is written, as a stream that takes the next page when the reader wants more. */
export function textStream(parts: Generator<string>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        for (;;) {
          const { done, value } = parts.next();
          if (done) return controller.close();
          // An empty piece would not count as an answer to this pull.
          if (value) return controller.enqueue(encoder.encode(value));
        }
      },
      cancel() {
        parts.return(undefined);
      },
    },
    { highWaterMark: 1 },
  );
}

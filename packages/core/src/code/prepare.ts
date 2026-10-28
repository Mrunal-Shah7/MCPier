// Turning a model's script into JavaScript QuickJS runs (Sprint 9, decision records D-098, D-099).
// Two forms are accepted: the body of an async function (top-level `await`, `return` gives the
// result), or one `async () => { … }` arrow function expression, which is called. TypeScript types
// are stripped by amaro (the stripper Node itself embeds) in strip-only mode, which replaces them
// with spaces, so every line and column stays where it was. Positions in errors are mapped back
// to the model's own code; a syntax error never quotes the code.
import { createRequire } from 'node:module';

interface AmaroError {
  code?: string;
  message?: string;
  startLine?: number;
  startColumn?: number;
}

const amaro = createRequire(import.meta.url)('amaro') as {
  transformSync(code: string, options: { mode: 'strip-only' }): { code: string };
};

/** The file name the script runs under; stack frames with it are the model's code. */
export const SCRIPT_FILENAME = 'script.ts';

/** A position in the model's code, 1-based. */
export interface ScriptPosition {
  line: number;
  column: number;
}

export interface PreparedScript {
  /** JavaScript that evaluates to a promise of the script's result. */
  source: string;
  form: 'body' | 'arrow';
  /** Maps a position in `source` back to the model's code. */
  toModel(position: ScriptPosition): ScriptPosition;
}

export type PrepareResult =
  { ok: true; script: PreparedScript } | { ok: false; error: { message: string } & Partial<ScriptPosition> };

/** Leading whitespace and comments, then `async` and an arrow head: `async () =>`, `async (x) =>`, `async x =>`. */
const ARROW_HEAD =
  /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*async\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]*)?=>/;

function strip(code: string): { ok: true; code: string } | { ok: false; error: AmaroError } {
  try {
    return { ok: true, code: amaro.transformSync(code, { mode: 'strip-only' }).code };
  } catch (error) {
    return { ok: false, error: error as AmaroError };
  }
}

/** A short reason for a syntax error, without any code (amaro's message never quotes it; its snippet does). */
function reason(error: AmaroError): string {
  const message = (error.message ?? 'the code cannot be read').split('\n')[0]!.trim();
  return message.length > 200 ? `${message.slice(0, 199)}…` : message;
}

export function prepareScript(code: string): PrepareResult {
  // One arrow function expression: it must read as a single expression on its own.
  if (ARROW_HEAD.test(code)) {
    const stripped = strip(`(${code}\n)`);
    if (stripped.ok) {
      return {
        ok: true,
        script: {
          source: `${stripped.code}()`,
          form: 'arrow',
          // Only the opening parenthesis was added, on the first line.
          toModel: ({ line, column }) => ({ line, column: line === 1 ? Math.max(1, column - 1) : column }),
        },
      };
    }
  }
  // The body of an async function: one wrapper line above, one below.
  const stripped = strip(`(async () => {\n${code}\n})()`);
  const toModel = ({ line, column }: ScriptPosition): ScriptPosition => ({
    line: Math.max(1, line - 1),
    column,
  });
  if (!stripped.ok) {
    const at =
      typeof stripped.error.startLine === 'number' && typeof stripped.error.startColumn === 'number'
        ? toModel({ line: stripped.error.startLine, column: stripped.error.startColumn + 1 })
        : undefined;
    return { ok: false, error: { message: reason(stripped.error), ...(at ?? {}) } };
  }
  return { ok: true, script: { source: stripped.code, form: 'body', toModel } };
}

/** The first position of the model's code in a QuickJS stack (`at … (script.ts:3:7)`). */
export function positionInStack(stack: unknown): ScriptPosition | undefined {
  if (typeof stack !== 'string') return undefined;
  const match = new RegExp(`${SCRIPT_FILENAME.replace('.', '\\.')}:(\\d+):(\\d+)`).exec(stack);
  return match ? { line: Number(match[1]), column: Number(match[2]) } : undefined;
}

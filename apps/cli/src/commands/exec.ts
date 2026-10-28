// `mcpier exec` (Sprint 9, decision record D-107): runs a script through the gateway as the Tester's
// Script mode does (`execute`, era admin, client mcpier-cli), from a file or standard input.
import { readFileSync } from 'node:fs';
import {
  CODE_API_PATHS,
  DEFAULT_PROFILE,
  type RunScriptRequest,
  type RunScriptResponse,
} from '@mcpier/shared';
import { connectApi } from '../api.js';
import { CliError } from '../errors.js';

/** Standard input to the end (a pipe or a redirected file). */
async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) {
    throw new CliError('No script given.', {
      hint: 'Give a file (mcpier exec script.ts), or pipe the script in (cat script.ts | mcpier exec).',
    });
  }
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks).toString('utf8');
}

export async function execCommand(
  file: string | undefined,
  options: { profile?: string; json?: boolean },
): Promise<number> {
  let code: string;
  if (file === undefined || file === '-') code = await readStdin();
  else {
    try {
      code = readFileSync(file, 'utf8');
    } catch (error) {
      throw new CliError(`Cannot read ${file}: ${(error as NodeJS.ErrnoException).code ?? 'error'}.`);
    }
  }
  if (!code.trim()) throw new CliError('The script is empty.');
  const api = await connectApi();
  const body: RunScriptRequest = {
    code,
    ...(options.profile && options.profile !== DEFAULT_PROFILE ? { profile: options.profile } : {}),
  };
  const run = await api.request<RunScriptResponse>('POST', CODE_API_PATHS.run, body);
  if (options.json) {
    console.log(JSON.stringify(run, null, 2));
    return run.isError ? 1 : 0;
  }
  (run.isError ? console.error : console.log)(run.text);
  const calls = run.structured.toolCalls.length;
  const kept = run.keptOutTokens ? `, ~${run.keptOutTokens} tokens kept out of context` : '';
  console.error(
    `(${run.durationMs} ms, ${calls} tool ${calls === 1 ? 'call' : 'calls'}${kept}; call log id ${run.callId})`,
  );
  return run.isError ? 1 : 0;
}

// `mcpier settings` (Sprint 9): show the gateway's settings, and change one, the code mode settings
// included (`codeMode.exposure`, `codeMode.maxToolCalls`). Changes go through the gateway, which
// validates them with the shared schema and writes config.json (it is the only writer).
import { DASHBOARD_API_PATHS, type SettingsResponse, type SettingsUpdateResponse } from '@mcpier/shared';
import { connectApi } from '../api.js';
import { CliError } from '../errors.js';

/** `true`, `12`, `null`, `["a"]` as JSON; anything else as text. */
function parseValue(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export async function settingsShow(options: { json?: boolean }): Promise<number> {
  const api = await connectApi();
  const { settings } = await api.request<SettingsResponse>('GET', DASHBOARD_API_PATHS.settings);
  console.log(JSON.stringify(options.json ? { settings } : settings, null, 2));
  return 0;
}

/**
 * `mcpier settings set <key> <value>`: a top-level key (`resultSizeLimitKb`) or one level down
 * (`codeMode.exposure`). The rest of that object is kept.
 */
export async function settingsSet(key: string, value: string, options: { json?: boolean }): Promise<number> {
  const parts = key.split('.');
  if (parts.length > 2 || parts.some((part) => !/^[A-Za-z][A-Za-z0-9]*$/.test(part))) {
    throw new CliError(`"${key}" is not a setting name.`, {
      hint: 'Use a name such as resultSizeLimitKb or codeMode.exposure (see: mcpier settings).',
    });
  }
  const api = await connectApi();
  const parsed = parseValue(value);
  let patch: Record<string, unknown>;
  if (parts.length === 1) patch = { [key]: parsed };
  else {
    const { settings } = await api.request<SettingsResponse>('GET', DASHBOARD_API_PATHS.settings);
    const current = (settings as Record<string, unknown>)[parts[0]!];
    const base = current && typeof current === 'object' && !Array.isArray(current) ? current : {};
    patch = { [parts[0]!]: { ...base, [parts[1]!]: parsed } };
  }
  const answer = await api.request<SettingsUpdateResponse>('PATCH', DASHBOARD_API_PATHS.settings, patch);
  if (options.json) {
    console.log(JSON.stringify(answer, null, 2));
    return 0;
  }
  console.log(`Saved ${key} = ${JSON.stringify(parsed)}.`);
  for (const note of answer.notes) console.log(note);
  if (parts[0] === 'codeMode' && parts[1] === 'exposure') {
    console.log('Clients that cached the tool list may need to reconnect to see the change.');
  }
  return 0;
}

// `mcpier settings` (Sprint 9): show the gateway's settings, and change one, the code mode settings
// included (`codeMode.exposure`, `codeMode.maxToolCalls`). Changes go through the gateway, which
// validates them with the shared schema and writes config.json (it is the only writer).
import {
  DASHBOARD_API_PATHS,
  isMetaTextName,
  type SettingsResponse,
  type SettingsUpdateResponse,
} from '@mcpier/shared';
import { connectApi } from '../api.js';
import { CliError } from '../errors.js';
import { jsonSafe, printJsonSafe } from '../format.js';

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
  printJsonSafe(options.json ? { settings } : settings);
  return 0;
}

/**
 * `mcpier settings set <key> <value>`: a top-level key (`resultSizeLimitKb`) or one level down
 * (`codeMode.exposure`). The rest of that object is kept. A text for the model
 * (`metaDescriptions.search_tools`) is taken as it is written, except `null`, which brings MCPier's own back.
 */
export async function settingsSet(key: string, value: string, options: { json?: boolean }): Promise<number> {
  const parts = key.split('.');
  if (parts.length > 2 || parts.some((part) => !/^[A-Za-z][A-Za-z0-9_]*$/.test(part))) {
    throw new CliError(`"${key}" is not a setting name.`, {
      hint: 'Use a name such as resultSizeLimitKb or codeMode.exposure (see: mcpier settings).',
    });
  }
  const api = await connectApi();
  const text = parts[0] === 'metaDescriptions' ? parts[1] : undefined;
  const parsed = text !== undefined ? (value === 'null' ? null : value) : parseValue(value);
  let patch: Record<string, unknown>;
  if (parts.length === 1) patch = { [key]: parsed };
  // The gateway merges the texts one by one, so only this one is sent.
  else if (text !== undefined) patch = { metaDescriptions: { [text]: parsed } };
  else {
    const { settings } = await api.request<SettingsResponse>('GET', DASHBOARD_API_PATHS.settings);
    const current = (settings as Record<string, unknown>)[parts[0]!];
    const base = current && typeof current === 'object' && !Array.isArray(current) ? current : {};
    patch = { [parts[0]!]: { ...base, [parts[1]!]: parsed } };
  }
  const answer = await api.request<SettingsUpdateResponse>('PATCH', DASHBOARD_API_PATHS.settings, patch);
  if (options.json) {
    printJsonSafe(answer);
    return 0;
  }
  // The texts are merged and tidied by the gateway: what it answers is what is stored.
  const texts = answer.settings.metaDescriptions ?? {};
  const saved =
    text !== undefined
      ? Object.hasOwn(texts, text)
        ? texts[text]
        : null
      : key === 'metaDescriptions'
        ? (answer.settings.metaDescriptions ?? null)
        : parsed;
  console.log(`Saved ${key} = ${jsonSafe(saved)}.`);
  for (const note of answer.notes) console.log(note);
  if (text !== undefined && !isMetaTextName(text)) {
    if (parsed !== null) console.log(`MCPier has no text called ${text}; it is kept and not used.`);
  } else if (parts[0] === 'metaDescriptions' || (parts[0] === 'codeMode' && parts[1] === 'exposure')) {
    console.log('Clients that cached the tool list may need to reconnect to see the change.');
  }
  return 0;
}

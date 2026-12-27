// Which entries in a client's file are MCPier's, and their state (Sprint 10, decisions 3 and 4;
// decision record D-109). An entry is MCPier's when its name follows the rule (`mcpier`,
// `mcpier-<profile>`) or when it points at MCPier: a URL on 127.0.0.1 or localhost whose path is
// `/mcp` or `/mcp/p/<name>`, or a command that runs MCPier's CLI with `stdio` or `bridge`.
import { existsSync } from 'node:fs';
import {
  DEFAULT_PROFILE,
  PACKAGE_NAME,
  SYSTEM_WORDS,
  type ClientEntrySpec,
  type ClientEntryStatus,
} from '@mcpier/shared';
import { getPlatform } from '../platform/index.js';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const PROFILE_PATH = /^\/mcp\/p\/([a-z0-9-]+)\/?$/;
const NAME_RULE = /^mcpier(?:-([a-z0-9-]+))?$/;
/** `npx -y mcpier-gateway@2`, and the 1.2.0 package `mcpier@1`. */
const NPX_SPEC = /^(mcpier-gateway|mcpier)@(\S+)$/;

type Entry = Record<string, unknown>;

const isEntry = (value: unknown): value is Entry =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

/** The Cline CLI keeps an entry's address or command one level down, under `transport`. */
export const withoutTransportLevel = (entry: Entry): Entry => {
  if (!isEntry(entry.transport)) return entry;
  const { transport, ...rest } = entry;
  return { ...rest, ...transport };
};

export interface McpierTarget {
  /** How the entry reaches MCPier. */
  via: 'http' | 'bridge';
  profile: string;
  port?: number;
}

/**
 * Where an entry points, when it points at MCPier. Any local MCP server may live at `/mcp`, so that
 * path alone counts only on MCPier's own port (`port`; left out, any port counts). The profile path
 * and the bridge are MCPier's alone.
 */
export function pointsAtMcpier(raw: unknown, port?: number): McpierTarget | undefined {
  if (!isEntry(raw)) return undefined;
  const value = withoutTransportLevel(raw);
  const url =
    typeof value.url === 'string'
      ? value.url
      : typeof value.serverUrl === 'string'
        ? value.serverUrl
        : undefined;
  if (url !== undefined) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return undefined;
    }
    if (!/^https?:$/.test(parsed.protocol) || !LOCAL_HOSTS.has(parsed.hostname)) return undefined;
    const at = Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80));
    if (parsed.pathname === '/mcp' || parsed.pathname === '/mcp/')
      return port === undefined || at === port
        ? { via: 'http', profile: DEFAULT_PROFILE, port: at }
        : undefined;
    const profile = PROFILE_PATH.exec(parsed.pathname)?.[1];
    return profile ? { via: 'http', profile, port: at } : undefined;
  }
  // OpenCode writes the command and its arguments as one list.
  const [first, ...rest] = strings(value.command);
  const command = typeof value.command === 'string' ? value.command : first;
  if (command === undefined) return undefined;
  const args = typeof value.command === 'string' ? strings(value.args) : rest;
  const verb = args.findIndex((arg) => arg === 'stdio' || arg === 'bridge');
  if (verb === -1) return undefined;
  const runsMcpier =
    /[\\/]mcpier\.js$/i.test(command) ||
    args.slice(0, verb).some((arg) => /(^|[\\/])mcpier\.js$/i.test(arg) || NPX_SPEC.test(arg));
  if (!runsMcpier) return undefined;
  const flag = args.indexOf('--profile', verb);
  const profile = flag !== -1 ? args[flag + 1] : undefined;
  return { via: 'bridge', profile: profile ?? DEFAULT_PROFILE };
}

/** The profile an entry's name stands for (`mcpier` → default, `mcpier-work` → work). */
export function profileFromName(name: string): string | undefined {
  const match = NAME_RULE.exec(name);
  if (!match) return undefined;
  return match[1] ?? DEFAULT_PROFILE;
}

export function entryName(profile: string): string {
  return profile === DEFAULT_PROFILE ? 'mcpier' : `mcpier-${profile}`;
}

export interface Recognised {
  name: string;
  value: unknown;
  profile: string;
  /** Recognised by what it points at, under a name that is not MCPier's for its profile. */
  otherName: boolean;
}

/** MCPier's entries among a file's entries (`port`: the one MCPier listens on, see `pointsAtMcpier`). */
export function recognise(entries: Map<string, { value: unknown }>, port?: number): Recognised[] {
  const out: Recognised[] = [];
  for (const [name, { value }] of entries) {
    const target = pointsAtMcpier(value, port);
    const byName = profileFromName(name);
    if (!target && byName === undefined) continue;
    const profile = target?.profile ?? byName!;
    out.push({ name, value, profile, otherName: entryName(profile) !== name });
  }
  return out;
}

const samePath = (a: string, b: string) => getPlatform().samePath(a, b);

function majorOf(version: string): string {
  return version.split('.')[0]!;
}

/**
 * How an entry differs from what the generator gives now, one short line each (empty: set up).
 * Paths are shown; nothing else from the entry is.
 */
export function differences(raw: unknown, expected: ClientEntrySpec['value']): string[] {
  if (!isEntry(raw)) return ['is not an object'];
  const actual = withoutTransportLevel(raw);
  const reasons: string[] = [];
  if (typeof expected.url === 'string') {
    if (typeof actual.url !== 'string' && typeof actual.serverUrl === 'string')
      return ['has its address in "serverUrl"; it belongs in "url"'];
    if (typeof actual.url !== 'string')
      return ['uses the stdio bridge; MCPier now gives this client the HTTP endpoint'];
    if (actual.url !== expected.url) {
      const now = new URL(expected.url);
      let was: URL | undefined;
      try {
        was = new URL(actual.url);
      } catch {
        was = undefined;
      }
      if (was && was.port !== now.port)
        reasons.push(`uses port ${was.port || '(none)'}; MCPier uses ${now.port}`);
      else reasons.push(`uses ${actual.url} instead of ${expected.url}`);
    }
    if (expected.type !== undefined && actual.type !== expected.type) {
      reasons.push(`needs "type": "${String(expected.type)}"`);
    }
    // Devin's word for the type; without it an address is HTTP.
    if (expected.transport !== undefined && ![undefined, expected.transport].includes(actual.transport)) {
      reasons.push(`needs "transport": "${String(expected.transport)}"`);
    }
    return reasons;
  }
  const command = typeof actual.command === 'string' ? actual.command : undefined;
  if (command === undefined) return ['uses the HTTP endpoint; MCPier now gives this client the stdio bridge'];
  const args = strings(actual.args);
  const wantedCommand = String(expected.command);
  const wantedArgs = strings(expected.args);
  const npxNow = wantedArgs.map((arg) => NPX_SPEC.exec(arg)).find(Boolean);
  const npxWas = args.map((arg) => NPX_SPEC.exec(arg)).find(Boolean);
  if (npxWas && npxWas[1] === 'mcpier')
    reasons.push(`runs the old package ${npxWas[0]}; MCPier is now ${PACKAGE_NAME}`);
  else if (npxWas && npxNow && majorOf(npxWas[2]!) !== majorOf(npxNow[2]!)) {
    reasons.push(`pins ${npxWas[0]}; this MCPier is ${npxNow[0]}`);
  } else if (Boolean(npxWas) !== Boolean(npxNow)) {
    reasons.push(
      npxNow
        ? `runs MCPier with ${SYSTEM_WORDS[getPlatform().system].node}; this MCPier runs through npx`
        : 'runs MCPier through npx; this MCPier is installed',
    );
  } else if (!npxNow) {
    if (!samePath(command, wantedCommand)) {
      reasons.push(
        existsSync(command)
          ? `runs ${command} instead of ${wantedCommand}`
          : `runs ${command}, which does not exist`,
      );
    }
    const script = args.find((arg) => /mcpier\.js$/i.test(arg));
    const wantedScript = wantedArgs.find((arg) => /mcpier\.js$/i.test(arg));
    if (script && wantedScript && !samePath(script, wantedScript)) {
      reasons.push(
        existsSync(script)
          ? `points at another install (${script})`
          : `points at ${script}, which does not exist`,
      );
    }
  }
  if (reasons.length === 0) {
    const verbAt = (list: string[]) => list.findIndex((arg) => arg === 'stdio' || arg === 'bridge');
    const tail = (list: string[]) => list.slice(Math.max(verbAt(list), 0) + 1);
    const sameTail = JSON.stringify(tail(args)) === JSON.stringify(tail(wantedArgs));
    const sameLength = args.length === wantedArgs.length;
    const sameEach =
      sameLength &&
      args.every(
        (arg, index) =>
          samePath(arg, wantedArgs[index]!) || (arg === 'bridge' && wantedArgs[index] === 'stdio'),
      );
    if (!sameTail || !sameEach)
      reasons.push(`runs ${['', ...args].join(' ').trim() || 'nothing'} instead of the bridge MCPier gives`);
  }
  return reasons;
}

export interface StateInputs {
  /** Recognised entries of the file. */
  recognised: Recognised[];
  /** What the generator gives now, per profile; a string says why it cannot be computed. */
  expected: (profile: string) => ClientEntrySpec | string;
  /** Whether a named profile exists. */
  profileExists: (profile: string) => boolean;
}

/** The state of each recognised entry, plus `missing` for the default profile when it has none. */
export function entryStates(inputs: StateInputs): ClientEntryStatus[] {
  const out: ClientEntryStatus[] = [];
  for (const entry of inputs.recognised) {
    const base = { name: entry.name, profile: entry.profile, otherName: entry.otherName };
    if (entry.profile !== DEFAULT_PROFILE && !inputs.profileExists(entry.profile)) {
      out.push({ ...base, state: 'outdated', reasons: [`the profile "${entry.profile}" no longer exists`] });
      continue;
    }
    const expected = inputs.expected(entry.profile);
    if (typeof expected === 'string') {
      out.push({ ...base, state: 'outdated', reasons: [expected] });
      continue;
    }
    const reasons = differences(entry.value, expected.value);
    out.push({ ...base, state: reasons.length === 0 ? 'set_up' : 'outdated', reasons });
  }
  if (!out.some((entry) => entry.profile === DEFAULT_PROFILE)) {
    out.unshift({
      name: 'mcpier',
      profile: DEFAULT_PROFILE,
      state: 'missing',
      reasons: [],
      otherName: false,
    });
  }
  return out;
}

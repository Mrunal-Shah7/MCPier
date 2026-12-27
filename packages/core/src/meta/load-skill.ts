// Reading a server's skill for a client (change 028): `load_skill` for every client, and the native way
// for those that know the Skills extension. Both read through the skill service, say the same when a
// file is not to be had, and leave one row each in the call log.
import {
  DEFAULT_ACCOUNT,
  DEFAULT_PROFILE,
  FIREWALL_RULE_LABELS,
  OWN_SKILLS,
  skillSourceUrl,
  formatImageSize,
  fullToolName,
  revealName,
  skillId,
  splitSkillId,
} from '@mcpier/shared';
import type { CallToolResult } from '../upstream/types.js';
import { formatMs } from '../upstream/types.js';
import { parseNativeUri, SKILL_MANIFEST } from '../skills/entries.js';
import type { OfferedSkill, SkillRead, SkillRefusal } from '../skills/service.js';
import { notReadyMessage, statusOf, type Caller, type MetaToolContext } from './meta-tools.js';
import type { CallOutcomeKind } from './recorder.js';
import { MiniSearchRanker, type SearchCandidate } from './search.js';
import { truncateResult } from './truncate.js';

const size = (bytes: number) => (bytes < 1024 ? `${bytes} bytes` : formatImageSize(bytes));

/** Skills as the tools' ranker takes them, so that a query matches both by one rule. */
export const skillCandidates = (offered: readonly OfferedSkill[]): SearchCandidate[] =>
  offered.map(({ server, own, serverDescription, serverStatus, skill }) => ({
    tool: {
      fullName: skillId(server, skill.name),
      // One of the owner's for a server is found with that server's tools.
      server: own?.server ?? server,
      name: skill.name,
      description: skill.description,
      inputSchema: {},
      enabled: true,
      available: serverStatus === 'ready',
    },
    ...(serverDescription ? { serverDescription } : {}),
    serverStatus,
  }));

const ranker = new MiniSearchRanker();

/** Skills on offer that match a query, best first; the first of a server by name without one. */
export function matchSkills(
  ctx: MetaToolContext,
  input: { query: string; server?: string; profile?: string; limit: number; loose?: boolean },
): SearchCandidate['tool'][] {
  const candidates = skillCandidates(ctx.skills?.offered(input.profile) ?? []);
  const inScope = ({ tool }: SearchCandidate) => !input.server || tool.server === input.server;
  const found = input.query
    ? ranker
        .rank(input.query, candidates, ctx.settings().searchWeights, input.loose ? { loose: true } : {})
        .map(({ candidate }) => candidate)
    : candidates;
  return found
    .filter(inScope)
    .slice(0, input.limit)
    .map(({ tool }) => tool);
}

const OUTCOMES: Record<SkillRefusal['why'], CallOutcomeKind> = {
  unknown: 'not_found',
  no_file: 'not_found',
  server_disabled: 'disabled',
  off: 'disabled',
  firewall: 'disabled',
  not_ready: 'not_ready',
  mismatch: 'failed',
  secret: 'failed',
  failed: 'failed',
  timeout: 'timeout',
  cancelled: 'cancelled',
};

/** What a refusal says, to the model and to the owner alike. */
export function refusalText(
  ctx: MetaToolContext,
  id: string,
  refusal: SkillRefusal,
  profile?: string,
): string {
  const { server = '', file = SKILL_MANIFEST } = refusal;
  const shown = revealName(file);
  switch (refusal.why) {
    case 'unknown': {
      const near = matchSkills(ctx, { query: id, limit: 3, loose: true, ...(profile ? { profile } : {}) });
      const names = near.map((tool) => tool.fullName).join(', ');
      return `There is no skill ${revealName(id)}.${names ? ` Did you mean: ${names}?` : ''}`;
    }
    case 'server_disabled':
      return `The server "${server}" is disabled in MCPier. Its skills cannot be read until the user enables it.`;
    case 'off':
      return `The skill ${id} is switched off in MCPier. The user can switch it on.`;
    case 'firewall': {
      const what = refusal.warning.rules.map((rule) => FIREWALL_RULE_LABELS[rule]).join('; ');
      return (
        `The skill ${id} is switched off in MCPier: its text looks written to steer the model (${what}). ` +
        'The user can read it and switch it on.'
      );
    }
    case 'no_file':
      return `The skill ${id} has no file ${shown}. Its files: ${refusal.files.map(revealName).join(', ')}.`;
    case 'not_ready': {
      const account = ctx.manager.skillAccount(server);
      const { state, detail } = statusOf(ctx, server, account);
      const link = state === 'needs_auth' ? ctx.signInLink?.(server, account) : undefined;
      return notReadyMessage(server, state, detail, link, account);
    }
    case 'mismatch':
      return `MCPier did not pass on ${shown} of the skill ${id}: it does not match what the server listed.`;
    case 'secret':
      return `MCPier did not pass on ${shown} of the skill ${id}: it holds a secret value of this server.`;
    case 'timeout': {
      const { timeoutMs } = ctx.manager.entry(server);
      return `The server "${server}" did not send ${shown} of the skill ${id} within ${formatMs(timeoutMs)}.`;
    }
    case 'cancelled':
      return `Reading the skill ${id} was cancelled.`;
    case 'failed':
      // The server's own words may be in it: one line, marked, and short.
      return `MCPier could not read ${shown} of the skill ${id}. The connection or the server said: "${revealName(refusal.message).slice(0, 200)}"`;
  }
}

/** Reads one file for a client and records it, whatever comes of it. */
async function readFor(
  ctx: MetaToolContext,
  id: string,
  path: string,
  caller: Caller,
): Promise<{ read: SkillRead } | { refusal: SkillRefusal; text: string }> {
  const started = performance.now();
  const at = new Date().toISOString();
  const parts = splitSkillId(id);
  const answer: SkillRead | SkillRefusal =
    parts && ctx.skills
      ? await ctx.skills.read(parts.server, parts.skill, path, {
          ...(caller.profile ? { profile: caller.profile } : {}),
          ...(caller.signal ? { signal: caller.signal } : {}),
        })
      : { why: 'unknown' };
  const refused = 'why' in answer ? answer : undefined;
  // In the log the owner's skill stands with the server it is for, if any.
  const server =
    answer.server !== OWN_SKILLS ? answer.server : 'own' in answer ? answer.own?.server : undefined;
  const text = refused && refusalText(ctx, id, refused, caller.profile);
  const read = refused ? undefined : (answer as SkillRead);
  ctx.recorder.toolCalled({
    at,
    client: caller.client,
    era: caller.era,
    tool: id.slice(0, 200),
    ...(server ? { server } : {}),
    skill: (read?.file.path ?? refused?.file ?? path).slice(0, 1000),
    durationMs: Math.round(performance.now() - started),
    outcome: !refused ? 'ok' : refused.why === 'firewall' && refused.now ? 'blocked' : OUTCOMES[refused.why],
    resultBytes: read ? read.content.bytes.length : 0,
    ...(text ? { errorText: text } : {}),
    ...(read?.account && read.account !== DEFAULT_ACCOUNT ? { account: read.account } : {}),
    ...(caller.profile && caller.profile !== DEFAULT_PROFILE ? { profile: caller.profile } : {}),
  });
  return refused ? { refusal: refused, text: text! } : { read: read! };
}

export interface LoadSkillInput {
  /** `<server>:<skill>`, from `search_tools`. */
  skill: string;
  file?: string;
}

/** `load_skill`: a skill's text, under a header that says who wrote it. */
export async function loadSkill(
  ctx: MetaToolContext,
  input: LoadSkillInput,
  caller: Caller,
): Promise<CallToolResult> {
  const answer = await readFor(ctx, input.skill, input.file ?? SKILL_MANIFEST, caller);
  if ('refusal' in answer) return { content: [{ type: 'text', text: answer.text }], isError: true };
  const { server, own, skill, file, content } = answer.read;
  if (content.text === undefined) {
    const kind = [content.mimeType && revealName(content.mimeType), size(content.bytes.length)]
      .filter(Boolean)
      .join(', ');
    const text = `${revealName(file.path)} is a binary file (${kind}). load_skill gives only its size.`;
    return { content: [{ type: 'text', text }] };
  }
  const others = skill.files.filter((each) => each !== file);
  const about = own ? own.server : server;
  const header = [
    `Skill ${skillId(server, skill.name)}, file ${revealName(file.path)}. ${
      own
        ? `Added to MCPier by the user${own.source ? `, taken from ${skillSourceUrl(own.source)}` : ''}.`
        : `Written by the server "${server}", not by the user.`
    }`,
    about === undefined
      ? 'Where it names a tool, find its full name here with search_tools.'
      : `Where it names one of ${own ? `the server "${about}"'s` : "this server's"} tools, the full name here is ${fullToolName(about, '<tool>')}.`,
    ...(others.length > 0
      ? [
          `Other files (read one with load_skill and "file"): ${others.map((each) => `${revealName(each.path)} (${size(each.size)})`).join(', ')}`,
        ]
      : []),
  ].join('\n');
  return truncateResult(
    {
      content: [
        { type: 'text', text: header },
        { type: 'text', text: content.text },
      ],
    },
    ctx.settings().resultSizeLimitKb,
  ).result;
}

/** A skill file a native client asked for and does not get. */
export class SkillReadError extends Error {
  constructor(
    message: string,
    readonly kind: 'not_found' | 'failed',
  ) {
    super(message);
    this.name = 'SkillReadError';
  }
}

/** The native way: the file exactly as the server sent it, under MCPier's address. */
export async function readNativeSkill(
  ctx: MetaToolContext,
  uri: string,
  caller: Caller,
): Promise<{ contents: Record<string, unknown>[] }> {
  const at = parseNativeUri(uri);
  if (!at) throw new SkillReadError(`There is no skill at ${uri}.`, 'not_found');
  const answer = await readFor(ctx, skillId(at.server, at.skill), at.path, caller);
  if ('refusal' in answer) {
    const { why } = answer.refusal;
    throw new SkillReadError(answer.text, why === 'unknown' || why === 'no_file' ? 'not_found' : 'failed');
  }
  const { bytes, asText, text, mimeType } = answer.read.content;
  return {
    contents: [
      {
        uri,
        ...(mimeType !== undefined ? { mimeType } : {}),
        ...(asText ? { text } : { blob: bytes.toString('base64') }),
      },
    ],
  };
}

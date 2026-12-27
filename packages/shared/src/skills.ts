// Skills and instructions that come with MCP servers (change 028). A skill is a folder of instructions a
// server publishes; MCPier offers it natively and through load_skill. All its text is the server's.
import { z } from 'zod';
import type { ChangeWarning } from './changes.js';

/** `skillSwitches` on a server entry: the owner's own choices, by skill name. */
export const SkillSwitchesSchema = z.record(
  z.string().min(1, { error: 'must not be empty' }),
  z.enum(['on', 'off'], { error: 'must be "on" or "off"' }),
);
export type SkillSwitches = z.infer<typeof SkillSwitchesSchema>;

/** Skills a search shows above the tools, at most. */
export const SKILL_SEARCH_LIMIT = 3;
/** How much of a server's instructions `list_servers` passes on, in characters. */
export const SERVER_INSTRUCTIONS_LIMIT = 2000;

/** What a skill is called everywhere: `github:issue-triage`. */
export const skillId = (server: string, skill: string): string => `${server}:${skill}`;

/** Server names never hold a colon. */
export function splitSkillId(id: string): { server: string; skill: string } | undefined {
  const at = id.indexOf(':');
  return at > 0 && at < id.length - 1 ? { server: id.slice(0, at), skill: id.slice(at + 1) } : undefined;
}

export type SkillState = 'on' | 'off_by_owner' | 'off_by_firewall';

/** What the firewall found in a skill, and in which of its files. */
export interface SkillFinding {
  file: string;
  warning: ChangeWarning;
}

export interface SkillInfo {
  id: string;
  name: string;
  description: string;
  state: SkillState;
  /** Also while the owner has the skill On. Absent while the firewall does not read this server. */
  finding?: SkillFinding;
  /** SKILL.md first, then by path. */
  files: { path: string; size: number; digest: string }[];
  /** Why the default profile's native list leaves it out (load_skill reaches it); absent when it is there. */
  notNative?: { reason: 'name_taken'; by: string } | { reason: 'list_full' };
}

/** `GET /api/servers/:name/skills` */
export interface ServerSkillsResponse {
  server: string;
  /** Skills and instructions of this server are offered at all (`offerSkills`). */
  offer: boolean;
  /** By name. */
  skills: SkillInfo[];
  /** Listed by the server, but not something MCPier can offer. */
  unsupported: { name: string; reason: string }[];
  /**
   * What the server says of its use, in full. `cut`: clients get the first 2,000 characters. With a
   * `warning` clients get none of it.
   */
  instructions?: { text: string; cut: boolean; warning?: ChangeWarning };
}

/** `PATCH /api/servers/:name/skills`: the whole server's, or one skill's switch. */
export const SkillSwitchRequestSchema = z.union([
  z.strictObject({ offer: z.boolean() }),
  z.strictObject({ skill: z.string().min(1), on: z.boolean() }),
]);
export type SkillSwitchRequest = z.infer<typeof SkillSwitchRequestSchema>;

/** `GET /api/servers/:name/skills/:skill?file=` */
export interface SkillFileResponse {
  id: string;
  file: string;
  size: number;
  /** Absent for a binary file. */
  text?: string;
  /** What the firewall finds in this file. */
  warning?: ChangeWarning;
}

export const SKILLS_API_PATHS = {
  list: (server: string) => `/api/servers/${encodeURIComponent(server)}/skills`,
  file: (server: string, skill: string, file?: string) =>
    `/api/servers/${encodeURIComponent(server)}/skills/${encodeURIComponent(skill)}` +
    (file === undefined ? '' : `?${new URLSearchParams({ file })}`),
} as const;

/** A state in words. */
export const SKILL_STATE_LABELS: Record<SkillState, string> = {
  on: 'On',
  off_by_owner: 'Off',
  off_by_firewall: 'Off: firewall',
};

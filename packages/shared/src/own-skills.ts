// The owner's own skills (change 034), beside the ones servers publish (skills.ts). They were added by the
// user, from a file, a folder or GitHub; who wrote the text may be someone else.
import { z } from 'zod';
import { slugProblem } from './slug.js';
import type { SkillFinding, SkillState } from './skills.js';

/** Stands where a server's name does in a skill's id: `@own:release-notes`. No server can be called so. */
export const OWN_SKILLS = '@own';

export const OWN_SKILL_MAX_FILES = 512;
export const OWN_SKILL_MAX_BYTES = 5 * 1024 * 1024;

const name = z
  .string()
  .regex(/^[\da-z]+(?:-[\da-z]+)*$/, {
    error: 'must be lowercase letters, digits and single hyphens',
  })
  .max(64, { error: 'must be at most 64 characters' });
const slug = z.string().superRefine((value, ctx) => {
  const problem = slugProblem(value);
  if (problem) ctx.addIssue({ code: 'custom', message: problem });
});

/** Where a skill from GitHub was taken from, and which version. */
export const SkillSourceSchema = z.looseObject({
  type: z.literal('github'),
  /** `owner/name` */
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/, { error: 'must be owner/name' }),
  /** The skill's folder in it; empty for the repository's own. */
  path: z.string(),
  /** The branch or tag; absent for the default branch. */
  ref: z.string().optional(),
  /** The newest commit of that folder when it was taken. */
  commit: z.string().regex(/^[0-9a-f]{40}$/, { error: 'must be a commit' }),
});
export type OwnSkillSource = z.infer<typeof SkillSourceSchema>;

/** An entry of `skills` in config.json. The files are in the data directory. */
export const OwnSkillSchema = z.looseObject({
  name,
  /** The server it belongs to. */
  server: slug.optional(),
  /** Of a skill of no server: the only profiles that have it. Absent: every one. Empty: none. */
  profiles: z.array(z.string()).optional(),
  /** The owner's switch. Absent: on, unless the firewall found something. */
  on: z.boolean({ error: 'must be true or false' }).optional(),
  /** The digest of the files whose findings the owner has seen and accepted. */
  accepted: z.string().optional(),
  source: SkillSourceSchema.optional(),
  addedAt: z.string().optional(),
});
export type OwnSkillEntry = z.infer<typeof OwnSkillSchema>;

export const OwnSkillsSchema = z.array(OwnSkillSchema).superRefine((skills, ctx) => {
  const seen = new Set<string>();
  skills.forEach((skill, index) => {
    if (seen.has(skill.name))
      ctx.addIssue({ code: 'custom', path: [index, 'name'], message: `"${skill.name}" is there twice` });
    seen.add(skill.name);
  });
});

/** Why clients do not get a skill that is switched on. */
export type OwnSkillHidden = 'server_missing' | 'server_disabled' | 'files_missing' | 'no_profile';

/** One of the owner's skills, as the owner sees it. */
export interface OwnSkillInfo {
  id: string;
  name: string;
  description: string;
  state: SkillState;
  hidden?: OwnSkillHidden;
  finding?: SkillFinding;
  files: { path: string; size: number; digest: string }[];
  server?: string;
  profiles?: string[];
  source?: OwnSkillSource & { url: string };
  addedAt?: string;
  /** GitHub has a newer commit of its folder. */
  newer?: boolean;
}

/** `GET /api/skills` */
export interface OwnSkillsResponse {
  skills: OwnSkillInfo[];
  /** When MCPier last looked for newer versions. */
  checkedAt?: string;
}

/** `POST /api/skills/preview`: the files (base64), an address on GitHub, or the newest version of one here. */
export const SkillPreviewRequestSchema = z.union([
  z.strictObject({
    files: z.array(z.strictObject({ path: z.string().min(1).max(1024), data: z.string() })).min(1),
  }),
  z.strictObject({ url: z.string().min(1).max(2048) }),
  z.strictObject({ update: z.string().min(1) }),
]);
export type SkillPreviewRequest = z.infer<typeof SkillPreviewRequestSchema>;

/** What will be saved, shown before it is. */
export interface SkillPreview {
  previewId: string;
  expiresAt: string;
  name: string;
  description: string;
  files: { path: string; size: number }[];
  /** SKILL.md. */
  text: string;
  /** What the firewall finds, by file. Any needs `acceptFindings`. */
  findings: SkillFinding[];
  source?: OwnSkillSource & { url: string };
  /** One of this name is here and is replaced; its server, profiles and switch stay. */
  replaces?: { added: string[]; changed: string[]; removed: string[] };
  /** Files left out, such as `.git`. */
  ignored: string[];
}

/** Several skills are below the address: ask again with one of these. */
export interface SkillChoices {
  choices: { path: string; url: string }[];
}
export type SkillPreviewResponse = SkillPreview | SkillChoices;

/** Its server and profiles; `null` takes one away. */
const place = { server: slug.nullable().optional(), profiles: z.array(z.string()).nullable().optional() };

/** `POST /api/skills` */
export const SkillSaveRequestSchema = z.strictObject({
  previewId: z.string(),
  acceptFindings: z.boolean().optional(),
  ...place,
});
export type SkillSaveRequest = z.infer<typeof SkillSaveRequestSchema>;

/** `PATCH /api/skills/:name` */
export const SkillChangeRequestSchema = z.strictObject({ on: z.boolean().optional(), ...place });
export type SkillChangeRequest = z.infer<typeof SkillChangeRequestSchema>;

/** `POST /api/skills/check` */
export interface SkillCheckResponse extends OwnSkillsResponse {
  /** Those GitHub gave no answer for, and why. */
  problems: { name: string; reason: string }[];
}

export const OWN_SKILLS_API_PATHS = {
  list: '/api/skills',
  preview: '/api/skills/preview',
  check: '/api/skills/check',
  one: (skill: string) => `/api/skills/${encodeURIComponent(skill)}`,
  file: (skill: string, file?: string) =>
    `/api/skills/${encodeURIComponent(skill)}/file` +
    (file === undefined ? '' : `?${new URLSearchParams({ file })}`),
} as const;

/** Where a skill's folder is on GitHub, at the version taken. */
export const skillSourceUrl = ({ repo, path, commit }: OwnSkillSource): string =>
  `https://github.com/${repo}/tree/${commit}${path ? `/${path.split('/').map(encodeURIComponent).join('/')}` : ''}`;

export const OWN_SKILL_HIDDEN_LABELS: Record<OwnSkillHidden, string> = {
  server_missing: 'Its server is not in MCPier any more',
  server_disabled: 'Its server is disabled',
  files_missing: 'Its files are missing',
  no_profile: 'No profile has it',
};

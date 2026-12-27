// From the files of a folder to a skill MCPier can keep (change 034), or a plain reason why not. The SDK
// checks the entry by the extension's own rules.
import { createHash } from 'node:crypto';
import { skillEntry } from '@modelcontextprotocol/server/ext/skills';
import { OWN_SKILL_MAX_BYTES, OWN_SKILL_MAX_FILES, type SkillFinding } from '@mcpier/shared';
import { InvalidRequestError } from '../manager/errors.js';
import { textOf } from '../manager/runtime.js';
import { scanDefinition } from '../meta/firewall.js';
import { SKILL_MANIFEST, sortSkills, type ListedSkill } from './entries.js';

/** By path inside the skill's folder, with forward slashes. */
export type SkillFiles = Map<string, Buffer>;

const LEFT_OUT = new Set(['.git', 'node_modules', '.DS_Store', 'Thumbs.db']);
/** Whether some part of a path is never part of a skill. */
export const isLeftOut = (path: string): boolean => path.split('/').some((part) => LEFT_OUT.has(part));

const MB = 1024 * 1024;
export const TOO_LARGE = `A skill may have ${OWN_SKILL_MAX_FILES} files and ${OWN_SKILL_MAX_BYTES / MB} MB.`;

/**
 * The files as a skill's folder has them: one Markdown file alone is `SKILL.md`, and a folder that was
 * picked with its own name in front loses that name.
 */
export function asSkillFolder(given: SkillFiles): { files: SkillFiles; ignored: string[] } {
  const ignored = [...given.keys()].filter(isLeftOut).sort();
  const kept = [...given].filter(([path]) => !isLeftOut(path));
  for (const [path] of kept) {
    if (
      path.includes('\\') ||
      path.startsWith('/') ||
      path.split('/').some((part) => ['', '.', '..'].includes(part))
    )
      throw new InvalidRequestError(`"${path}" is not a path inside the skill's folder.`);
  }
  if (kept.length === 1 && /^[^/]+\.(md|markdown)$/i.test(kept[0]![0]))
    return { files: new Map([[SKILL_MANIFEST, kept[0]![1]]]), ignored };
  const top = kept[0]?.[0].split('/')[0];
  const nested =
    !kept.some(([path]) => path === SKILL_MANIFEST) &&
    kept.length > 0 &&
    kept.every(([path]) => path.startsWith(`${top}/`));
  return {
    files: new Map(nested ? kept.map(([path, data]) => [path.slice(top!.length + 1), data]) : kept),
    ignored,
  };
}

/** The name the frontmatter gives; the SDK reads it properly and says so when this is another. */
function nameIn(manifest: Buffer): string {
  const head = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(manifest.toString('utf8'))?.[1];
  const value = head && /^name:[ \t]*(.*?)[ \t]*(?:#.*)?$/m.exec(head)?.[1];
  return value ? value.replace(/^(["'])(.*)\1$/, '$2') : '';
}

const NEEDS =
  'SKILL.md must begin with a block like this: a line "---", "name: my-skill", "description: What it is for", and "---" again.';

export interface CheckedSkill {
  skill: ListedSkill;
  files: SkillFiles;
  /** Of all files together: the same as long as nothing in them changes. */
  digest: string;
  findings: SkillFinding[];
}

/** One digest for a skill's whole content. */
export function contentDigest(skill: ListedSkill): string {
  const hash = createHash('sha256');
  for (const { path, digest } of [...skill.files].sort((a, b) => (a.path < b.path ? -1 : 1)))
    hash.update(`${path}\0${digest}\n`);
  return `sha256:${hash.digest('hex')}`;
}

/** What the firewall's rules find, file by file; the frontmatter and the file names count to SKILL.md. */
export function findingsIn(skill: ListedSkill, files: SkillFiles): SkillFinding[] {
  return skill.files.flatMap(({ path }) => {
    const bytes = files.get(path)!;
    // One that is no text is read for its words all the same: a client may show it to the model.
    const text =
      textOf(bytes) ??
      bytes
        .toString('latin1')
        .replaceAll('\0', '')
        .replace(/[^\t\n\r -~]+/g, ' ');
    const parts =
      path === SKILL_MANIFEST ? [skill.entry.frontmatter, skill.files.map((file) => file.path)] : [];
    const warning = scanDefinition([...parts, text]);
    return warning ? [{ file: path, warning }] : [];
  });
}

/** Checks a folder's files; throws `InvalidRequestError` with the reason. */
export async function checkSkill(files: SkillFiles): Promise<CheckedSkill> {
  const bytes = [...files.values()].reduce((sum, data) => sum + data.length, 0);
  if (files.size > OWN_SKILL_MAX_FILES || bytes > OWN_SKILL_MAX_BYTES)
    throw new InvalidRequestError(
      `This has ${files.size} files and ${(bytes / MB).toFixed(1)} MB. ${TOO_LARGE}`,
    );
  const manifest = files.get(SKILL_MANIFEST);
  if (!manifest) {
    const other = [...files.keys()].find((path) => /(^|\/)skill\.md$/i.test(path));
    throw new InvalidRequestError(
      `There is no SKILL.md in this folder.${other ? ` There is ${other}: choose the folder it is in, and mind the capitals.` : ''}`,
    );
  }
  const name = nameIn(manifest);
  if (!name) throw new InvalidRequestError(`SKILL.md has no name. ${NEEDS}`);
  let entry;
  try {
    entry = await skillEntry(name, Object.fromEntries(files));
  } catch (error) {
    throw new InvalidRequestError(`This is not a valid skill: ${(error as Error).message}. ${NEEDS}`);
  }
  const { skills, unsupported } = sortSkills({ skills: [entry], invalid: [] }, (text) => text);
  const skill = skills[0];
  if (!skill) throw new InvalidRequestError(`This is not a valid skill: ${unsupported[0]?.reason}.`);
  return { skill, files, digest: contentDigest(skill), findings: findingsIn(skill, files) };
}

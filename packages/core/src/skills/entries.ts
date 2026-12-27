// From what a server lists to what MCPier keeps and offers (change 028). No state. Everything here was
// written by the server: addresses are compared decoded, and nothing in them is trusted.
import type { Skill, SkillListing } from '@modelcontextprotocol/client/ext/skills';
import { SKILL_LIMITS } from '@modelcontextprotocol/client/ext/skills';
import { redactDeep, type Redactor } from '../secrets/redact.js';

/** One file of a skill. */
export interface SkillListFile {
  /** The path inside the skill's folder, decoded: how it is shown and asked for. */
  path: string;
  /** The same as the server spells it: how it is passed on. */
  spelled: string;
  /** Its address on the server. */
  uri: string;
  size: number;
  digest: string;
}

/** A skill MCPier can offer. */
export interface ListedSkill {
  name: string;
  description: string;
  /** The entry exactly as the server sent it: files are read and checked against it. */
  entry: Skill;
  /** SKILL.md first, then by path. */
  files: SkillListFile[];
}

export interface SkillList {
  /** By name. */
  skills: ListedSkill[];
  /** What the server lists and MCPier does not offer. Free of the server's secret values. */
  unsupported: { name: string; reason: string }[];
}

export const EMPTY_SKILL_LIST: SkillList = { skills: [], unsupported: [] };

/** Everything MCPier serves is under this address. */
export const NATIVE_SKILLS_BASE = 'skill://mcpier/';
export const SKILL_MANIFEST = 'SKILL.md';

/** Decoded, or as written when it cannot be. */
function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

const decodedPath = (path: string) => path.split('/').map(decoded).join('/');

/** The address of a skill's folder, without a slash at its end. The SDK has checked the entry. */
const rootOf = (skill: Skill) => new URL(skill.uri).href.slice(0, -`/${SKILL_MANIFEST}`.length);

function filesOf(skill: Skill): SkillListFile[] {
  if (skill.resources === 'dynamic') return [];
  const root = rootOf(skill);
  return skill.resources
    .map(({ uri, size, digest }) => {
      const spelled = new URL(uri).href.slice(root.length + 1);
      return { path: decodedPath(spelled), spelled, uri, size, digest };
    })
    .sort(
      (a, b) =>
        Number(b.path === SKILL_MANIFEST) - Number(a.path === SKILL_MANIFEST) || a.path.localeCompare(b.path),
    );
}

/** Whether a value, or the name of a field in it, holds a secret value. */
const holdsSecret = (value: unknown, redact: Redactor): boolean => {
  const json = JSON.stringify(value);
  return redact(json) !== json || JSON.stringify(redactDeep(value, redact)) !== json;
};

/** What to call an entry the SDK refused: its folder, else its address, else its place in the list. */
function nameOfRefused(uri: string | undefined, index: number): string {
  if (!uri) return `entry ${index + 1}`;
  const segments = uri.split('/').filter(Boolean);
  if (segments.at(-1) === SKILL_MANIFEST) segments.pop();
  return segments.length > 1 ? decoded(segments.at(-1)!) : uri;
}

/** Splits a server's listing into what can be offered and what cannot, with the first reason that applies. */
export function sortSkills(listing: Pick<SkillListing, 'skills' | 'invalid'>, redact: Redactor): SkillList {
  const unsupported = listing.invalid.map(({ uri, index, reason }) => ({
    name: redact(nameOfRefused(uri, index)),
    reason: redact(reason),
  }));
  const skills = new Map<string, ListedSkill>();
  const byAddress = [...listing.skills].sort((a, b) => (a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0));
  for (const entry of byAddress) {
    const { name, description } = entry.frontmatter;
    const refuse = (reason: string) => unsupported.push({ name: redact(name), reason });
    if (holdsSecret(entry, redact)) {
      refuse("it holds one of this server's secret values");
      continue;
    }
    if (entry.resources === 'dynamic') {
      refuse('its files are not listed (dynamic)');
      continue;
    }
    const bytes = entry.resources.reduce((sum, file) => sum + file.size, 0);
    if (entry.resources.length > SKILL_LIMITS.files || bytes > SKILL_LIMITS.bytes) {
      refuse(`over ${SKILL_LIMITS.files} files or ${SKILL_LIMITS.bytes / 1024 / 1024} MiB`);
      continue;
    }
    if (skills.has(name)) {
      refuse('another skill of this server has this name');
      continue;
    }
    skills.set(name, { name, description, entry, files: filesOf(entry) });
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  return { skills: [...skills.values()].sort(byName), unsupported: unsupported.sort(byName) };
}

/** The file of a skill with this path, spelled either way. */
export const skillFile = (skill: ListedSkill, path: string): SkillListFile | undefined =>
  // As it is first: `a b` and `a%20b` may both be names of files.
  skill.files.find((file) => file.path === path) ??
  skill.files.find((file) => file.path === decodedPath(path));

const nativeUri = (server: string, skill: string, spelled: string) =>
  `${NATIVE_SKILLS_BASE}${server}/${skill}/${spelled}`;

/**
 * The entry MCPier serves, at its own addresses. Only what the extension defines: any other field a server
 * adds (`_meta`, a note on a file) is text that is neither scanned nor compared.
 */
export function nativeEntry(server: string, skill: ListedSkill): Skill {
  return {
    uri: nativeUri(server, skill.name, SKILL_MANIFEST),
    frontmatter: skill.entry.frontmatter,
    resources: skill.files.map(({ spelled, digest, size }) => ({
      uri: nativeUri(server, skill.name, spelled),
      digest,
      size,
    })),
  };
}

/** The parts of an address MCPier serves skills at; undefined for any other. */
export function parseNativeUri(uri: string): { server: string; skill: string; path: string } | undefined {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return undefined;
  }
  if (!url.href.startsWith(NATIVE_SKILLS_BASE) || url.search || url.hash) return undefined;
  const [server, skill, ...rest] = url.href.slice(NATIVE_SKILLS_BASE.length).split('/').map(decoded);
  return server && skill && rest.length > 0 ? { server, skill, path: rest.join('/') } : undefined;
}

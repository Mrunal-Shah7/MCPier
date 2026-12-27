// The owner's own skills in the admin API (change 034): a look before anything is saved, the saving, and
// what can be changed afterwards. Under /api, so the Host/Origin and token checks run first.
import type { Context, Hono } from 'hono';
import {
  OWN_SKILL_MAX_BYTES,
  OWN_SKILLS,
  OWN_SKILLS_API_PATHS,
  SkillChangeRequestSchema,
  skillId,
  SkillPreviewRequestSchema,
  SkillSaveRequestSchema,
  type OwnSkillInfo,
  type OwnSkillsResponse,
  type SkillCheckResponse,
  type SkillFileResponse,
  type SkillPreviewResponse,
} from '@mcpier/shared';
import type { z } from 'zod';
import { InvalidRequestError, NotFoundError } from '../manager/errors.js';
import type { OwnSkills } from '../skills/own.js';
import { TOO_LARGE } from '../skills/own-files.js';

/** The files as base64, with their names around them. */
const MAX_BODY_BYTES = Math.ceil((OWN_SKILL_MAX_BYTES * 4) / 3) + 2 * 1024 * 1024;

async function parsed<T extends z.ZodType>(c: Context, schema: T, wanted: string): Promise<z.output<T>> {
  if (Number(c.req.header('content-length') ?? 0) > MAX_BODY_BYTES) throw new InvalidRequestError(TOO_LARGE);
  const result = schema.safeParse(await c.req.json().catch(() => undefined));
  if (!result.success) throw new InvalidRequestError(wanted);
  return result.data;
}

export function registerOwnSkillRoutes(app: Hono, own: OwnSkills): void {
  app.get(OWN_SKILLS_API_PATHS.list, (c) => c.json(own.info() satisfies OwnSkillsResponse));

  app.post(OWN_SKILLS_API_PATHS.preview, async (c) => {
    const request = await parsed(
      c,
      SkillPreviewRequestSchema,
      'Send { "files": [{ "path", "data" (base64) }] }, { "url": "<address on GitHub>" } or { "update": "<skill>" }.',
    );
    return c.json((await own.preview(request)) satisfies SkillPreviewResponse);
  });

  app.post(OWN_SKILLS_API_PATHS.check, async (c) => c.json((await own.check()) satisfies SkillCheckResponse));

  app.post(OWN_SKILLS_API_PATHS.list, async (c) => {
    const request = await parsed(
      c,
      SkillSaveRequestSchema,
      'Send { "previewId", and if you like "acceptFindings", "server" and "profiles" }.',
    );
    return c.json((await own.save(request)) satisfies OwnSkillInfo, 201);
  });

  app.patch('/api/skills/:name', async (c) => {
    const request = await parsed(
      c,
      SkillChangeRequestSchema,
      'Send any of "on" (true or false), "server" (a name, or null) and "profiles" (a list, or null).',
    );
    return c.json((await own.change(c.req.param('name'), request)) satisfies OwnSkillInfo);
  });

  app.delete('/api/skills/:name', async (c) => {
    const name = c.req.param('name');
    await own.remove(name);
    return c.json({ removed: name });
  });

  app.get('/api/skills/:name/file', (c) => {
    const name = c.req.param('name');
    own.one(name);
    const path = c.req.query('file') || undefined;
    const read = own.file(name, path);
    if (!read) throw new NotFoundError(`The skill "${name}" has no file ${path ?? 'SKILL.md'}.`);
    const warning = own.findingIn(name, read.file.path);
    return c.json({
      id: skillId(OWN_SKILLS, name),
      file: read.file.path,
      size: read.content.bytes.length,
      ...(read.content.text !== undefined ? { text: read.content.text } : {}),
      ...(warning ? { warning } : {}),
    } satisfies SkillFileResponse);
  });
}

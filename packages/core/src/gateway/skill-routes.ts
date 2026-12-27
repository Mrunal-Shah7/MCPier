// Skills and instructions of servers in the admin API (change 028): what a server offers and why not, one
// file as the owner reads it, and the switches. Under /api, so the Host/Origin and token checks run first.
import type { Hono } from 'hono';
import {
  skillId,
  SkillSwitchRequestSchema,
  type ServerSkillsResponse,
  type SkillFileResponse,
} from '@mcpier/shared';
import { ConflictError, InvalidRequestError, NotFoundError } from '../manager/errors.js';
import { refusalText } from '../meta/load-skill.js';
import type { SkillService } from '../skills/service.js';
import type { AppServices } from './app.js';

export function registerSkillRoutes(app: Hono, services: AppServices, skills: SkillService): void {
  const { manager, config, meta } = services;
  /** Throws for a server there is not. */
  const known = (server: string) => manager.entry(server).name;
  const infoOf = (server: string, skill: string) => {
    const found = skills.info(server).skills.find(({ name }) => name === skill);
    if (!found) throw new NotFoundError(`Server "${server}" has no skill named "${skill}".`);
    return found;
  };

  app.get('/api/servers/:name/skills', (c) =>
    c.json(skills.info(known(c.req.param('name'))) satisfies ServerSkillsResponse),
  );

  app.patch('/api/servers/:name/skills', async (c) => {
    const server = known(c.req.param('name'));
    const body: unknown = await c.req.json().catch(() => undefined);
    const parsed = SkillSwitchRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new InvalidRequestError(
        'Send { "offer": true or false }, or { "skill": "<name>", "on": true or false }.',
      );
    }
    const request = parsed.data;
    if ('skill' in request) infoOf(server, request.skill);
    await config.update((draft) => {
      const entry = draft.servers.find(({ name }) => name === server)!;
      if ('offer' in request) {
        if (request.offer) delete entry.offerSkills;
        else entry.offerSkills = false;
      } else {
        entry.skillSwitches = { ...entry.skillSwitches, [request.skill]: request.on ? 'on' : 'off' };
      }
    });
    if ('skill' in request) skills.switched(server, request.skill);
    else manager.skillsChanged(server);
    return c.json(skills.info(server) satisfies ServerSkillsResponse);
  });

  app.get('/api/servers/:name/skills/:skill', async (c) => {
    const server = known(c.req.param('name'));
    const { name } = infoOf(server, c.req.param('skill'));
    const id = skillId(server, name);
    const read = await skills.view(server, name, c.req.query('file') || undefined);
    if ('why' in read) {
      const text = refusalText(meta, id, read);
      if (read.why === 'unknown' || read.why === 'no_file') throw new NotFoundError(text);
      throw new ConflictError(text, read.why === 'not_ready' ? 'not_ready' : 'conflict');
    }
    return c.json({
      id,
      file: read.file.path,
      size: read.content.bytes.length,
      ...(read.content.text !== undefined ? { text: read.content.text } : {}),
      ...(read.warning ? { warning: read.warning } : {}),
    } satisfies SkillFileResponse);
  });
}

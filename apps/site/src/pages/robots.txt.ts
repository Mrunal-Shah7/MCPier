import { ORIGIN } from '../lib/site.js';

/** Everyone may read everything, AI crawlers included (owner, 2026-12-27). */
export function GET(): Response {
  return new Response(`User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);
}

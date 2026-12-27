import { ORIGIN, sections } from '../lib/site.js';

/** Every page of the site, for search engines. */
export async function GET(): Promise<Response> {
  const urls = (await sections()).flatMap((section) => section.pages.map((page) => page.url));
  const lines = urls.map((url) => `  <url><loc>${ORIGIN}${url}</loc></url>`);
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${lines.join('\n')}
</urlset>
`,
    { headers: { 'content-type': 'text/xml' } },
  );
}

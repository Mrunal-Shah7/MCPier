import { docUrl } from '../lib/article.js';
import { docsPages } from '../lib/site.js';

/** What the documentation's search looks through: every page's beginning and every section. */
export async function GET(): Promise<Response> {
  const pages = await docsPages();
  return Response.json(
    pages.flatMap((page) =>
      page.parts.map((part) => ({
        url: docUrl(page.topic, part.section),
        page: page.title,
        group: page.group,
        ...part,
      })),
    ),
  );
}

import { getCollection } from 'astro:content';
import { docUrl, prepareArticle, type Article } from './article.js';

export const ORIGIN = 'https://mcpier.mrunal.tech';
export const NAME = 'MCPier';
export const REPOSITORY = 'https://github.com/Mrunal-Shah7/MCPier';
export const NPM = 'https://www.npmjs.com/package/mcpier-gateway';

/** The one description, the same on the site, in the README, on GitHub and on npm. */
export const DESCRIPTION = 'One local MCP gateway for all your clients and servers.';

/** One page of a list: the documentation's topics, or the pages of another section. */
export interface ListedPage extends Article {
  url: string;
  name: string;
  group: string;
  description: string;
}

/** The documentation's pages in their order. */
export async function docsPages(): Promise<(ListedPage & { topic: string })[]> {
  const entries = (await getCollection('docs')).sort((a, b) => a.data.order - b.data.order);
  const topics = entries.map((entry) => entry.id);
  return entries.map((entry) => ({
    ...prepareArticle(entry.body ?? '', topics),
    topic: entry.id,
    url: docUrl(entry.id),
    name: entry.data.title,
    group: entry.data.group,
    description: entry.data.description,
  }));
}

export interface VersionPage extends ListedPage {
  version: string;
  date: Date;
}

/** A day as the site writes it. The dates are npm's, in UTC. */
export function day(date: Date): string {
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** The changelog's pages, newest first. */
export async function versionPages(): Promise<VersionPage[]> {
  const entries = (await getCollection('changelog')).sort((a, b) =>
    b.id.localeCompare(a.id, 'en', { numeric: true }),
  );
  return entries.map((entry) => {
    const article = prepareArticle(entry.rendered?.html ?? '', []);
    const { date, description } = entry.data;
    const published = `<p>Published on <time datetime="${date.toISOString().slice(0, 10)}">${day(date)}</time>.</p>`;
    return {
      ...article,
      // The day stands after the first paragraph, which the design shows larger.
      html: article.html.replace('</p>', `</p>\n${published}`),
      version: entry.id,
      date,
      url: `/changelog/${entry.id}/`,
      name: entry.id,
      group: 'Changelog',
      description,
    };
  });
}

/** The version that the site describes: the newest one of the changelog. */
export async function currentVersion(): Promise<string> {
  const [newest] = await versionPages();
  if (!newest) throw new Error('The changelog has no version');
  return newest.version;
}

export interface Section {
  title: string;
  pages: { url: string; name: string; description: string }[];
}

export const CHANGELOG = {
  url: '/changelog/',
  name: 'Changelog',
  description:
    'Every version of MCPier on npm, newest first: what each one added, changed and fixed, and the day it came out.',
};

/** Every page that search engines should know, by section. The sitemap and `llms.txt` come from it. */
export async function sections(): Promise<Section[]> {
  return [
    { title: 'Start', pages: [{ url: '/', name: NAME, description: DESCRIPTION }] },
    { title: 'Documentation', pages: await docsPages() },
    { title: 'Changelog', pages: [CHANGELOG, ...(await versionPages())] },
  ];
}

const CONTEXT = 'https://schema.org';

/** Facts about the site and the product, for the landing page. */
export async function productData(): Promise<object[]> {
  return [
    { '@context': CONTEXT, '@type': 'WebSite', name: NAME, url: `${ORIGIN}/`, description: DESCRIPTION },
    {
      '@context': CONTEXT,
      '@type': 'SoftwareApplication',
      name: NAME,
      description: DESCRIPTION,
      url: `${ORIGIN}/`,
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Windows 10, Windows 11',
      softwareVersion: await currentVersion(),
      softwareRequirements: 'Node.js 24',
      downloadUrl: NPM,
      license: `${REPOSITORY}/blob/main/LICENSE`,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      sameAs: [REPOSITORY, NPM],
    },
  ];
}

/** The path from the landing page to a page. */
export function breadcrumb(...steps: { name: string; url: string }[]): object {
  return {
    '@context': CONTEXT,
    '@type': 'BreadcrumbList',
    itemListElement: [{ name: NAME, url: '/' }, ...steps].map((step, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: step.name,
      item: ORIGIN + step.url,
    })),
  };
}

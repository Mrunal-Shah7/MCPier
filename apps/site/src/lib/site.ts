import { getCollection } from 'astro:content';
import { docUrl, prepareArticle, type Article } from './article.js';

/** One page of a list: the documentation's topics, or later the pages of another section. */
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

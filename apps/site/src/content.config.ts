import { readFile, readdir } from 'node:fs/promises';
import { defineCollection } from 'astro:content';
import { glob, type Loader } from 'astro/loaders';
import { z } from 'astro/zod';

const description = z.string().min(70).max(160);

/** How many articles the documentation has: one that is missing must stop the build. */
const DOCS_COUNT = 12;

/**
 * The documentation is the original page's own markup. Astro's `glob()` skips `.html` files, so this
 * reads them: the first line is a comment with the page's data as JSON, the rest is the article.
 */
const docsLoader: Loader = {
  name: 'docs-html',
  async load({ store, parseData, config, generateDigest, watcher }) {
    const folder = new URL('content/docs/', config.srcDir);
    const read = async () => {
      const files = (await readdir(folder)).filter((name) => name.endsWith('.html'));
      if (files.length !== DOCS_COUNT) {
        throw new Error(`The documentation has ${files.length} articles, not ${DOCS_COUNT}`);
      }
      store.clear();
      for (const file of files) {
        const text = (await readFile(new URL(file, folder), 'utf8')).replaceAll('\r\n', '\n');
        const match = /^<!-- (\{.*\}) -->\n([\s\S]*)$/.exec(text);
        if (!match?.[1] || !match[2]) throw new Error(`${file}: the first line is not a comment with JSON`);
        const id = file.slice(0, -'.html'.length);
        const data = await parseData({ id, data: JSON.parse(match[1]) as Record<string, unknown> });
        store.set({ id, data, body: match[2], digest: generateDigest(text) });
      }
    };
    await read();
    watcher?.on('change', (path) => {
      if (path.endsWith('.html')) void read();
    });
  },
};

/** The file's name is the address, dots included: Astro's own rule makes `250` of `2.5.0.md`. */
const markdown = (folder: string) =>
  glob({
    pattern: '*.md',
    base: `./src/content/${folder}`,
    generateId: ({ entry }) => entry.replace(/\.md$/, ''),
  });

export const collections = {
  docs: defineCollection({
    loader: docsLoader,
    schema: z.object({ title: z.string(), group: z.string(), order: z.number().int(), description }),
  }),
  guides: defineCollection({
    loader: markdown('guides'),
    schema: z.object({
      name: z.string(),
      title: z.string(),
      order: z.number().int(),
      description,
      updated: z.coerce.date(),
    }),
  }),
  compare: defineCollection({
    loader: markdown('compare'),
    schema: z.object({
      name: z.string(),
      title: z.string(),
      order: z.number().int(),
      description,
      /** The day on which every fact was read at its source. */
      checked: z.coerce.date(),
    }),
  }),
  changelog: defineCollection({
    loader: markdown('changelog'),
    schema: z.object({ date: z.coerce.date(), description }),
  }),
};

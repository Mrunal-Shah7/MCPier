import { chromium } from 'playwright-core';
import { browserChannel, ORIGINAL, serve } from '../scripts/serve.mjs';

/** One server and one browser for a test file. */
export async function start() {
  const server = await serve();
  const browser = await chromium.launch({ channel: browserChannel });
  return {
    origin: server.origin,
    /** A fresh page: its own storage, no leftovers of another test. Errors of the page are collected. */
    async page(options = {}) {
      const context = await browser.newContext({ viewport: { width: 1350, height: 900 }, ...options });
      const page = await context.newPage();
      page.errors = [];
      page.on('pageerror', (error) => page.errors.push(String(error)));
      return page;
    },
    async stop() {
      await browser.close();
      await server.close();
    },
  };
}

/** The original page and the new site: what one does, the other must do. */
export const BOTH = [
  { name: 'original', landing: ORIGINAL, topic: (name) => `${ORIGINAL}#docs/${name}` },
  {
    name: 'site',
    landing: '/',
    topic: (name) => (name === 'introduction' ? '/docs/' : `/docs/${name}/`),
  },
];

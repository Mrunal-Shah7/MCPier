// Makes `public/preview.png`, the picture that shared links show: the landing page's first screen, light,
// without the version, so that it stays true after a release. Run it again when the first screen changes.
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { browserChannel, serve, siteRoot } from './serve.mjs';

const server = await serve();
const browser = await chromium.launch({ channel: browserChannel });
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    colorScheme: 'light',
    reducedMotion: 'reduce',
  });
  await page.goto(server.origin, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: '.tag, #motion { visibility: hidden }' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(siteRoot, 'public', 'preview.png') });
} finally {
  await browser.close();
  await server.close();
}

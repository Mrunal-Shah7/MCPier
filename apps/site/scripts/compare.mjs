// AC-1: photographs the original page and the built site side by side and counts different pixels.
// It passes only on the commit that rebuilt the original's text; later commits correct the text.
//
// The browser draws without the graphics card, and every tile as a whole. Otherwise a few pixels depend on
// chance and on the order in which a page's files arrive, by one step of a colour: the original then
// differs from itself. `--self` compares it with itself and shows that nothing of this is left.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import pixelmatch from 'pixelmatch';
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';
import { browserChannel, ORIGINAL, serve, siteRoot } from './serve.mjs';

const TOPICS = [
  'introduction',
  'installation',
  'clients',
  'servers',
  'profiles',
  'accounts',
  'tools',
  'approvals',
  'configuration',
  'backup',
  'cli',
  'troubleshooting',
];
const landing = { original: '', site: '/' };
const topic = (name) => ({
  original: `#docs/${name}`,
  site: name === 'introduction' ? '/docs/' : `/docs/${name}/`,
});

/** What is photographed: every page as it opens, and what opens in it. */
const shots = [
  { name: 'landing', page: landing },
  ...TOPICS.map((name) => ({ name, page: topic(name) })),
  { name: 'landing, menu', page: landing, widths: [390], open: (page) => page.click('.menu') },
  { name: 'landing, picker', page: landing, view: true, open: (page) => page.click('#client') },
  ...['Clients', 'Usage', 'Call log'].map((name) => ({
    name: `landing, picture ${name}`,
    page: landing,
    open: (page) => page.click(`.switcher button:has-text("${name}")`),
  })),
  { name: 'landing, large picture', page: landing, view: true, open: (page) => page.click('.preview') },
  {
    name: 'profiles, search',
    page: topic('profiles'),
    view: true,
    open: async (page) => {
      await page.keyboard.press('Control+k');
      await page.keyboard.type('server');
      await page.waitForSelector('#matches a');
    },
  },
  {
    name: 'profiles, search without a match',
    page: topic('profiles'),
    view: true,
    open: async (page) => {
      await page.click('#query');
      await page.keyboard.type('zzz');
      await page.waitForSelector('#matches:not([hidden])');
    },
  },
  {
    name: 'servers, topics',
    page: topic('servers'),
    widths: [390, 768],
    view: true,
    open: (page) => page.click('#browse'),
  },
];

const self = process.argv.includes('--self');

/** Takes both pictures and says how they differ, if they do. */
async function compare(context, shot) {
  const pictures = [];
  const original = ORIGINAL + shot.page.original;
  for (const address of [original, self ? original : shot.page.site]) {
    const page = await context.newPage();
    await page.goto(server.origin + address, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await shot.open?.(page);
    await page.waitForTimeout(250);
    pictures.push(PNG.sync.read(await page.screenshot({ fullPage: !shot.view, caret: 'hide' })));
    await page.close();
  }
  const [a, b] = pictures;
  if (a.width !== b.width || a.height !== b.height) {
    return {
      difference: `${a.width}x${a.height} became ${b.width}x${b.height}`,
      pictures: { original: a, site: b },
    };
  }
  const marks = new PNG({ width: a.width, height: a.height });
  // Any change of any colour counts, at the edges of letters and lines too.
  const pixels = pixelmatch(a.data, b.data, marks.data, a.width, a.height, { threshold: 0, includeAA: true });
  return {
    difference: pixels > 0 ? `${pixels} of ${a.width * a.height} pixels` : undefined,
    pictures: { original: a, site: b, marks },
  };
}

const output = join(siteRoot, 'shots');
await mkdir(output, { recursive: true });
const server = await serve();
const browser = await chromium.launch({
  channel: browserChannel,
  args: ['--disable-gpu', '--disable-partial-raster'],
});
let count = 0;
const different = [];
try {
  for (const width of [390, 768, 1350]) {
    for (const colorScheme of ['light', 'dark']) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        colorScheme,
        reducedMotion: 'reduce',
      });
      for (const shot of shots) {
        if (shot.widths && !shot.widths.includes(width)) continue;
        const label = `${width} ${colorScheme} ${shot.name}`;
        count++;
        const result = await compare(context, shot);
        if (result.difference) {
          different.push(`${label}: ${result.difference}`);
          const file = label.replace(/[^a-z0-9]+/gi, '-');
          for (const [end, png] of Object.entries(result.pictures)) {
            await writeFile(join(output, `${file}-${end}.png`), PNG.sync.write(png));
          }
        }
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`${count} pictures compared, ${different.length} different`);
for (const line of different) console.log(`  DIFFERENT ${line}`);
process.exitCode = different.length > 0 ? 1 : 0;

// The build check: reads `dist` as a search engine does, without a browser and without running scripts.
// `--offline` leaves out the question to npm.
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { parse } from 'node-html-parser';
import { siteRoot } from './serve.mjs';

const ORIGIN = 'https://mcpier.mrunal.tech';
const MAX_CLICKS = 3;
/** The fields that each kind of structured data must have. */
const FIELDS = {
  WebSite: ['name', 'url'],
  SoftwareApplication: [
    'name',
    'description',
    'operatingSystem',
    'softwareVersion',
    'license',
    'offers',
    'sameAs',
  ],
  BreadcrumbList: ['itemListElement'],
  TechArticle: ['headline', 'dateModified'],
};

const dist = join(siteRoot, 'dist');
const problems = [];
const files = (await readdir(dist, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile())
  .map((entry) => relative(dist, join(entry.parentPath, entry.name)).replaceAll('\\', '/'));

/** Every page by its address. */
const pages = new Map();
for (const file of files.filter((name) => name.endsWith('.html'))) {
  const url = `/${file.replace(/(^|\/)index\.html$/, '$1')}`;
  const html = await readFile(join(dist, file), 'utf8');
  // `noscript` is read as markup: its links and pictures are what a reader without scripts gets.
  const root = parse(html, { blockTextElements: { script: true, style: true, pre: false } });
  const ids = root.querySelectorAll('[id]').map((element) => element.getAttribute('id'));
  pages.set(url, { html, root, ids: new Set(ids), links: new Set() });
  const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (twice.length) problems.push(`${url}: the id ${twice[0]} is there twice`);
}
const listed = [...pages.keys()].filter((url) => url !== '/404.html');

const seen = { title: new Map(), description: new Map() };
for (const [url, { html, root }] of pages) {
  const say = (problem) => problems.push(`${url}: ${problem}`);
  const headings = root.querySelectorAll('h1');
  if (headings.length !== 1) say(`${headings.length} h1`);
  const content = (selector, attribute = 'content') =>
    root.querySelector(selector)?.getAttribute(attribute)?.trim();
  const facts = {
    title: root.querySelector('title')?.textContent.trim(),
    description: content('meta[name="description"]'),
  };
  for (const [name, value] of Object.entries(facts)) {
    if (!value) say(`no ${name}`);
    else if (seen[name].has(value)) say(`the same ${name} as ${seen[name].get(value)}`);
    else seen[name].set(value, url);
  }
  const canonical = content('link[rel="canonical"]', 'href');
  const wanted = url === '/404.html' ? undefined : ORIGIN + url;
  if (canonical !== wanted) say(`the canonical address is ${canonical}`);
  const preview = content('meta[property="og:image"]');
  if (!preview?.startsWith(ORIGIN)) say('no preview image');
  else if (!files.includes(preview.slice(ORIGIN.length + 1))) say(`the preview image ${preview} is missing`);
  if (html.includes('"#docs')) say('an old #docs address');

  const kinds = [];
  for (const script of root.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const value = JSON.parse(script.textContent);
      const kind = value['@type'];
      kinds.push(kind);
      if (value['@context'] !== 'https://schema.org') say(`${kind} has no @context`);
      if (!FIELDS[kind]) say(`unknown structured data ${kind}`);
      for (const field of FIELDS[kind] ?? []) if (!value[field]) say(`${kind} has no ${field}`);
      if (kind === 'BreadcrumbList') {
        const steps = value.itemListElement ?? [];
        const whole = steps.every(
          (step, i) => step.position === i + 1 && step.name && pages.has(step.item?.slice(ORIGIN.length)),
        );
        if (steps.length < 2 || !whole || steps.at(-1).item !== ORIGIN + url) say('the path to it is wrong');
      }
    } catch (error) {
      say(`structured data that is not JSON: ${error.message}`);
    }
  }
  const needed = url === '/' ? ['WebSite', 'SoftwareApplication'] : ['BreadcrumbList'];
  if (url !== '/404.html')
    for (const kind of needed) if (!kinds.includes(kind)) say(`no structured data ${kind}`);

  // What the page loads must be here.
  for (const element of root.querySelectorAll('[src], [srcset], link[href], use[href]')) {
    if (element.getAttribute('rel') === 'canonical') continue;
    const sources = [element.getAttribute('src'), element.getAttribute('srcset')?.split(/[\s,]+/)]
      .flat()
      .concat(['LINK', 'USE'].includes(element.tagName) ? element.getAttribute('href') : undefined)
      .filter((value) => value && !/^(data:|[\d.]+[wx]$)/.test(value));
    for (const source of sources) {
      if (source.startsWith('#')) {
        if (!pages.get(url).ids.has(source.slice(1))) say(`the icon ${source} is missing`);
      } else if (!/^\/(?!\/)/.test(source)) say(`loads ${source} from another place`);
      else if (!files.includes(source.slice(1))) say(`loads ${source}, which is missing`);
    }
  }
  for (const image of root.querySelectorAll('img'))
    if (image.getAttribute('alt') === undefined) say(`a picture without alt: ${image.getAttribute('src')}`);

  for (const link of root.querySelectorAll('a[href]')) {
    const address = new URL(link.getAttribute('href'), ORIGIN + url);
    if (address.origin !== ORIGIN) continue;
    const target = pages.get(address.pathname);
    const section = decodeURIComponent(address.hash.slice(1));
    if (target) pages.get(url).links.add(address.pathname);
    if (!target && !files.includes(address.pathname.slice(1))) say(`a dead link to ${address.pathname}`);
    else if (target && section && !target.ids.has(section)) say(`no section ${address.pathname}#${section}`);
  }
}

// Styles and scripts must not fetch from other sites either.
for (const file of files.filter((name) => /\.(css|js)$/.test(name))) {
  const text = await readFile(join(dist, file), 'utf8');
  for (const [, address] of text.matchAll(/url\(\s*["']?([^"')]+)/g)) {
    if (/^(https?:)?\/\//.test(address)) problems.push(`${file}: loads ${address}`);
  }
  if (/\b(?:fetch|import)\(\s*["'`]https?:/.test(text)) problems.push(`${file}: fetches from another site`);
}

const sitemap = await readFile(join(dist, 'sitemap.xml'), 'utf8');
const inSitemap = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, address]) => address);
for (const url of listed)
  if (!inSitemap.includes(ORIGIN + url)) problems.push(`the sitemap does not have ${url}`);
for (const address of inSitemap)
  if (!listed.includes(address.slice(ORIGIN.length))) problems.push(`the sitemap has ${address}, no page`);
if (new Set(inSitemap).size !== inSitemap.length) problems.push('the sitemap has an address twice');

const clicks = new Map([['/', 0]]);
for (const [url, distance] of clicks) {
  for (const next of pages.get(url).links) if (!clicks.has(next)) clicks.set(next, distance + 1);
}
for (const url of listed) {
  const distance = clicks.get(url) ?? Infinity;
  if (distance > MAX_CLICKS) problems.push(`${url} is ${distance} clicks from the landing page`);
}

/** The versions on npm, asked for up to three times. */
async function published() {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch('https://registry.npmjs.org/mcpier-gateway', {
        headers: { accept: 'application/vnd.npm.install-v1+json' },
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error(`npm answered ${response.status}`);
      return Object.keys((await response.json()).versions);
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
}
const versions = listed.map((url) => /^\/changelog\/([^/]+)\/$/.exec(url)?.[1]).filter(Boolean);
if (!versions.length) problems.push('the changelog has no version');
if (!process.argv.includes('--offline')) {
  try {
    const onNpm = await published();
    for (const version of versions)
      if (!onNpm.includes(version)) problems.push(`npm does not have version ${version} of the changelog`);
    // A newer one may still wait for its page: that is the pull request after each release.
    const order = (a, b) => a.localeCompare(b, 'en', { numeric: true });
    const newest = [...versions].sort(order).at(-1) ?? '';
    for (const version of onNpm.filter((name) => !name.includes('-') && order(name, newest) < 0))
      if (!versions.includes(version)) problems.push(`the changelog lacks version ${version}, which npm has`);
  } catch (error) {
    problems.push(`npm does not answer: ${error.message}`);
  }
}
for (const name of ['404.html', 'robots.txt', 'llms.txt', 'release.json'])
  if (!existsSync(join(dist, name))) problems.push(`${name} is missing`);

for (const problem of problems) console.log(`  ${problem}`);
console.log(`${pages.size} pages read, ${problems.length} problems`);
process.exitCode = problems.length > 0 ? 1 : 0;

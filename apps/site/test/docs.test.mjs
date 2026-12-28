import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { BOTH, start } from './helpers.mjs';

let run;
before(async () => {
  run = await start();
});
after(() => run.stop());

/** What the original page searches through, in the form of the site's search.json. */
async function originalIndex() {
  const page = await run.page();
  await page.goto(run.origin + BOTH[0].topic('profiles'));
  /* global indexEntries -- a constant of the original's script */
  return page.evaluate(() =>
    indexEntries.map(({ page: article, section, title, body }) => {
      const topic = article.dataset.page;
      const url = topic === 'introduction' ? '/docs/' : `/docs/${topic}/`;
      return {
        url: section ? `${url}#${section}` : url,
        page: article.querySelector('h1').textContent,
        group: article.dataset.group,
        section,
        title,
        body,
      };
    }),
  );
}

test('the search finds what was added since the original', async () => {
  const page = await run.page();
  await page.goto(`${run.origin}/docs/profiles/`, { waitUntil: 'networkidle' });
  await page.fill('#query', 'add your own');
  await page.waitForSelector('#matches:not([hidden])');
  await page.click('#matches a >> nth=0');
  await page.waitForURL(`${run.origin}/docs/skills/#add-your-own`);
});

for (const version of BOTH) {
  const open = async (topic, options) => {
    const page = await run.page(options);
    await page.goto(run.origin + version.topic(topic), { waitUntil: 'networkidle' });
    return page;
  };
  /** What a reader sees, without the articles that the original hides. */
  const seen = (page) =>
    page.evaluate(() => ({
      title: document.title,
      heading: document.querySelector('#pages article:not([hidden]) h1').textContent,
      crumb: document.querySelector('.crumb').textContent,
      current: document.querySelector('#chapter-list [aria-current]').textContent,
      pager: [...document.querySelectorAll('#pager a')].map((link) => link.textContent),
      outline: [...document.querySelectorAll('#outline a')].map((link) => link.textContent),
    }));

  test(`${version.name}: a page, its place in the list, and the pager`, async () => {
    const page = await open('servers');
    assert.deepEqual(await seen(page), {
      title: 'Servers and registry · MCPier Docs',
      heading: 'Servers and registry',
      crumb: 'Using MCPier  /  Servers and registry',
      current: 'Servers and registry',
      pager: ['← PreviousConnect clients', 'Next →Profiles'],
      outline: ['Local stdio', 'Remote HTTP', 'Browse the MCP registry', 'Check server health'],
    });
    await page.click('#pager .forward');
    await page.waitForFunction(() => document.title.startsWith('Profiles'));
    assert.equal((await seen(page)).heading, 'Profiles');
    await page.goBack();
    await page.waitForFunction(() => document.title.startsWith('Servers'));
    assert.deepEqual((await open('introduction')) && page.errors, []);
  });

  test(`${version.name}: the outline follows the reader`, async () => {
    const page = await open('cli', { reducedMotion: 'reduce' });
    const here = () => page.locator('#outline .here').textContent();
    const names = await page.locator('#outline a').allTextContents();
    assert.equal(await here(), names[0]);
    await page.click(`#outline a:has-text("${names[2]}")`);
    await page.waitForFunction(
      (name) => document.querySelector('#outline .here')?.textContent === name,
      names[2],
    );
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await page.waitForFunction(
      (name) => document.querySelector('#outline .here')?.textContent === name,
      names.at(-1),
    );
  });

  test(`${version.name}: a link inside an article leads to its section`, async () => {
    const page = await open('introduction', { reducedMotion: 'reduce' });
    await page.click('article:not([hidden]) a:has-text("Import existing servers")');
    await page.waitForFunction(() => document.title.startsWith('Connect clients'));
    await page.waitForTimeout(300);
    const top = await page.evaluate(() => {
      const heading = [...document.querySelectorAll('article:not([hidden]) h2')];
      return heading.find((h2) => h2.textContent === 'Import existing servers').getBoundingClientRect().top;
    });
    assert.ok(top > 0 && top < 200, `the section is at ${top}`);
  });

  test(`${version.name}: the search with the keyboard`, async () => {
    const page = await open('profiles');
    await page.keyboard.press('Control+k');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'query');
    await page.keyboard.type('remote http');
    await page.waitForSelector('#matches a');
    assert.equal(
      await page.locator('#matches [aria-selected=true]').textContent(),
      'Remote HTTPServers and registry',
    );
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.getAttribute('#query', 'aria-activedescendant'), 'result-1');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.title.startsWith('Servers'));
    assert.match(page.url(), /servers\/#?remote-http$/);
  });

  test(`${version.name}: the search's results, order included, and its ways out`, async () => {
    const page = await run.page();
    // The documentation has grown since the original, so both search through the original's text.
    if (version.name === 'site') {
      const index = await originalIndex();
      await page.route('**/search.json', (route) => route.fulfill({ json: index }));
    }
    await page.goto(run.origin + version.topic('profiles'), { waitUntil: 'networkidle' });
    const results = [];
    for (const words of ['server', 'claude config', 'port', 'zzz']) {
      await page.fill('#query', words);
      await page.waitForSelector('#matches:not([hidden])');
      results.push(await page.locator('#matches').innerText());
    }
    run.results ??= results;
    assert.deepEqual(results, run.results);
    assert.match(results[3], /No matching topics/);
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#matches'), false);
    await page.fill('#query', 'port');
    assert.equal(await page.isVisible('#matches'), true);
    await page.click('#pages h1 >> visible=true');
    assert.equal(await page.isVisible('#matches'), false);
  });

  test(`${version.name}: the topic list on a phone`, async () => {
    const page = await open('profiles', { viewport: { width: 390, height: 800 } });
    assert.equal(await page.isVisible('#chapter-list'), false);
    await page.click('#browse');
    assert.equal(await page.isVisible('#chapter-list'), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#chapter-list'), false);
    await page.click('#browse');
    await page.click('#chapter-list a:has-text("Approvals")');
    await page.waitForFunction(() => document.title.startsWith('Approvals'));
    assert.equal(await page.isVisible('#chapter-list'), false);
  });

  test(`${version.name}: an example is copied as it is written`, async () => {
    const page = await open('installation', { permissions: ['clipboard-read', 'clipboard-write'] });
    await page.click('article:not([hidden]) .example >> nth=2');
    const text = (await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n');
    assert.match(text, /^New-Item .*-Force\nmcpier server add files -- npx -y .*\nmcpier server list$/);
  });
}

test('typing before the search is loaded shows the results when it is', async () => {
  const page = await run.page();
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route('**/search.json', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`${run.origin}/docs/`);
  await page.fill('#query', 'profile');
  assert.equal(await page.isVisible('#matches'), false);
  release();
  await page.waitForSelector('#matches a');
});

test('a search that cannot be loaded says that nothing matches', async () => {
  const page = await run.page();
  await page.route('**/search.json', (route) => route.abort());
  await page.goto(`${run.origin}/docs/`);
  await page.fill('#query', 'profile');
  await page.waitForSelector('#matches:has-text("No matching topics")');
});

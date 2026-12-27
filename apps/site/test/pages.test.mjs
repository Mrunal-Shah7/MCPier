import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start } from './helpers.mjs';

let run;
before(async () => {
  run = await start();
});
after(() => run.stop());

const texts = (page, selector) => page.locator(selector).allTextContents();

test('the changelog lists every version, newest first, and leads to its page', async () => {
  const page = await run.page();
  await page.goto(`${run.origin}/changelog/`);
  const versions = await texts(page, '#chapter-list a');
  assert.ok(versions.length >= 10);
  assert.deepEqual(
    versions,
    [...versions].sort((a, b) => b.localeCompare(a, 'en', { numeric: true })),
  );
  assert.deepEqual(await texts(page, '#outline a'), versions);
  assert.equal(await page.textContent('.crumb'), 'Changelog');
  await page.click(`article a:has-text("What is in ${versions[1]}")`);
  await page.waitForURL(`${run.origin}/changelog/${versions[1]}/`);
  assert.equal(await page.textContent('h1'), `MCPier ${versions[1]}`);
  assert.equal(await page.textContent('.crumb'), `Changelog  /  ${versions[1]}`);
  assert.equal(await page.textContent('#chapter-list [aria-current]'), versions[1]);
  assert.deepEqual(await texts(page, '#pager a'), [`← Previous${versions[0]}`, `Next →${versions[2]}`]);
  assert.match(await page.textContent('article'), /Published on \d+ \w+ \d{4}\./);
  assert.deepEqual(page.errors, []);
});

test('the landing page shows the newest version of the changelog', async () => {
  const page = await run.page();
  await page.goto(`${run.origin}/changelog/`);
  const [newest] = await texts(page, '#chapter-list a');
  await page.goto(run.origin);
  assert.equal(await page.textContent('.tag b'), `v${newest}`);
  const data = await texts(page, 'script[type="application/ld+json"]');
  const product = data.map((text) => JSON.parse(text)).find((it) => it['@type'] === 'SoftwareApplication');
  assert.equal(product.softwareVersion, newest);
});

test('the search on a changelog page finds the documentation', async () => {
  const page = await run.page();
  await page.goto(`${run.origin}/changelog/2.4.0/`);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('remote http');
  await page.waitForSelector('#matches a');
  await page.keyboard.press('Enter');
  await page.waitForURL(`${run.origin}/docs/servers/#remote-http`);
});

test('an address that does not exist answers 404 with a page of the site', async () => {
  const page = await run.page();
  const answer = await page.goto(`${run.origin}/nothing/here/`);
  assert.equal(answer.status(), 404);
  assert.equal(await page.textContent('h1'), 'Page not found');
  assert.equal(await page.locator('#pager, #outline *').count(), 0);
  assert.equal(await page.getAttribute('meta[name=robots]', 'content'), 'noindex');
  await page.click('article a:has-text("The documentation")');
  await page.waitForURL(`${run.origin}/docs/`);
  assert.deepEqual(page.errors, []);
});

test('without scripts every command and picture is there', async () => {
  const page = await run.page({ javaScriptEnabled: false });
  await page.goto(run.origin);
  const text = await page.innerText('main');
  for (const client of ['claude-code', 'claude-desktop', 'codex', 'cursor', 'vscode']) {
    assert.ok(text.includes(`mcpier apply ${client}`), client);
  }
  assert.equal(await page.locator('.gallery img >> visible=true').count(), 4);
  await page.goto(`${run.origin}/docs/servers/`);
  assert.ok(await page.isVisible('#pages article'));
  assert.equal(await page.locator('#outline a').count(), 4);
  await page.setViewportSize({ width: 390, height: 800 });
  assert.ok(await page.isVisible('#chapter-list a:has-text("Approvals")'), 'the topics on a phone');
});

test('nothing is loaded from another site, and no cookie is set', async () => {
  const page = await run.page();
  const elsewhere = [];
  page.on('request', (request) => {
    if (!/^(data|blob):/.test(request.url()) && !request.url().startsWith(run.origin))
      elsewhere.push(request.url());
  });
  for (const address of ['/', '/docs/', '/changelog/']) {
    await page.goto(run.origin + address, { waitUntil: 'networkidle' });
  }
  assert.deepEqual(elsewhere, []);
  assert.deepEqual(await page.context().cookies(), []);
});

for (const [list, name, count] of [
  ['guides', 'Guides', 6],
  ['compare', 'Comparisons', 3],
])
  test(`${list}: the list leads to each page, which has its day and its data`, async () => {
    const page = await run.page();
    await page.goto(`${run.origin}/${list}/`);
    const names = await texts(page, '#chapter-list a');
    assert.equal(names.length, count);
    assert.deepEqual((await texts(page, '#outline a')).slice(0, count), names);
    const first = page.locator('article h2 + p a').first();
    const address = await first.getAttribute('href');
    await first.click();
    await page.waitForURL(run.origin + address);
    assert.equal(await page.textContent('.crumb'), `${name}  /  ${names[0]}`);
    assert.match(await page.textContent('article'), /(Checked|Updated) on \d+ \w+ \d{4}\./);
    const data = (await texts(page, 'script[type="application/ld+json"]')).map((text) => JSON.parse(text));
    const article = data.find((it) => it['@type'] === 'TechArticle');
    assert.equal(article.headline, await page.textContent('h1'));
    assert.match(article.dateModified, /^\d{4}-\d\d-\d\d$/);
    assert.deepEqual(page.errors, []);
  });

test('every fact about the other product in a comparison has a link', async () => {
  const page = await run.page();
  await page.goto(`${run.origin}/compare/`);
  for (const address of await page
    .locator('#chapter-list a')
    .evaluateAll((all) => all.map((link) => link.getAttribute('href')))) {
    await page.goto(run.origin + address);
    const without = await page
      .locator('article tbody tr')
      .evaluateAll((rows) =>
        rows.filter((row) => !row.cells[2].querySelector('a')).map((row) => row.cells[0].textContent),
      );
    assert.deepEqual(without, [], address);
  }
});

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ORIGINAL } from '../scripts/serve.mjs';
import { start } from './helpers.mjs';

let run;
before(async () => {
  run = await start();
});
after(() => run.stop());

/** Every address the original page's own links had. */
async function oldAddresses() {
  const page = await run.page();
  await page.goto(run.origin + ORIGINAL);
  return page.evaluate(() =>
    [...document.querySelectorAll('#pages article')].map((article) => {
      const topic = article.dataset.page;
      const id = article.querySelector('h2').id;
      return { topic, title: article.querySelector('h1').textContent, section: id.slice(topic.length + 1) };
    }),
  );
}

test('each old address opens its page at the section', async () => {
  const addresses = await oldAddresses();
  assert.equal(addresses.length, 12);
  for (const { topic, title, section } of addresses) {
    const page = await run.page({ reducedMotion: 'reduce' });
    await page.goto(`${run.origin}/#docs/${topic}/${section}`);
    const wanted = `/docs/${topic === 'introduction' ? '' : `${topic}/`}#${section}`;
    await page.waitForURL(run.origin + wanted);
    assert.equal(await page.textContent('#pages h1'), title);
    assert.equal(await page.locator(`h2#${section}`).count(), 1, wanted);
  }
});

test('a topic that does not exist opens the introduction, and going back works', async () => {
  const page = await run.page();
  for (const old of ['#docs/nothing/here', '#docs', '#docs/']) {
    await page.goto('about:blank');
    await page.goto(`${run.origin}/${old}`);
    await page.waitForURL(`${run.origin}/docs/`);
  }
  await page.goBack();
  assert.equal(page.url(), 'about:blank', 'the old address is not in the way');
});

test('an old address opens its page when the landing page is already there', async () => {
  const page = await run.page({ reducedMotion: 'reduce' });
  await page.goto(`${run.origin}/`);
  await page.evaluate(() => {
    location.hash = '#docs/cli/automation';
  });
  await page.waitForURL(`${run.origin}/docs/cli/#automation`);
  assert.equal(await page.textContent('#pages h1'), 'CLI reference');
});

test('the landing page’s own sections still work', async () => {
  const page = await run.page({ reducedMotion: 'reduce' });
  await page.goto(`${run.origin}/#quick-start`);
  assert.equal(new URL(page.url()).pathname, '/');
  assert.ok(await page.evaluate(() => scrollY > 300));
});

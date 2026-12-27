import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start } from './helpers.mjs';

let run;
before(async () => {
  run = await start();
});
after(() => run.stop());

const theme = (page) => page.evaluate(() => document.documentElement.dataset.theme);

test('the button changes the theme, the next page keeps it, and another tab follows', async () => {
  const page = await run.page({ colorScheme: 'light' });
  await page.goto(`${run.origin}/docs/`);
  assert.equal(await theme(page), 'light');
  const other = await page.context().newPage();
  await other.goto(`${run.origin}/`);
  await page.click('.theme-toggle');
  assert.equal(await theme(page), 'dark');
  assert.equal(await page.getAttribute('.theme-toggle', 'aria-label'), 'Switch to light mode');
  assert.equal(await page.getAttribute('meta[name="theme-color"]', 'content'), '#101225');
  await other.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await page.goto(`${run.origin}/docs/cli/`);
  assert.equal(await theme(page), 'dark');
  assert.deepEqual(page.errors, []);
});

test('without a choice the system’s theme counts, also when it changes', async () => {
  const page = await run.page({ colorScheme: 'dark' });
  await page.goto(`${run.origin}/docs/`);
  assert.equal(await theme(page), 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
});

test('no flash: the theme is set before the first element of the body is there', async () => {
  for (const address of ['/', '/docs/', '/docs/cli/']) {
    const page = await run.page({ colorScheme: 'light' });
    await page.addInitScript(() => {
      localStorage.setItem('mcpier-site-theme', 'dark');
      new MutationObserver((_, observer) => {
        if (!document.body) return;
        window.themeAtBody = document.documentElement.dataset.theme;
        observer.disconnect();
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto(run.origin + address);
    assert.equal(await page.evaluate(() => window.themeAtBody), 'dark', address);
  }
});

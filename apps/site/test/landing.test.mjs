import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { BOTH, start } from './helpers.mjs';

let run;
before(async () => {
  run = await start();
});
after(() => run.stop());

for (const version of BOTH) {
  const open = async (options) => {
    const page = await run.page(options);
    await page.goto(run.origin + version.landing, { waitUntil: 'networkidle' });
    return page;
  };
  const focused = (page) => page.evaluate(() => document.activeElement.textContent.trim());

  test(`${version.name}: the client picker with the mouse`, async () => {
    const page = await open();
    await page.click('#client');
    assert.equal(await page.getAttribute('#client', 'aria-expanded'), 'true');
    await page.click('#client-options [role=option]:has-text("Codex")');
    assert.equal(await page.textContent('#apply'), 'mcpier apply codex');
    assert.equal(await page.getAttribute('#client', 'aria-label'), 'Choose client, Codex');
    assert.equal(await page.isVisible('#client-options'), false);
    await page.click('#client');
    await page.click('#headline');
    assert.equal(await page.isVisible('#client-options'), false, 'a click elsewhere closes it');
    assert.deepEqual(page.errors, []);
  });

  test(`${version.name}: the client picker with the keyboard`, async () => {
    const page = await open();
    await page.focus('#client');
    await page.keyboard.press('Enter');
    assert.equal(await focused(page), 'Claude Code');
    await page.keyboard.press('ArrowUp');
    assert.equal(await focused(page), 'VS Code', 'goes round');
    await page.keyboard.press('Home');
    await page.keyboard.press('c');
    assert.equal(await focused(page), 'Claude Desktop', 'the next one with that letter');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    assert.equal(await page.textContent('#apply'), 'mcpier apply vscode');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#client-options'), false);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'client');
    assert.equal(await page.textContent('#apply'), 'mcpier apply vscode', 'Escape changes nothing');
  });

  test(`${version.name}: screenshots, the large picture and its ways out`, async () => {
    const page = await open();
    const first = await page.getAttribute('#shot', 'src');
    await page.click('.switcher button:has-text("Usage")');
    assert.notEqual(await page.getAttribute('#shot', 'src'), first);
    assert.equal(await page.getAttribute('#shot', 'alt'), 'Tool usage and estimated tokens by server');
    assert.equal(await page.locator('.switcher [aria-pressed=true]').textContent(), 'Usage');
    await page.click('.preview');
    assert.equal(await page.textContent('#caption'), 'MCPier / Usage');
    assert.ok(
      await page.evaluate(
        () => document.querySelector('.zoom img').src === document.querySelector('#shot').src,
      ),
    );
    await page.click('dialog button');
    assert.equal(await page.isVisible('dialog'), false);
    await page.click('.preview');
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('dialog'), false);
    await page.click('.preview');
    await page.mouse.click(3, 3);
    assert.equal(await page.isVisible('dialog'), false, 'a click beside it closes it');
  });

  test(`${version.name}: a copy button copies, says so and turns back`, async () => {
    const page = await open({ permissions: ['clipboard-read', 'clipboard-write'] });
    await page.click('.actions .copy');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'npm install -g mcpier-gateway');
    assert.equal(await page.textContent('#feedback'), 'Copied!');
    assert.equal(await page.getAttribute('.actions .copy use', 'href'), '#check');
    await page.waitForTimeout(2000);
    assert.equal(await page.textContent('#feedback'), '');
    assert.equal(await page.getAttribute('.actions .copy use', 'href'), '#duplicate');
  });

  test(`${version.name}: the menu on a phone`, async () => {
    const page = await open({ viewport: { width: 390, height: 800 } });
    assert.equal(await page.isVisible('#links'), false);
    await page.click('.menu');
    assert.equal(await page.isVisible('#links'), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#links'), false);
    assert.equal(await page.evaluate(() => document.activeElement.className), 'menu');
    await page.click('.menu');
    await page.mouse.click(195, 760);
    assert.equal(await page.isVisible('#links'), false, 'a click elsewhere closes it');
  });

  test(`${version.name}: the harbour moves, pauses, and rests when less motion is wanted`, async () => {
    const picture = (page) => page.evaluate(() => document.querySelector('#harbor').toDataURL());
    const page = await open();
    const moving = await picture(page);
    await page.waitForTimeout(500);
    assert.notEqual(await picture(page), moving);
    await page.click('#motion');
    assert.equal(await page.getAttribute('#motion', 'aria-label'), 'Play animation');
    const still = await picture(page);
    await page.waitForTimeout(400);
    assert.equal(await picture(page), still);

    const calm = await open({ reducedMotion: 'reduce' });
    assert.equal(await calm.getAttribute('#motion', 'aria-label'), 'Play animation');
    const day = await picture(calm);
    await calm.click('.theme-toggle >> visible=true');
    assert.notEqual(await picture(calm), day, 'the harbour changes to night with the theme');
  });
}

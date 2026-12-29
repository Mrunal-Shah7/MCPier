/// <reference lib="dom" />
// Sprint 4 end-to-end smoke test: the built dashboard in the installed Microsoft Edge (driven by
// playwright-core; nothing is downloaded) against a real gateway with a temporary home, a
// random port, the fake secret store and fixture servers. Also checks, in a real browser, that
// the Content Security Policy blocks nothing and that the app stores nothing.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_PATHS, DASHBOARD_API_PATHS, type SessionCodeResponse } from '@mcpier/shared';
import {
  echoEntry,
  fixtureScripts,
  solidPng,
  startOAuthFixture,
  startRegistryHost,
  type OAuthFixture,
  type RegistryHost,
} from '@mcpier/test-fixtures';
import { FAST_TIMING, startTestGateway, waitForStatus, type TestGateway } from '../helpers/gateway.js';
import { createClientRoot, type ClientRoot } from '../helpers/clients.js';

const webRoot = fileURLToPath(new URL('../../apps/web/dist', import.meta.url));
const programFiles = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean) as string[];
const edgeInstalled = programFiles.some((dir) =>
  existsSync(join(dir, 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
);
const built = existsSync(join(webRoot, 'index.html'));

describe.runIf(edgeInstalled && built)('dashboard in Edge', () => {
  let t: TestGateway;
  let browser: Browser;
  let page: Page;
  let oauth: OAuthFixture;
  // Sprint 10: temporary client folders for Apply and Import.
  let clients: ClientRoot;
  // Sprint 10: the fixture MCP registry.
  let registryHost: RegistryHost;
  const problems: string[] = [];

  beforeAll(async () => {
    oauth = await startOAuthFixture();
    clients = createClientRoot();
    registryHost = await startRegistryHost();
    t = await startTestGateway({
      webRoot,
      extra: {
        cliEntry: fileURLToPath(new URL('../../apps/cli/dist/mcpier.js', import.meta.url)),
        clients: { env: clients.env },
        // npm packages from the fixture registry run the local stdio fixture (test-only resolver).
        registry: {
          url: registryHost.base,
          commandFor: (_kind, _identifier, version) => ({
            command: process.execPath,
            spec: fixtureScripts.stdio,
            before: [],
            after: [`--fixture-version=${version}`],
          }),
        },
      },
      timing: FAST_TIMING,
      configDebounceMs: 50,
      config: {
        servers: [
          {
            name: 'files',
            transport: 'stdio',
            command: process.execPath,
            args: [fixtureScripts.stdio],
            description: 'Fixture files',
            // Sprint 7: the fixture announces a logo (a data: URI), which MCPier caches and serves.
            env: {
              MCPIER_FIXTURE_SERVER_INFO: JSON.stringify({
                icons: [
                  {
                    src: `data:image/png;base64,${solidPng(32, [16, 185, 129]).toString('base64')}`,
                    mimeType: 'image/png',
                  },
                ],
              }),
            },
          },
          { name: 'spare', transport: 'stdio', command: process.execPath, args: [fixtureScripts.stdio] },
        ],
      } as never,
    });
    await waitForStatus(t.gateway, 'files', 'ready');
    await waitForStatus(t.gateway, 'spare', 'ready');
    t.gateway.config.watch();
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    // Every page of the context (the sign-in tab too) reports console errors and CSP violations.
    context.on('page', (opened) => {
      opened.on('console', (message) => {
        if (message.type() !== 'error') return;
        // What failed, too: an answer can land after the page has moved on.
        problems.push(`console (${opened.url()}): ${message.text()} [${message.location().url}]`);
      });
      opened.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
    });
    await context.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (event) =>
        console.error(`CSP violation: ${event.violatedDirective} ${event.blockedURI}`),
      );
      // Record any IndexedDB use.
      const open = indexedDB.open.bind(indexedDB);
      (window as unknown as { __idbOpened: number }).__idbOpened = 0;
      indexedDB.open = (...args: Parameters<typeof open>) => {
        (window as unknown as { __idbOpened: number }).__idbOpened++;
        return open(...args);
      };
    });
    page = await context.newPage();
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await t?.cleanup();
    await oauth?.close();
    clients?.cleanup();
    await registryHost?.close();
  });

  // Sprint 7: sidebar links carry counts ("Servers 2"); pages also link back by name.
  const nav = (name: string) =>
    page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: new RegExp(`^${name}\\b`) })
      .click();

  // Dropdowns are drawn by the dashboard (a combobox and a listbox), not native <select>s.
  const choose = async (combobox: ReturnType<Page['getByLabel']>, option: string) => {
    await combobox.click();
    await page.getByRole('option', { name: option, exact: true }).click();
  };

  const api = (method: string, path: string) =>
    fetch(`${t.gateway.url}${path}`, { method, headers: { authorization: `Bearer ${t.token}` } });

  it('1. signs in through the hand-off; the Servers page shows the fixture servers', async () => {
    await page.goto(`${t.gateway.url}/servers`);
    await page.getByText('not signed in').waitFor();
    const { path } = (await (
      await api('POST', DASHBOARD_API_PATHS.sessionCode)
    ).json()) as SessionCodeResponse;
    await page.goto(`${t.gateway.url}${path}`);
    await page.waitForURL(`${t.gateway.url}/servers`);
    await page.getByRole('link', { name: 'files', exact: true }).waitFor();
    await page.getByRole('link', { name: 'spare', exact: true }).waitFor();
    // Sprint 7: the fixture's logo is drawn from the icon route; spare has the letter tile.
    const logo = page.locator('[data-server="files"] img[data-tile="icon"]');
    await logo.waitFor({ timeout: 15_000 });
    expect(await logo.getAttribute('src')).toMatch(/^\/api\/servers\/files\/icon\?v=/);
    await expect.poll(() => logo.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(32);
    await page.locator('[data-server="spare"] [data-tile="letter"]').waitFor();
    expect(page.url()).not.toContain('code=');
  }, 30_000);

  it('2. adds a stdio fixture server through the form, tests it, saves it; it reaches ready', async () => {
    await page.getByRole('link', { name: 'Add server' }).first().click();
    await page.getByLabel('Name', { exact: true }).fill('added');
    await page.getByLabel('Command', { exact: true }).fill(process.execPath);
    await page.getByRole('button', { name: 'Add argument' }).click();
    await page.getByLabel('Argument 1').fill(fixtureScripts.stdio);
    await page.getByRole('button', { name: 'Test connection' }).click();
    await page.getByText(/Connected: \d+ tools/).waitFor({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Save server' }).click();
    await page.waitForURL(`${t.gateway.url}/servers/added`);
    await page.locator('[data-status="ready"]').first().waitFor({ timeout: 20_000 });
  }, 60_000);

  it('3. disabling a tool shows in the catalog, and search no longer returns it', async () => {
    await page.getByRole('tab', { name: /Tools/ }).click();
    await page.getByRole('switch', { name: 'Disable added__echo' }).click();
    await page.getByRole('switch', { name: 'Enable added__echo' }).waitFor();
    await nav('Tools');
    await page.getByRole('tab', { name: 'Catalog' }).click();
    const row = page.locator('[data-tool="added__echo"]');
    await expect.poll(() => row.getByRole('switch').getAttribute('aria-checked')).toBe('false');
    await page.getByRole('tab', { name: 'Search' }).click();
    await page.getByLabel('What do you want to do?').fill('echo');
    await page.getByRole('button', { name: 'Search' }).click();
    const results = page.getByRole('list', { name: 'Search results' });
    await results.waitFor();
    await expect.poll(() => results.textContent()).toContain('files__echo');
    expect(await results.textContent()).not.toContain('added__echo');
  }, 60_000);

  it('4. a server stopped from outside the browser changes on the page without a reload', async () => {
    await nav('Servers');
    const row = page.locator('[data-server="spare"]');
    await row.locator('[data-status="ready"]').waitFor();
    const before = await page.evaluate(() => performance.getEntriesByType('navigation').length);
    expect((await api('POST', API_PATHS.serverAction('spare', 'stop'))).status).toBe(200);
    await row.locator('[data-status="stopped"]').waitFor({ timeout: 10_000 });
    expect(await page.evaluate(() => performance.getEntriesByType('navigation').length)).toBe(before);
  }, 30_000);

  it('5. a broken config.json shows the banner; fixing it removes the banner', async () => {
    const good = readFileSync(t.home.paths.config, 'utf8');
    writeFileSync(t.home.paths.config, '{ "servers": [ { "name": "Bad Name" } ] }');
    const banner = page.getByRole('alert', { name: 'Config problem' });
    await banner.waitFor({ timeout: 10_000 });
    expect(await banner.textContent()).toContain('servers[0]');
    writeFileSync(t.home.paths.config, good);
    await banner.waitFor({ state: 'detached', timeout: 10_000 });
  }, 30_000);

  it('5b. adds the OAuth fixture server, signs in through a new tab, reaches ready, signs out', async () => {
    await nav('Servers');
    await page.getByRole('link', { name: 'Add server' }).first().click();
    await page.getByLabel('Name', { exact: true }).fill('notion');
    await page.getByRole('group', { name: 'Transport' }).getByRole('button', { name: 'http' }).click();
    await page.getByLabel('URL', { exact: true }).fill(oauth.mcpUrl);
    await page.getByRole('group', { name: 'Sign-in' }).getByRole('button', { name: 'OAuth' }).click();
    await page.getByRole('button', { name: 'Test connection' }).click();
    await page.getByText('OAuth discovery worked').waitFor({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Save server' }).click();
    await page.waitForURL(`${t.gateway.url}/servers/notion`);
    const section = page.getByRole('region', { name: 'Authorization' });
    await section.locator('[data-auth-state="sign_in_required"]').waitFor({ timeout: 20_000 });

    // Sign in opens the authorization page in a new top-level tab; the fixture approves at once
    // and redirects to MCPier's callback page.
    const [tab] = await Promise.all([
      page.context().waitForEvent('page'),
      section.getByRole('button', { name: 'Sign in', exact: true }).click(),
    ]);
    await tab.waitForURL(/\/oauth\/callback\?/, { timeout: 20_000 });
    await tab.getByRole('heading', { name: 'Signed in to notion' }).waitFor();
    expect(await tab.evaluate(() => window.opener)).toBeNull();
    // It closes by itself (TR-099).
    if (!tab.isClosed()) await tab.waitForEvent('close', { timeout: 10_000 });

    // The dashboard tab follows by itself.
    await section.locator('[data-auth-state="signed_in"]').waitFor({ timeout: 20_000 });
    await page.locator('[data-status="ready"]').first().waitFor({ timeout: 20_000 });
    await expect.poll(() => section.textContent()).toContain('Dynamic registration');

    await section.getByRole('button', { name: 'Sign out' }).click();
    await section.locator('[data-auth-state="sign_in_required"]').waitFor({ timeout: 10_000 });
    await page.locator('[data-status="needs_auth"]').first().waitFor({ timeout: 10_000 });
    expect(oauth.log.revocations).toHaveLength(1);

    // Overlays (an alert dialog, a dropdown menu) must not trip the CSP either (BUGS B-4).
    await section.getByRole('button', { name: 'Forget registration…' }).click();
    await page.getByRole('alertdialog').getByText('The next sign-in registers MCPier again.').waitFor();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
    await nav('Servers');
    await page.getByRole('button', { name: 'Actions for notion' }).click();
    await page.getByRole('menuitem', { name: 'Sign in…' }).waitFor();
    await page.keyboard.press('Escape');
  }, 90_000);

  it('5c. a Tester run (model mode) appears live in the Call log; its detail opens it in the Tester again', async () => {
    // The Call log stays open in the first tab while a second tab runs the tool.
    await nav('Calls');
    await page
      .getByRole('table', { name: 'Calls' })
      .or(page.getByText('No calls match these filters'))
      .waitFor();
    const before = await page.evaluate(() => performance.getEntriesByType('navigation').length);

    const tester = await page.context().newPage();
    await tester.goto(`${t.gateway.url}/tester`);
    await tester.getByLabel('Find a tool').fill('echo');
    await tester.getByRole('button', { name: /^echo on files/ }).click();
    await tester.getByRole('heading', { name: 'files__echo' }).waitFor();
    expect(await tester.getByRole('radio', { name: 'As the model sees it' }).isChecked()).toBe(true);
    await tester.getByLabel(/^text/).fill('from the tester e2e');
    await tester.getByRole('status', { name: 'Validation' }).getByText('The arguments match').waitFor();
    await tester.getByRole('button', { name: 'Run' }).click();
    await tester.getByRole('region', { name: 'Result' }).getByText('from the tester e2e').waitFor();
    await tester.close();

    // Live: no reload in the first tab.
    const row = page
      .locator('[data-call]')
      .filter({ hasText: 'files__echo' })
      .filter({ hasText: 'dashboard-tester' });
    await row.first().waitFor({ timeout: 10_000 });
    expect(await page.evaluate(() => performance.getEntriesByType('navigation').length)).toBe(before);

    await row
      .first()
      .getByRole('button', { name: /^Details of call \d+ \(files__echo\)$/ })
      .click();
    const detail = page.getByRole('region', { name: 'Call detail' });
    await detail.getByLabel('Arguments').getByText('from the tester e2e').waitFor();
    await detail.getByRole('button', { name: 'Run again in Try a tool' }).click();
    await page.waitForURL(`${t.gateway.url}/tools?tab=try&tool=files__echo`);
    await expect.poll(() => page.getByLabel(/^text/).inputValue()).toBe('from the tester e2e');
  }, 60_000);

  it('5d. Usage: each range shows its charts', async () => {
    await nav('Usage');
    await page.getByRole('img', { name: /^Calls per day: 7 points/ }).waitFor();
    const range = page.getByRole('group', { name: 'Range' });
    await range.getByRole('button', { name: '24 h' }).click();
    await page.waitForURL(/\/usage\?range=24h$/);
    await page.getByRole('img', { name: /^Calls per hour: \d+ points/ }).waitFor();
    await range.getByRole('button', { name: '30 days' }).click();
    await page.waitForURL(/\/usage\?range=30d$/);
    await page.getByRole('img', { name: /^Calls per day: 30 points/ }).waitFor();
    // The Tester run of step 5c counts for files.
    await page.getByRole('list', { name: /^Estimated tokens by server: .*files/ }).waitFor();
  }, 30_000);

  it("5e. a Tester run appears live on its server's Activity tab", async () => {
    await page.goto(`${t.gateway.url}/servers/files?tab=activity`);
    const table = page.getByRole('table', { name: 'Server calls' });
    await table.waitFor();
    const before = await page.evaluate(() => performance.getEntriesByType('navigation').length);
    const known = await table.locator('[data-call]').count();

    const tester = await page.context().newPage();
    await tester.goto(`${t.gateway.url}/tester?tool=files__echo`);
    await tester.getByLabel(/^text/).fill('from the activity e2e');
    await tester.getByRole('status', { name: 'Validation' }).getByText('The arguments match').waitFor();
    await tester.getByRole('button', { name: 'Run' }).click();
    await tester.getByRole('region', { name: 'Result' }).getByText('from the activity e2e').waitFor();
    await tester.close();

    await expect.poll(() => table.locator('[data-call]').count(), { timeout: 10_000 }).toBe(known + 1);
    expect(await page.evaluate(() => performance.getEntriesByType('navigation').length)).toBe(before);
    await table
      .locator('[data-call]')
      .first()
      .getByRole('button', { name: /^Details of call \d+ \(files__echo\)$/ })
      .click();
    await page
      .getByRole('region', { name: 'Call detail' })
      .getByLabel('Arguments')
      .getByText('from the activity e2e')
      .waitFor();
  }, 60_000);

  it('5f. edits a server in JSON, saves it, and the Form tab shows the change', async () => {
    await page.goto(`${t.gateway.url}/servers/spare/edit`);
    await page.getByRole('tab', { name: 'JSON' }).click();
    const editor = page.getByLabel('spare as JSON');
    await expect.poll(() => editor.inputValue()).toContain('"name": "spare"');
    const entry = JSON.parse(await editor.inputValue()) as Record<string, unknown>;
    expect(entry.name).toBe('spare');
    await editor.fill(JSON.stringify({ ...entry, description: 'Edited as JSON' }, null, 2));
    await page.locator('[data-json-state="valid"]').waitFor();
    await page.getByRole('button', { name: 'Save JSON' }).click();
    await page.getByText('Saved spare.', { exact: true }).waitFor();
    await page.getByRole('tab', { name: 'Form' }).click();
    await expect
      .poll(() => page.getByLabel('Description', { exact: true }).inputValue())
      .toBe('Edited as JSON');
    const savedDescription = () =>
      (
        JSON.parse(readFileSync(t.home.paths.config, 'utf8')) as {
          servers: { name: string; description?: string }[];
        }
      ).servers.find((server) => server.name === 'spare')?.description;
    await expect.poll(savedDescription).toBe('Edited as JSON');
  }, 30_000);

  it('5g. a delete dialog opens, its button stays red on hover, and Cancel deletes nothing', async () => {
    // Saved: leaving the edit page asks nothing (a dialog here would be dismissed and block it).
    await nav('Servers');
    await page.waitForURL(`${t.gateway.url}/servers`);
    await page.getByRole('button', { name: 'Actions for spare' }).click();
    await page.getByRole('menuitem', { name: 'Delete…' }).click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByText('Delete spare?').waitFor();
    const remove = dialog.getByRole('button', { name: 'Delete spare' });
    const background = () => remove.evaluate((element) => getComputedStyle(element).backgroundColor);
    await page.mouse.move(1, 1);
    await expect.poll(background).toBe('rgb(214, 69, 90)');
    await remove.hover();
    await expect.poll(background).toBe('rgb(185, 58, 76)');
    expect(await remove.evaluate((element) => getComputedStyle(element).color)).toBe('rgb(255, 255, 255)');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await dialog.waitFor({ state: 'detached' });
    await page.locator('[data-server="spare"]').getByRole('link', { name: 'spare', exact: true }).waitFor();
    expect((await api('GET', API_PATHS.server('spare'))).status).toBe(200);
  }, 30_000);

  it('5h. profiles: create one, see it on a server, pick it on Connect, run the Tester through it, filter the Call log, delete it', async () => {
    await nav('Profiles');
    await page.getByRole('region', { name: 'Profile default' }).waitFor();
    await page.getByRole('link', { name: 'New profile' }).click();
    await page.getByLabel('Name', { exact: true }).fill('team');
    await page.getByLabel('Description', { exact: true }).fill('The e2e profile');
    await page.getByLabel('files', { exact: true }).check();
    await page.getByRole('button', { name: 'Create profile' }).click();
    await page.waitForURL(`${t.gateway.url}/profiles`);
    const card = page.getByRole('region', { name: 'Profile team' });
    await card.getByText(`${t.gateway.url}/mcp/p/team`).waitFor();

    // The server's Overview lists it.
    await page.goto(`${t.gateway.url}/servers/files`);
    await page.getByRole('region', { name: 'Connection' }).getByRole('link', { name: 'team' }).waitFor();

    // The Connect page's picker (the Clients page's Manual setup since Sprint 10) changes the snippets.
    await nav('Clients');
    await page.getByRole('tab', { name: 'Manual setup' }).click();
    await choose(page.getByLabel('Profile', { exact: true }), 'team');
    await page.waitForURL(/\/clients\?tab=manual&profile=team$/);
    await page
      .getByRole('tablist', { name: 'Apps' })
      .getByRole('tab', { name: 'Grok Build (formerly Cursor)' })
      .click();
    await page.getByLabel('Grok Build (formerly Cursor) snippet').getByText('/mcp/p/team').waitFor();

    // The Tester runs as the profile.
    await page.goto(`${t.gateway.url}/tester?tool=files__echo`);
    await choose(page.getByLabel('As profile'), 'team');
    await page.getByLabel(/^text/).fill('through the team profile');
    await page.getByRole('status', { name: 'Validation' }).getByText('The arguments match').waitFor();
    await page.getByRole('button', { name: 'Run' }).click();
    await page.getByRole('region', { name: 'Result' }).getByText('through the team profile').waitFor();

    // The Call log filters by it.
    await nav('Calls');
    // The profile filter is under "More filters" since the Calls page redesign.
    await page.getByRole('button', { name: /^More filters/ }).click();
    await choose(page.getByLabel('Profile', { exact: true }), 'team');
    await page.waitForURL(/\/calls\?profile=team$/);
    const rows = page.locator('[data-call]');
    await rows.filter({ hasText: 'files__echo' }).first().waitFor({ timeout: 10_000 });
    await rows
      .first()
      .getByRole('button', { name: /^Details of call \d+ \(files__echo\)$/ })
      .click();
    await page.getByRole('region', { name: 'Call detail' }).getByText('team', { exact: true }).waitFor();

    // Deleting it.
    await nav('Profiles');
    await page.getByRole('button', { name: 'Delete team' }).click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByText(/Clients configured with its URL stop working/).waitFor();
    await dialog.getByRole('button', { name: 'Delete profile' }).click();
    // While the dialog is open the page behind it is aria-hidden, so the card only counts as
    // gone once the dialog has closed.
    await dialog.waitFor({ state: 'detached' });
    await page.locator('[data-profile="team"]').waitFor({ state: 'detached', timeout: 10_000 });
    await expect
      .poll(async () => (await api('GET', '/api/profiles/team')).status, { timeout: 10_000 })
      .toBe(404);
    await page.locator('[data-profile="default"]').waitFor();
  }, 90_000);

  // For the visual check (set MCPIER_E2E_SHOTS to a folder): pages with the fake secret store,
  // which manual runs cannot use, in both themes at two widths.
  it.runIf(process.env.MCPIER_E2E_SHOTS)(
    'screenshots for the visual check',
    async () => {
      const dir = process.env.MCPIER_E2E_SHOTS!;
      await t.secrets.set('demo-token', 'demo-token-value-0000-1111');
      for (const scheme of ['light', 'dark'] as const) {
        for (const width of [1600, 1280, 390]) {
          await page.emulateMedia({ colorScheme: scheme });
          await page.setViewportSize({ width, height: 900 });
          for (const path of [
            '/secrets',
            '/servers',
            '/servers/added?tab=tools',
            '/calls',
            '/calls?tab=searches',
            '/tester?tool=files__add',
          ]) {
            await page.goto(`${t.gateway.url}${path}`);
            await page.waitForTimeout(700);
            await page.screenshot({
              path: join(dir, `${scheme}-${width}-${path.replace(/[^a-z]+/g, '_')}.png`),
              fullPage: true,
            });
          }
        }
      }
      await page.setViewportSize({ width: 1280, height: 900 });
    },
    90_000,
  );

  it('5j. code mode: a script in the Tester, nested in the Call log, its detail, and tokens kept out on Usage', async () => {
    const settings = await fetch(`${t.gateway.url}/api/settings`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${t.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ codeMode: { exposure: 'both' } }),
    });
    expect(settings.status).toBe(200);
    await page.goto(`${t.gateway.url}/tester?mode=script`);
    const editor = page.getByRole('textbox', { name: 'Script' });
    await editor.fill(
      'const text = await tools.files__echo({ text: "x".repeat(3000) });\nconst sum = await tools.files__add({ a: 2, b: 3 });\nreturn { length: text.length, sum: sum.sum };',
    );
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    const result = page.getByRole('region', { name: 'Script result' });
    await result.getByText('"length": 3000').waitFor();
    await result.getByText('tokens kept out').waitFor();

    await nav('Calls');
    const row = page.locator('[data-script="true"]').first();
    await row.getByText('2 tool calls').waitFor();
    await row.getByRole('button', { name: /Show the 2 tool calls/ }).click();
    await expect.poll(() => page.locator('[data-parent]').count()).toBe(2);
    await row.getByRole('button', { name: /^Details of call/ }).click();
    const detail = page.getByRole('region', { name: 'Call detail' });
    await detail.getByText(/^Script \d+$/).waitFor();
    // A stored script is shown read-only, its lines numbered and wrapping (TR-032).
    await detail.locator('pre[aria-label="Script"]').waitFor();
    expect(await detail.locator('pre[aria-label="Script"]').textContent()).toContain('tools.files__add');

    await nav('Usage');
    const kept = page.locator('text=Tokens kept out').first();
    await kept.waitFor();
    await expect.poll(async () => (await page.textContent('main')) ?? '').toMatch(/Scripts\s*1/);
  }, 60_000);

  it('5k. clients: Apply to one, see set up, Undo, see missing; Import two from another, keep one and remove one', async () => {
    const empty = JSON.stringify({ mcpServers: {} }, null, 2);
    clients.write('cursor', empty);
    clients.write(
      'claude-desktop',
      JSON.stringify({
        mcpServers: {
          keepme: { command: 'npx', args: ['-y', 'keep-server'], env: { API_TOKEN: 'tok_E2eClientValue1' } },
          moveme: { url: 'https://example.com/mcp' },
        },
      }),
    );
    await nav('Clients');
    const cursor = page.getByRole('region', { name: 'Grok Build (formerly Cursor)', exact: true });
    await cursor.getByText('Missing').waitFor();
    await cursor.getByRole('button', { name: 'Apply…' }).click();
    const apply = page.getByRole('dialog', { name: 'Apply to Grok Build (formerly Cursor)' });
    await apply.getByText('"url":').waitFor();
    await apply.getByRole('button', { name: 'Apply', exact: true }).click();
    await cursor.getByText('Set up').waitFor();
    expect(JSON.parse(readFileSync(clients.file('cursor'), 'utf8')).mcpServers.mcpier.url).toBe(
      `${t.gateway.url}/mcp`,
    );

    // Undo from the toast.
    await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
    const undo = page.getByRole('dialog', { name: 'Undo in Grok Build (formerly Cursor)' });
    await undo.getByRole('button', { name: 'Undo' }).click();
    await cursor.getByText('Missing').waitFor();
    expect(readFileSync(clients.file('cursor'), 'utf8')).toBe(empty);

    // Import both servers from Claude Desktop, keeping one and removing the other.
    await page
      .getByRole('region', { name: 'Claude Desktop', exact: true })
      .getByRole('link', { name: /^Import \d+ servers?…$/ })
      .click();
    await page
      .getByRole('group', { name: 'In Claude Desktop: moveme' })
      .getByRole('button', { name: 'Remove' })
      .click();
    await page.getByText('Removed').waitFor();
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.waitForURL(`${t.gateway.url}/clients`);
    await nav('Servers');
    await page.getByRole('link', { name: 'keepme', exact: true }).first().waitFor();
    await page.getByRole('link', { name: 'moveme', exact: true }).first().waitFor();
    const desktop = JSON.parse(readFileSync(clients.file('claude-desktop'), 'utf8')) as {
      mcpServers: Record<string, unknown>;
    };
    expect(Object.keys(desktop.mcpServers).sort()).toEqual(['keepme', 'mcpier']);
    expect(readFileSync(t.home.paths.config, 'utf8')).not.toContain('tok_E2eClientValue1');
  });

  it('5l. registry: search, open a result, add it (pinned, a secret), see its provenance, then an update badge, and update it', async () => {
    await page.goto(`${t.gateway.url}/servers/+new?tab=registry`);
    await page.getByLabel('Search the MCP registry').fill('echo');
    // More details opens inside the result's row.
    await page
      .getByRole('list', { name: 'Registry results' })
      .getByRole('button', { name: /^More details: .*Echo fixture/ })
      .click();
    const details = page.getByRole('region', { name: 'Registry server details' });
    await details.getByText('ECHO_TOKEN').waitFor();
    await details.getByRole('button', { name: 'Add…' }).click();
    await page
      .getByRole('note', { name: 'Registry notice' })
      .getByText(/This will run:/)
      .waitFor();
    await page.getByLabel('Environment variable 1 value', { exact: true }).fill('e2e-echo-token');
    await page.getByRole('button', { name: 'Save server' }).click();
    await page.waitForURL(`${t.gateway.url}/servers/echo`);
    await page.getByText('From the MCP registry:').waitFor();
    await waitForStatus(t.gateway, 'echo', 'ready');
    expect(t.gateway.config.config.servers.find((server) => server.name === 'echo')?.registry).toEqual({
      name: 'io.github.mcpier-fixture/echo',
      version: '1.0.0',
      option: 'npm',
    });
    expect(readFileSync(t.home.paths.config, 'utf8')).not.toContain('e2e-echo-token');

    registryHost.publish(echoEntry('1.1.0'));
    await api('POST', '/api/registry/updates/check');
    await page.getByRole('button', { name: 'Update 1.1.0' }).click();
    const dialog = page.getByRole('dialog', { name: 'Update echo' });
    await dialog.getByText(/--fixture-version=1\.1\.0/).waitFor();
    await dialog.getByLabel('ECHO_REGION').fill('eu');
    await dialog.getByRole('button', { name: 'Update' }).click();
    await dialog.waitFor({ state: 'detached' });
    await expect
      .poll(() => t.gateway.config.config.servers.find((server) => server.name === 'echo')?.registry?.version)
      .toBe('1.1.0');
  });

  it('5i. the sign-in lasts: a new browser with the saved state is signed in; a revoke signs it out; localhost moves to 127.0.0.1', async () => {
    // Separate browsers, so the main page's own session is untouched.
    const seen: string[] = [];
    const watch = (opened: Page) => {
      opened.on('console', (message) => {
        if (message.type() === 'error') seen.push(`console (${opened.url()}): ${message.text()}`);
      });
      opened.on('pageerror', (error) => seen.push(`pageerror: ${error.message}`));
    };
    const csp = () =>
      document.addEventListener('securitypolicyviolation', (event) =>
        console.error(`CSP violation: ${event.violatedDirective} ${event.blockedURI}`),
      );
    const first = await chromium.launch({ channel: 'msedge', headless: true });
    let state: Awaited<ReturnType<Awaited<ReturnType<Browser['newContext']>>['storageState']>>;
    try {
      const context = await first.newContext();
      await context.addInitScript(csp);
      const signIn = await context.newPage();
      watch(signIn);
      const { path } = (await (
        await api('POST', DASHBOARD_API_PATHS.sessionCode)
      ).json()) as SessionCodeResponse;
      await signIn.goto(`${t.gateway.url}${path}`);
      await signIn.getByRole('link', { name: 'files', exact: true }).waitFor();
      state = await context.storageState();
    } finally {
      await first.close();
    }
    // The cookie lasts 30 days, belongs to 127.0.0.1, and is HTTP-only and SameSite=Strict.
    const cookie = state.cookies.find((entry) => entry.name === 'mcpier_session')!;
    expect(cookie).toMatchObject({
      domain: '127.0.0.1',
      path: '/',
      httpOnly: true,
      sameSite: 'Strict',
      secure: false,
    });
    expect(cookie.expires * 1000 - Date.now()).toBeGreaterThan(29.9 * 86_400_000);
    expect(cookie.value).not.toBe(t.token);
    expect(state.cookies.some((entry) => entry.name === 'mcpier_admin')).toBe(false);

    const second = await chromium.launch({ channel: 'msedge', headless: true });
    try {
      const context = await second.newContext({ storageState: state });
      await context.addInitScript(csp);
      const again = await context.newPage();
      watch(again);
      await again.goto(`${t.gateway.url}/servers`);
      await again.getByRole('link', { name: 'files', exact: true }).waitFor();

      // Revoke it from the API: the open page shows the signed-out page.
      const { sessions } = (await (await api('GET', '/api/sessions')).json()) as {
        sessions: { id: string; createdAt: string }[];
      };
      const newest = [...sessions].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]!;
      expect((await api('DELETE', `/api/sessions/${newest.id}`)).status).toBe(200);
      await again.getByText('not signed in').waitFor({ timeout: 20_000 });

      // localhost pages land on 127.0.0.1.
      await again.goto(`http://localhost:${t.port}/settings`);
      expect(again.url()).toBe(`${t.gateway.url}/settings`);
    } finally {
      await second.close();
    }
    // Signed-out pages log their 401s by design; nothing else may be logged.
    expect(
      seen.filter((problem) => !problem.includes('status of 401 (Unauthorized)')),
      seen.join(' | '),
    ).toEqual([]);
  }, 90_000);

  it('5m. adding a long skill: its buttons stay in the window, on a small screen too (TR-093)', async () => {
    const text = `---\nname: long-skill\ndescription: ${'What it is for. '.repeat(40)}\n---\n\n${'A line of the skill.\n\n'.repeat(300)}`;
    const before = page.viewportSize()!;
    for (const size of [
      { width: 1280, height: 640 },
      { width: 390, height: 600 },
    ]) {
      await page.setViewportSize(size);
      await page.goto(`${t.gateway.url}/skills`);
      await page.getByRole('button', { name: /^Add/ }).first().click();
      const dialog = page.getByRole('dialog', { name: 'Add a skill' });
      await dialog.getByText('File', { exact: true }).click();
      await dialog
        .getByLabel('A SKILL.md')
        .setInputFiles({ name: 'SKILL.md', mimeType: 'text/markdown', buffer: Buffer.from(text) });
      await dialog.getByLabel('Text of SKILL.md').waitFor();
      const inside = async (locator: ReturnType<Page['locator']>) => {
        const box = (await locator.boundingBox())!;
        return (
          box.y >= 0 && box.x >= 0 && box.y + box.height <= size.height && box.x + box.width <= size.width
        );
      };
      expect(await inside(dialog), JSON.stringify(size)).toBe(true);
      for (const name of ['Cancel', 'Save', 'Close'])
        expect(await inside(dialog.getByRole('button', { name, exact: true })), `${name} ${size.width}`).toBe(
          true,
        );
      // The buttons end the dialog: nothing shows beneath them.
      const footer = (await dialog.locator('[data-slot="dialog-footer"]').boundingBox())!;
      const whole = (await dialog.boundingBox())!;
      expect(Math.abs(whole.y + whole.height - (footer.y + footer.height))).toBeLessThan(3);
      // What lies between scrolls: the last field can be reached.
      const last = dialog.getByLabel('Belongs to');
      await last.scrollIntoViewIfNeeded();
      await last.focus();
      expect(await inside(last)).toBe(true);
      const at = (await last.boundingBox())!;
      const bar = (await dialog.locator('[data-slot="dialog-footer"]').boundingBox())!;
      expect(at.y + at.height, 'not behind the buttons').toBeLessThanOrEqual(bar.y);
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await dialog.waitFor({ state: 'detached' });
    }
    await page.setViewportSize(before);
  }, 60_000);

  it('5n. exports the call log as a file (TR-094)', async () => {
    await page.goto(`${t.gateway.url}/calls`);
    await page.getByRole('button', { name: 'Export…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Export calls' });
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('link', { name: 'Export' }).click(),
    ]);
    expect(file.suggestedFilename()).toMatch(/^mcpier-calls-.*\.json$/);
    const { calls } = JSON.parse(readFileSync(await file.path(), 'utf8')) as { calls: unknown[] };
    expect(calls.length).toBeGreaterThan(0);
    await dialog.waitFor({ state: 'detached' });
    expect(page.url()).toBe(`${t.gateway.url}/calls`);
  }, 30_000);

  it('6. signing out shows the not-signed-in page', async () => {
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByText('not signed in').waitFor();
    const cookies = await page.context().cookies();
    expect(cookies.some((cookie) => cookie.name === 'mcpier_admin')).toBe(false);
    expect(cookies.some((cookie) => cookie.name === 'mcpier_session')).toBe(false);
  }, 30_000);

  it('no CSP violation, console error or browser storage along the way', async () => {
    const storage = await page.evaluate(() => ({
      local: localStorage.length,
      session: sessionStorage.length,
      idb: (window as unknown as { __idbOpened: number }).__idbOpened,
    }));
    expect(storage).toEqual({ local: 0, session: 0, idb: 0 });
    // While signed out (the first visit, and after signing out) /api/status answers 401 by
    // design, and the browser logs every failed request as a console error. So does a registry
    // result's icon that does not exist (`/api/registry/icon` answers 404 by design, and the row
    // shows its letter tile). So does a registry icon still being
    // fetched after 2.5 s: `/api/registry/icon` answers 503 with retry-after by design (TR-019),
    // and under load that answer can land after the walk has left the registry tab (TR-039). The
    // dashboard reaches no other 503. Nothing else may.
    const expected = (problem: string) =>
      problem.includes('status of 401 (Unauthorized)') ||
      problem.includes('status of 503 (Service Unavailable)') ||
      (problem.includes('status of 404 (Not Found)') && problem.includes('/api/registry/icon?'));
    expect(
      problems.filter((problem) => !expected(problem)),
      problems.join(' | '),
    ).toEqual([]);
    expect(problems.filter((problem) => problem.includes('401')).length).toBeLessThanOrEqual(2);
  });
});

// Only when the real tests cannot run: one skipped entry that says why.
if (!edgeInstalled || !built) {
  describe('dashboard in Edge', () => {
    it.skip(`skipped: ${!edgeInstalled ? 'Microsoft Edge is not installed' : 'the dashboard is not built (run pnpm build)'}`, () => {});
  });
}

// A computer without a browser (a server reached over SSH): what to run on one's own computer.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getPlatform } from '@mcpier/core';
import { noBrowserLines, tunnelCommand } from '../src/tunnel.js';
import { runCli } from '../../../test/helpers/cli.js';
import { getFreePort } from '../../../test/helpers/ports.js';
import { createTempHome } from '../../../test/helpers/temp-home.js';

describe('the tunnel', () => {
  it('uses the address and port of this SSH connection, else the computer name', () => {
    const over = (SSH_CONNECTION?: string) =>
      tunnelCommand(47800, SSH_CONNECTION === undefined ? {} : { SSH_CONNECTION }, 'ann', 'vps');
    expect(over('198.51.100.9 51234 203.0.113.7 22')).toBe('ssh -L 47800:127.0.0.1:47800 ann@203.0.113.7');
    expect(over('198.51.100.9 51234 203.0.113.7 2222')).toBe(
      'ssh -L 47800:127.0.0.1:47800 -p 2222 ann@203.0.113.7',
    );
    expect(over('2001:db8::9 51234 2001:db8::1 22')).toBe('ssh -L 47800:127.0.0.1:47800 ann@2001:db8::1');
    expect(over()).toBe('ssh -L 47800:127.0.0.1:47800 ann@vps');
    expect(over('')).toBe('ssh -L 47800:127.0.0.1:47800 ann@vps');
  });

  it('is followed by the link, how long it lasts and how to get a new one', () => {
    const lines = noBrowserLines(
      { url: 'http://127.0.0.1:5000/x', port: 5000, lasts: '10 minutes', again: 'mcpier auth login notion' },
      { SSH_CONNECTION: '1.1.1.1 1 203.0.113.7 22' },
    );
    expect(lines).toEqual([
      'There is no browser here. On your own computer, open a tunnel first:',
      expect.stringMatching(/^ {2}ssh -L 5000:127\.0\.0\.1:5000 \S+@203\.0\.113\.7$/),
      '(Use the address you sign in to this server with, if it is another one.)',
      'Then open this link there within 10 minutes (for a new one: mcpier auth login notion):',
      '  http://127.0.0.1:5000/x',
    ]);
  });
});

describe.runIf(process.platform === 'linux')('start and open without a browser (Linux)', () => {
  it('print the tunnel and a link that works; --print-url keeps the link alone on standard output', async () => {
    const home = createTempHome();
    const port = await getFreePort();
    const env: NodeJS.ProcessEnv = {
      ...home.env(port),
      MCPIER_TEST_TTY: '1',
      SSH_CONNECTION: '1.1.1.1 1 203.0.113.7 22',
    };
    delete env.DISPLAY;
    delete env.WAYLAND_DISPLAY;
    expect(getPlatform().hasBrowser(env)).toBe(false);
    const signsIn = async (text: string) => {
      const url = new RegExp(`http://127\\.0\\.0\\.1:${port}/\\S+`).exec(
        text.split('Then open this link')[1]!,
      )![0];
      const response = await fetch(url, { redirect: 'manual' });
      expect(response.headers.get('set-cookie')).toBeTruthy();
    };
    try {
      const started = await runCli(['start'], env);
      expect(started.stdout).toContain(`  ssh -L ${port}:127.0.0.1:${port} `);
      expect(started.stdout).not.toContain('Opened the dashboard');
      await signsIn(started.stdout);
      const opened = await runCli(['open'], env);
      expect(opened.stdout).toContain(
        'Then open this link there within 60 seconds (for a new one: mcpier open):',
      );
      await signsIn(opened.stdout);
      const printed = await runCli(['open', '--print-url'], env);
      expect(printed.stdout.trim().split('\n')).toHaveLength(1);
      expect(printed.stderr).toContain(`ssh -L ${port}:127.0.0.1:${port} `);
      // A screen and xdg-open, but no browser behind it: the link is printed all the same.
      const bin = join(home.dir, 'bin');
      mkdirSync(bin);
      writeFileSync(join(bin, 'xdg-open'), '#!/bin/sh\nexit 3\n', { mode: 0o755 });
      const screen = { ...env, DISPLAY: ':9', SSH_CONNECTION: '', PATH: `${bin}:${env.PATH}` };
      expect(getPlatform().hasBrowser(screen)).toBe(true);
      for (const command of ['start', 'open']) {
        const failed = await runCli([command], screen);
        expect(failed.code, failed.stderr).toBe(0);
        expect(failed.stdout).not.toContain('Opened the dashboard');
        await signsIn(failed.stdout);
      }
      const quiet = await runCli(['start', '--no-open'], env);
      expect(quiet.stdout).not.toContain('ssh -L');
    } finally {
      await runCli(['stop'], env);
      await home.cleanup();
    }
  });
});

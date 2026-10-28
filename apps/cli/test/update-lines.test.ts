// Sprint 8, Phase 5: the update line `mcpier status` and `mcpier doctor` print, with the command
// for each install mode, and doctor's update check from the stored state.
import { writeFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { ensureDataDir, FakePlatform } from '@mcpier/core';
import {
  AUTOSTART_TEST_TASK_PREFIX,
  PACKAGE_NAME,
  updateCommand,
  type InstallMode,
  type UpdateStatus,
} from '@mcpier/shared';
import { runDoctor } from '../src/doctor/checks.js';
import { updateLine } from '../src/format.js';
import { createTempHome, type TempHome } from '../../../test/helpers/temp-home.js';

const homes: TempHome[] = [];
afterAll(async () => {
  for (const home of homes) await home.cleanup();
});

const status = (mode: InstallMode, overrides: Partial<UpdateStatus> = {}): UpdateStatus => ({
  enabled: true,
  current: '1.2.0',
  mode,
  latest: '1.3.0',
  checkedAt: '2026-10-24T10:00:00.000Z',
  available: true,
  notice: true,
  command: updateCommand(mode),
  ...overrides,
});

describe('the update line', () => {
  it.each([
    ['global', 'npm install -g mcpier-gateway@latest'],
    ['npx', 'npx -y mcpier-gateway@latest'],
    ['repo', 'Pull the latest changes in the MCPier repository, then run: pnpm install && pnpm build'],
  ] as const)('%s: the command for the mode', (mode, command) => {
    expect(updateLine(status(mode))).toBe(`MCPier 1.3.0 is available (this is 1.2.0). To update: ${command}`);
  });

  it('up to date, not checked, off, and unavailable', () => {
    expect(updateLine(status('global', { available: false, latest: '1.2.0' }))).toMatch(
      /^MCPier 1\.2\.0 is up to date \(checked .+\)\.$/,
    );
    expect(updateLine(status('global', { available: false, latest: undefined, checkedAt: undefined }))).toBe(
      'MCPier has not checked for updates yet.',
    );
    expect(updateLine(status('global', { enabled: false }))).toMatch(/^Update checks are off/);
    expect(
      updateLine(status('global', { enabled: false, note: 'Update checks are off under the test guard.' })),
    ).toBe('Update checks are off under the test guard.');
  });
});

describe("doctor's update check (no gateway: the stored state)", () => {
  async function doctor(stored: object | undefined, mode: InstallMode) {
    const home = createTempHome();
    homes.push(home);
    const platform = new FakePlatform();
    await ensureDataDir(home.dir, platform);
    // Since 1.3.0 the file names the package it was checked for; one without it is ignored.
    if (stored) writeFileSync(home.paths.updateFile, JSON.stringify({ package: PACKAGE_NAME, ...stored }));
    const report = await runDoctor({
      env: { PATH: '' },
      paths: home.paths,
      cliVersion: '1.2.0',
      nodeVersion: '24.21.0',
      files: platform.files,
      skipped: 'test',
      autostartTaskName: `${AUTOSTART_TEST_TASK_PREFIX}update`,
      probe: async () => ({ kind: 'none' }),
      adminGet: async () => {
        throw new Error('not running');
      },
      install: { mode, root: home.dir, entry: 'x', nodePath: process.execPath, version: '1.2.0' },
    });
    return report.checks.find((check) => check.id === 'update')!;
  }

  it('a newer version warns with the command for the mode', async () => {
    const check = await doctor({ latest: '2.0.0', checkedAt: '2026-10-24T10:00:00.000Z' }, 'global');
    expect(check).toMatchObject({
      status: 'warn',
      message: 'MCPier 2.0.0 is available (this is 1.2.0).',
      fix: 'npm install -g mcpier-gateway@latest',
    });
    expect((await doctor({ latest: '2.0.0' }, 'npx')).fix).toBe('npx -y mcpier-gateway@latest');
  });

  it('up to date or not checked yet passes', async () => {
    expect((await doctor({ latest: '1.2.0', checkedAt: '2026-10-24T10:00:00.000Z' }, 'repo')).status).toBe(
      'pass',
    );
    expect(await doctor(undefined, 'repo')).toMatchObject({
      status: 'pass',
      message: 'MCPier has not checked for updates yet.',
    });
  });
});

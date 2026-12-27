// Sprint 9, Phase 2: the autostart task runs `start --no-open`, and doctor warns about a task
// (written by 1.2.0) that runs `start` without it, with "mcpier autostart enable" as the fix.
import { afterAll, describe, expect, it } from 'vitest';
import { autostartAction, ensureDataDir, FakeAutostart, FakePlatform, splitWindowsArgs } from '@mcpier/core';
import { AUTOSTART_TEST_TASK_PREFIX, type DoctorReport } from '@mcpier/shared';
import { autostartEnable } from '../src/commands/autostart.js';
import { runDoctor } from '../src/doctor/checks.js';
import { CLI_ENTRY } from '../../../test/helpers/cli.js';
import { createTempHome, type TempHome } from '../../../test/helpers/temp-home.js';

const TASK = `${AUTOSTART_TEST_TASK_PREFIX}no-open`;
const homes: TempHome[] = [];
afterAll(async () => {
  for (const home of homes) await home.cleanup();
});

async function doctor(control: FakeAutostart): Promise<DoctorReport> {
  const home = createTempHome();
  homes.push(home);
  const platform = new FakePlatform();
  await ensureDataDir(home.dir, platform);
  return runDoctor({
    env: { PATH: '' },
    paths: home.paths,
    cliVersion: '1.3.0',
    nodeVersion: '24.21.0',
    files: platform.files,
    autostart: control,
    autostartTaskName: TASK,
    probe: async () => ({ kind: 'none' }),
    adminGet: async () => {
      throw new Error('not running');
    },
  });
}

describe.runIf(process.platform === 'win32')('autostart and --no-open (Windows)', () => {
  it('autostart enable writes start --no-open', async () => {
    const control = new FakeAutostart();
    await autostartEnable(
      { cliEntry: CLI_ENTRY },
      { control, taskName: TASK, nodePath: process.execPath, env: {}, out: () => {} },
    );
    expect(splitWindowsArgs(control.tasks.get(TASK)!.arguments).slice(3)).toEqual(['start', '--no-open']);
    expect((await doctor(control)).checks.find((check) => check.id === 'autostart-open')).toBeUndefined();
  });

  it('doctor warns when the task runs start without --no-open', async () => {
    const control = new FakeAutostart();
    const current = autostartAction({ nodePath: process.execPath, cliEntry: CLI_ENTRY });
    // What 1.2.0 wrote: the same action without --no-open.
    await control.enable(TASK, { ...current, arguments: current.arguments.replace(/ --no-open$/, '') });
    const check = (await doctor(control)).checks.find((entry) => entry.id === 'autostart-open');
    expect(check).toMatchObject({
      area: 'gateway',
      status: 'warn',
      message: expect.stringContaining('without "--no-open"'),
      fix: 'Run: mcpier autostart enable',
    });
  });
});

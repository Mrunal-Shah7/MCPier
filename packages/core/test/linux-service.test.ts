// The systemd user service of Linux: its unit file, what is asked of systemd, and the test guard. The
// tools are faked, so this runs on Windows too; the last part uses a real `MCPierTest-…` service.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AUTOSTART_SERVICE_NAME, AUTOSTART_TEST_TASK_PREFIX } from '@mcpier/shared';
import { FORBIDDEN_HOME_ENV, ServiceUnavailableError, type AutostartAction } from '../src/index.js';
import { SystemdService, checkServiceName, type SystemdHost } from '../src/platform/linux/service.js';
import { buildUnit, parseUnit } from '../src/platform/linux/unit-file.js';

const NAME = `${AUTOSTART_TEST_TASK_PREFIX}unit`;
const action = (change: Partial<AutostartAction> = {}): AutostartAction => ({
  command: '/opt/node/bin/node',
  args: ['/opt/mcpier/mcpier.js', 'run-gateway'],
  arguments: '/opt/mcpier/mcpier.js run-gateway',
  env: { PATH: '/opt/node/bin:/usr/bin' },
  workingDirectory: '/home/ann/.local/share/mcpier',
  ...change,
});

describe('the unit file', () => {
  it('is exactly this', () => {
    expect(buildUnit(action({ env: { PATH: '/usr/bin', MCPIER_PORT: '5000' } }))).toBe(`[Unit]
Description=MCPier
StartLimitIntervalSec=60
StartLimitBurst=5

[Service]
Type=exec
ExecStart=:"/opt/node/bin/node" "/opt/mcpier/mcpier.js" "run-gateway"
WorkingDirectory=/home/ann/.local/share/mcpier
Environment="PATH=/usr/bin"
Environment="MCPIER_PORT=5000"
KillMode=mixed
TimeoutStopSec=20
Restart=on-failure
RestartSec=2
OOMPolicy=continue

[Install]
WantedBy=default.target
`);
  });

  it('keeps awkward names, and reads them back', () => {
    const awkward = '/srv/a b %h $HOME é';
    const given = action({
      command: `${awkward}/node`,
      args: [`${awkward}/"it's" \\ mcpier.js`, 'run-gateway'],
      env: { PATH: awkward, MCPIER_HOME: 'a=b"c\\' },
      workingDirectory: awkward,
    });
    const text = buildUnit(given);
    expect(text).toContain('ExecStart=:"/srv/a b %%h $HOME é/node"');
    expect(text).toContain('WorkingDirectory=/srv/a b %%h $HOME é\n');
    const { arguments: _shown, ...rest } = given;
    expect(parseUnit(text)).toEqual(rest);
  });

  it.each(['"', "'", '\\', '\n'])('refuses a program or folder with %j in its path', (bad) => {
    const message = /systemd cannot use the path .*Move it to a folder without quotes or backslashes\./s;
    expect(() => buildUnit(action({ command: `/opt/a${bad}b/node` }))).toThrow(message);
    expect(() => buildUnit(action({ workingDirectory: `/opt/a${bad}b` }))).toThrow(message);
  });

  it('refuses a line break in any value, and does not read a unit of something else', () => {
    expect(() => buildUnit(action({ env: { PATH: 'a\nExecStart=evil' } }))).toThrow('line break');
    expect(parseUnit('[Service]\nExecStart=/usr/bin/true\n')).toBeUndefined();
  });
});

describe('asking systemd', () => {
  let root: string;
  let calls: string[];
  let answers: Record<string, string | Error>;
  let there: Set<string>;
  let owners: Record<string, number>;
  let env: NodeJS.ProcessEnv;
  let service: SystemdService;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'mcpier-units-'));
    calls = [];
    answers = {};
    there = new Set(['/run/systemd/system', '/run/user/1000/bus']);
    owners = {};
    env = { PATH: '/usr/bin' };
    const host: SystemdHost = {
      env,
      uid: 1000,
      user: 'ann',
      unitDir: root.replaceAll('\\', '/'),
      exists: (path) => there.has(path) || (path.startsWith(root.replaceAll('\\', '/')) && existsSync(path)),
      ownerOf: (path) => owners[path],
      run: async (tool, args, used) => {
        const line = `${tool} ${args.join(' ')}`;
        calls.push(tool === 'systemctl' ? `[${used.XDG_RUNTIME_DIR}] ${line}` : line);
        const answer = Object.entries(answers).find(([key]) => line.includes(key))?.[1] ?? '';
        if (answer instanceof Error) throw answer;
        return answer;
      },
    };
    service = new SystemdService(host);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const linked = () => {
    mkdirSync(join(root, 'default.target.wants'), { recursive: true });
    writeFileSync(join(root, 'default.target.wants', `${NAME}.service`), '');
  };

  it('writes, enables, reads, and removes the service', async () => {
    expect(await service.query(NAME)).toBeUndefined();
    expect(await service.status(NAME)).toBeUndefined();
    await service.enable(NAME, action());
    // Written but turned off by hand: it does not start by itself.
    expect(await service.query(NAME)).toBeUndefined();
    linked();
    expect(await service.query(NAME)).toEqual(action());
    expect(calls).toEqual([
      '[/run/user/1000] systemctl --user daemon-reload',
      `[/run/user/1000] systemctl --user enable --quiet ${NAME}.service`,
    ]);

    calls.length = 0;
    answers['reset-failed'] = new Error('Unit not loaded.');
    expect(await service.disable(NAME)).toBe(true);
    expect(calls.map((call) => call.split('--user ')[1])).toEqual([
      `stop ${NAME}.service`,
      `disable --quiet ${NAME}.service`,
      'daemon-reload',
      `reset-failed ${NAME}.service`,
    ]);
    expect(existsSync(join(root, `${NAME}.service`))).toBe(false);
    expect(await service.disable(NAME)).toBe(false);
  });

  it('clears earlier failures before a start: systemd refuses one after five', async () => {
    answers['reset-failed'] = new Error('Unit not loaded.');
    await service.start(NAME);
    expect(calls.map((call) => call.split('--user ')[1])).toEqual([
      `reset-failed ${NAME}.service`,
      `start ${NAME}.service`,
    ]);
    answers[`start ${NAME}`] = new Error('Job failed.');
    await expect(service.start(NAME)).rejects.toThrow('Job failed.');
  });

  it.each([
    ['active', 'success', '0', { state: 'active' }],
    ['deactivating', 'success', '0', { state: 'active' }],
    ['activating', 'exit-code', '1', { state: 'activating' }],
    ['inactive', 'success', '0', { state: 'inactive' }],
    ['failed', 'exit-code', '1', { state: 'failed', lastFailure: 'exit code 1' }],
    ['failed', 'signal', '9', { state: 'failed', lastFailure: 'signal 9' }],
    ['failed', 'start-limit-hit', '0', { state: 'failed', lastFailure: 'start-limit-hit' }],
  ])('the status: %s, %s', async (state, result, code, expected) => {
    await service.enable(NAME, action({ env: { PATH: '', MCPIER_PORT: '5000' } }));
    answers['show MCPier'] = `Result=${result}\nExecMainStatus=${code}\nActiveState=${state}\n`;
    answers['show-user'] = 'Linger=yes\n';
    expect(await service.status(NAME)).toEqual({
      home: '/home/ann/.local/share/mcpier',
      port: 5000,
      lingering: true,
      ...expected,
    });
  });

  it('lingering: on, turned on, or refused with the command that does it', async () => {
    answers['show-user'] = 'Linger=yes\n';
    expect(await service.linger()).toEqual({ on: true });
    expect(calls).toEqual(['loginctl show-user 1000 -p Linger']);
    // Fails for a user who is neither signed in nor lingering.
    answers['show-user'] = new Error('User ID 1000 is not logged in or lingering');
    answers['enable-linger'] = new Error('Access denied');
    expect(await service.linger()).toEqual({ on: false, command: 'sudo loginctl enable-linger ann' });
    expect(calls).toContain('loginctl --no-ask-password enable-linger 1000');
    // Under the test guard it is never turned on: it would outlast the test.
    calls.length = 0;
    env[FORBIDDEN_HOME_ENV] = '/home/ann/.local/share/mcpier';
    expect(await service.linger()).toMatchObject({ on: false });
    expect(calls.filter((call) => call.includes('enable-linger'))).toEqual([]);
  });

  it('without systemd or a session it says so, before anything is changed', async () => {
    const unavailable = async (why: string, message: string) => {
      const error = await service.enable(NAME, action()).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ServiceUnavailableError);
      expect(error).toMatchObject({ why, message });
      await expect(service.prepare(NAME, action())).rejects.toThrow(message);
      expect(existsSync(join(root, `${NAME}.service`))).toBe(false);
      expect(calls).toEqual([]);
    };
    there = new Set(['/run/systemd/system']);
    await unavailable(
      'no-session',
      'You have no session of your own here (after su or sudo -i, for example). Sign in as ann over SSH and try again.',
    );
    there = new Set();
    await unavailable('no-systemd', 'systemd is not running here. Use mcpier start --foreground.');
    // A unit from before can be removed all the same.
    writeFileSync(join(root, `${NAME}.service`), buildUnit(action()));
    expect(await service.disable(NAME)).toBe(true);
    expect(existsSync(join(root, `${NAME}.service`))).toBe(false);
  });

  it('a socket with nobody behind it: said before anything is changed, and never in the way', async () => {
    answers.systemctl = new Error('Failed to connect to bus: No such file or directory');
    const error = await service.prepare(NAME, action()).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect((error as Error).message).toBe(
      'systemd does not answer here (Failed to connect to bus: No such file or directory). Sign in as ann over SSH and try again.',
    );
    // A unit that is there already: `start` then runs MCPier without it, and it can be removed.
    writeFileSync(join(root, `${NAME}.service`), buildUnit(action()));
    linked();
    await expect(service.status(NAME)).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(await service.disable(NAME)).toBe(true);
    expect(existsSync(join(root, `${NAME}.service`))).toBe(false);
    expect(existsSync(join(root, 'default.target.wants', `${NAME}.service`))).toBe(false);
  });

  it('undo puts back nothing, the unit as it was, and one that was turned off by hand', async () => {
    const file = join(root, `${NAME}.service`);
    const none = await service.prepare(NAME, action());
    expect(none.existed).toBe(false);
    await service.enable(NAME, action());
    await none.undo();
    expect(existsSync(file)).toBe(false);

    const former = buildUnit(action({ env: { PATH: '/former' } }));
    writeFileSync(file, former);
    const off = await service.prepare(NAME, action());
    expect(off.existed).toBe(true);
    await service.enable(NAME, action());
    calls.length = 0;
    await off.undo();
    expect(readFileSync(file, 'utf8')).toBe(former);
    expect(calls.map((call) => call.split('--user ')[1])).toEqual([
      'daemon-reload',
      `disable --quiet ${NAME}.service`,
    ]);
    linked();
    const on = await service.prepare(NAME, action());
    calls.length = 0;
    await on.undo();
    expect(calls.at(-1)).toContain(`enable --quiet ${NAME}.service`);
  });

  it('finds its session by either socket, and takes only a runtime folder of its own', async () => {
    there = new Set(['/run/systemd/system', '/run/user/1000/systemd/private', '/mine/bus']);
    env.XDG_RUNTIME_DIR = '/run/user/0';
    owners['/run/user/0'] = 0;
    await service.stop(NAME);
    env.XDG_RUNTIME_DIR = '/mine';
    owners['/mine'] = 1000;
    await service.stop(NAME);
    expect(calls.map((call) => call.split(' ')[0])).toEqual(['[/run/user/1000]', '[/mine]']);
  });

  it('a unit MCPier did not write is not taken for its own', async () => {
    writeFileSync(join(root, `${NAME}.service`), '[Service]\nExecStart=/usr/bin/true\n');
    linked();
    await expect(service.query(NAME)).rejects.toThrow('was not written by MCPier');
  });

  it('the test guard: only test names, and the real service does not exist', async () => {
    expect(process.env[FORBIDDEN_HOME_ENV]).toBeTruthy();
    const refused = /Refusing to use the service "mcpier" under tests/;
    expect(() => checkServiceName(AUTOSTART_SERVICE_NAME)).toThrow(refused);
    expect(() => checkServiceName(AUTOSTART_SERVICE_NAME, {})).not.toThrow();
    expect(() => checkServiceName('../evil', {})).toThrow('Not a valid service name');
    for (const call of [
      service.query(AUTOSTART_SERVICE_NAME),
      service.enable(AUTOSTART_SERVICE_NAME, action()),
      service.disable(AUTOSTART_SERVICE_NAME),
      service.start(AUTOSTART_SERVICE_NAME),
      service.stop(AUTOSTART_SERVICE_NAME),
    ])
      await expect(call).rejects.toThrow(refused);
    expect(service.defaultName).toBe('mcpier');
    env[FORBIDDEN_HOME_ENV] = '/home/ann/.local/share/mcpier';
    writeFileSync(join(root, 'mcpier.service'), buildUnit(action()));
    expect(await service.status(AUTOSTART_SERVICE_NAME)).toBeUndefined();
    env.MCPIER_TEST_SERVICE = NAME;
    expect(service.defaultName).toBe(NAME);
    expect(calls).toEqual([]);
  });
});

/** Whether this user's systemd answers. */
function systemdAnswers(): boolean {
  if (process.platform !== 'linux') return false;
  try {
    const env = { ...process.env, XDG_RUNTIME_DIR: `/run/user/${process.getuid!()}` };
    execFileSync('systemctl', ['--user', 'show-environment'], { env, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

describe.runIf(systemdAnswers())('a real service under a test-only name (Linux)', () => {
  const name = `${AUTOSTART_TEST_TASK_PREFIX}${randomBytes(4).toString('hex')}`;
  const service = new SystemdService();
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mcpier unit %h $HOME é '));
  });
  afterEach(async () => {
    await service.disable(name).catch(() => false);
    rmSync(dir, { recursive: true, force: true });
  });

  it('gets its values exactly, starts again after a kill, and leaves nothing after a stop', async () => {
    const script = join(dir, 'server.mjs');
    writeFileSync(
      script,
      `import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
const child = spawn('sleep', ['300'], { detached: true, stdio: 'ignore' });
appendFileSync('runs', JSON.stringify([process.pid, child.pid, process.cwd(), process.env.VALUE, process.argv[2]]) + '\\n');
process.on('SIGTERM', () => process.exit(0));
setInterval(() => {}, 1000);
`,
    );
    const awkward = `a "b" 'c' \\d %h $HOME é`;
    await service.enable(name, {
      command: process.execPath,
      args: [script, awkward],
      arguments: '',
      env: { VALUE: awkward, PATH: '/usr/bin:/bin' },
      workingDirectory: dir,
    });
    expect(await service.query(name)).toMatchObject({ args: [script, awkward], env: { VALUE: awkward } });
    const runs = () =>
      existsSync(join(dir, 'runs'))
        ? readFileSync(join(dir, 'runs'), 'utf8')
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line) as [number, number, string, string, string])
        : [];
    const until = async (check: () => boolean | Promise<boolean>) => {
      for (const end = Date.now() + 15_000; !(await check());) {
        if (Date.now() > end) throw new Error('timed out waiting');
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };
    const gone = (pid: number) => !existsSync(`/proc/${pid}`);

    await service.start(name);
    await until(() => runs().length === 1);
    const [first] = runs();
    expect(first!.slice(2)).toEqual([dir, awkward, awkward]);
    expect((await service.status(name))?.state).toBe('active');

    process.kill(first![0], 'SIGKILL');
    await until(() => runs().length === 2);
    // The child had a session of its own; the service took it along.
    expect(gone(first![1])).toBe(true);

    const [, second] = runs();
    await service.stop(name);
    expect([gone(second![0]), gone(second![1])]).toEqual([true, true]);
    expect((await service.status(name))?.state).toBe('inactive');
    expect(await service.disable(name)).toBe(true);
    expect(await service.status(name)).toBeUndefined();
  }, 60_000);
});

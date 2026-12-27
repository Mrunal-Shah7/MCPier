// The install smoke test (Sprint 8, Phase 4): installs the packed tarball with plain npm into a
// temporary prefix, with a temporary npm cache and a temporary MCPIER_HOME, and checks that the
// installed MCPier runs: version and install mode, /mcp for a modern and a legacy client and a
// profile path, the dashboard in Edge without a CSP violation or console error, the stdio bridge,
// doctor, and the npx mode. Never touches the user's global npm folder, npm cache, data
// directory, Credential Manager or logon task, and removes everything it created.
//
// Usage: node scripts/smoke-install.mjs [path to the .tgz] [--steps 1,2,3]
// Needs the network (npm fetches the dependencies) and, on Windows, Microsoft Edge (step 4, which
// Linux skips). On Linux one step more (7.5): MCPier is killed, and none of its servers is left.
import { execFileSync, spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { npmCli } from './pack-package.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const stepsArg = args.indexOf('--steps');
const only = stepsArg >= 0 ? new Set(args[stepsArg + 1].split(',').map(Number)) : undefined;
// Always an absolute path: npm reads a relative "dist/<name>.tgz" as a GitHub "user/repo"
// shorthand and runs git to fetch it (BUGS Sprint 9, process slip).
const given = args.find((arg) => arg.endsWith('.tgz'));
const tarball = given
  ? resolve(given)
  : join(
      root,
      'dist',
      readdirSync(join(root, 'dist'))
        .filter((file) => file.endsWith('.tgz'))
        .sort()
        .at(-1) ?? '',
    );
if (!existsSync(tarball)) throw new Error(`No tarball: run "pnpm package:pack" first (${tarball})`);
const manifest = JSON.parse(readFileSync(join(root, 'dist', 'package', 'package.json'), 'utf8'));

const temp = mkdtempSync(join(tmpdir(), 'mcpier-smoke-'));
const prefix = join(temp, 'prefix');
const cache = join(temp, 'npm-cache');
const home = join(temp, 'home');
const onWindows = process.platform === 'win32';
const realHome = onWindows
  ? join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'MCPier')
  : join(homedir(), '.local', 'share', 'mcpier');
/** Where npm puts a global install under its prefix. */
const modules = onWindows ? join(prefix, 'node_modules') : join(prefix, 'lib', 'node_modules');
const bin = onWindows ? join(prefix, 'mcpier.cmd') : join(prefix, 'bin', 'mcpier');
const installed = join(modules, manifest.name);
const entry = join(installed, 'lib', 'mcpier.js');
const fixture = join(root, 'packages', 'test-fixtures', 'dist', 'stdio-server.js');
const results = [];

function freePort() {
  return new Promise((resolve) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}
const port = await freePort();
// Sprint 10: client folders under the temporary folder, and the fixture MCP registry.
const clientRoot = join(temp, 'clients');
// Its own process: the CLI runs synchronously here, which would block a host in this process.
const registryProcess = spawn(
  process.execPath,
  [join(root, 'packages', 'test-fixtures', 'dist', 'registry-host-main.js')],
  { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] },
);
const registryHost = {
  base: await new Promise((resolveBase, reject) => {
    registryProcess.stdout.on('data', (chunk) => {
      const ready = /READY (\S+)/.exec(String(chunk));
      if (ready) resolveBase(ready[1]);
    });
    registryProcess.once('exit', () => reject(new Error('the fixture registry exited')));
  }),
  close: async () => registryProcess.kill(),
};
const base = `http://127.0.0.1:${port}`;
// The test guard: the installed MCPier refuses the real data directory, Credential Manager and task.
const env = {
  ...process.env,
  MCPIER_HOME: home,
  MCPIER_PORT: String(port),
  MCPIER_TEST_FORBIDDEN_HOME: realHome,
  MCPIER_TEST_CLIENT_ROOT: clientRoot,
  MCPIER_TEST_REGISTRY_URL: registryHost.base,
  npm_config_cache: cache,
  npm_config_prefix: prefix,
};
delete env.npm_config_global;

const npm = (npmArgs, options = {}) =>
  execFileSync(process.execPath, [npmCli(), ...npmArgs, '--cache', cache], {
    encoding: 'utf8',
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  });
const mcpier = (cliArgs, options = {}) => {
  try {
    return {
      code: 0,
      out: execFileSync(process.execPath, [entry, ...cliArgs], {
        encoding: 'utf8',
        env,
        windowsHide: true,
        ...options,
      }),
    };
  } catch (error) {
    return { code: error.status ?? 1, out: `${error.stdout ?? ''}${error.stderr ?? ''}` };
  }
};

async function step(number, title, run) {
  if (only && !only.has(number)) return;
  const started = Date.now();
  try {
    const detail = await run();
    results.push({ number, title, ok: true, detail, ms: Date.now() - started });
    console.log(`ok   ${number}. ${title}\n${indent(detail)}`);
  } catch (error) {
    const causes = [];
    for (let cause = error; cause; cause = cause.cause) causes.push(cause.code ?? cause.message);
    const detail = [error.message, ...causes.slice(1)].join(' < ');
    results.push({ number, title, ok: false, detail, ms: Date.now() - started });
    console.log(`FAIL ${number}. ${title}\n${indent(detail)}`);
  }
}
const indent = (text) =>
  String(text ?? '')
    .trim()
    .split('\n')
    .map((line) => `       ${line}`)
    .join('\n');
const must = (condition, message) => {
  if (!condition) throw new Error(message);
};

const require = createRequire(join(root, 'packages', 'core', 'package.json'));
const { Client, StreamableHTTPClientTransport } = require('@modelcontextprotocol/client');

async function listed(path, era) {
  const client = new Client(
    { name: `smoke-${era}`, version: '1.0' },
    { versionNegotiation: { mode: era === 'modern' ? { pin: '2026-07-28' } : 'legacy' } },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}${path}`)));
  const result = await client.callTool({ name: 'list_servers', arguments: {} });
  const negotiated = client.getNegotiatedProtocolVersion();
  await client.close();
  return {
    servers: result.structuredContent.servers.map((server) => `${server.name}:${server.status}`),
    negotiated,
  };
}

try {
  await step(1, 'Install the tarball with plain npm into a temporary prefix', () => {
    const log = npm(
      [
        'install',
        '-g',
        '--prefix',
        prefix,
        '--no-audit',
        '--no-fund',
        '--foreground-scripts',
        '--loglevel',
        'verbose',
        tarball,
      ],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    must(existsSync(entry), `${entry} is missing`);
    must(existsSync(bin), `${bin} is missing`);
    // Windows: a script that names MCPier's. Linux: a link to it, which must be allowed to run.
    if (onWindows) {
      const shim = readFileSync(bin, 'utf8').toLowerCase();
      must(
        shim.includes(`node_modules\\${manifest.name}\\lib\\mcpier.js`),
        'the shim does not run lib\\mcpier.js',
      );
    } else {
      must(realpathSync(bin) === realpathSync(entry), `${bin} does not lead to ${entry}`);
      const out = execFileSync(bin, ['--version'], { encoding: 'utf8', env });
      must(out.trim() === manifest.version, `${bin} --version printed ${out}`);
    }
    const natives = ['better-sqlite3', '@napi-rs/keyring'].map(
      (name) =>
        `${name}: ${existsSync(join(installed, 'node_modules', name)) ? 'nested' : existsSync(join(modules, name)) ? 'hoisted' : 'missing'}`,
    );
    return `${tarball}\n${
      log
        .split('\n')
        .filter((line) => /added \d+ packages/.test(line))
        .join('\n') || '(npm printed no summary)'
    }\ncommand: ${bin}\n${natives.join(', ')}\nno compiler involved: ${!/gyp/i.test(log)}`;
  });

  await step(2, 'The installed mcpier prints its version, and the mode is global', () => {
    const version = mcpier(['--version']).out.trim();
    must(version === manifest.version, `--version printed ${version}, expected ${manifest.version}`);
    // Without a gateway, doctor says how MCPier is installed (status says it once one runs: step 7).
    const report = JSON.parse(mcpier(['doctor', '--json']).out);
    const mode = report.checks.find((check) => check.id === 'install-mode');
    must(mode?.message.includes('(global)'), `install-mode: ${JSON.stringify(mode)}`);
    return `mcpier --version: ${version}\ndoctor: ${mode.message}`;
  });

  await step(3, 'The gateway answers a modern and a legacy client on /mcp, and a profile path', async () => {
    // The installed gateway creates the data directory itself (restricted to the user), then
    // gets a config with two fixture servers and a profile.
    const first = mcpier(['start']);
    must(
      first.code === 0,
      `first start failed:
${first.out}`,
    );
    must(mcpier(['stop']).code === 0, 'stop failed');
    writeFileSync(
      join(home, 'config.json'),
      JSON.stringify({
        servers: [
          { name: 'files', transport: 'stdio', command: process.execPath, args: [fixture] },
          { name: 'notes', transport: 'stdio', command: process.execPath, args: [fixture] },
        ],
        profiles: [{ name: 'work', servers: ['notes'] }],
      }),
    );
    const started = mcpier(['start']);
    must(started.code === 0, `start failed:\n${started.out}`);
    // Servers become ready in the background.
    for (let tries = 0; tries < 60; tries++) {
      const { servers } = await listed('/mcp', 'modern');
      if (servers.every((server) => server.endsWith(':ready'))) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const modern = await listed('/mcp', 'modern');
    const legacy = await listed('/mcp', 'legacy');
    const profile = await listed('/mcp/p/work', 'modern');
    must(modern.servers.join() === 'files:ready,notes:ready', `modern saw ${modern.servers}`);
    must(legacy.servers.join() === 'files:ready,notes:ready', `legacy saw ${legacy.servers}`);
    must(profile.servers.join() === 'notes:ready', `the profile saw ${profile.servers}`);
    return `${started.out.trim()}\nmodern (${modern.negotiated}) /mcp: ${modern.servers.join(', ')}\nlegacy (${legacy.negotiated}) /mcp: ${legacy.servers.join(', ')}\nmodern /mcp/p/work: ${profile.servers.join(', ')}`;
  });

  if (!onWindows) console.log('skip 4. The dashboard in Edge: checked on Windows only');
  else
    await step(
      4,
      'The dashboard loads in Edge from the installed package, with no CSP violation or console error',
      async () => {
        const { chromium } = await import('playwright-core');
        const browser = await chromium.launch({ channel: 'msedge', headless: true });
        const problems = [];
        try {
          const context = await browser.newContext();
          await context.addInitScript(() =>
            document.addEventListener('securitypolicyviolation', (event) =>
              console.error(`CSP violation: ${event.violatedDirective} ${event.blockedURI}`),
            ),
          );
          const page = await context.newPage();
          page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
          page.on('pageerror', (error) => problems.push(error.message));
          const token = readFileSync(join(home, 'admin-token'), 'utf8').trim();
          const code = await (
            await fetch(`${base}/api/session/code`, {
              method: 'POST',
              headers: { authorization: `Bearer ${token}` },
            })
          ).json();
          await page.goto(`${base}${code.path}`);
          await page.waitForURL(`${base}/servers`);
          await page.getByRole('link', { name: 'files', exact: true }).waitFor();
          const csp = (await page.request.get(`${base}/`)).headers()['content-security-policy'];
          for (const path of ['/profiles', '/connect', '/settings', '/usage']) {
            await page.goto(`${base}${path}`);
            await page.getByRole('heading', { level: 1 }).waitFor();
            await page.waitForTimeout(400);
          }
          const about = await page
            .getByRole('region', { name: 'About' })
            .textContent()
            .catch(() => '');
          must(problems.length === 0, `problems: ${problems.join(' | ')}`);
          return `served from ${join(installed, 'web')}\nCSP: ${csp}\nvisited /servers, /profiles, /connect, /settings, /usage: no console error, no CSP violation\n${about ? `About: ${about.replace(/\s+/g, ' ').slice(0, 200)}` : ''}`;
        } finally {
          await browser.close();
        }
      },
    );

  await step(5, 'mcpier bridge from the installed package relays to the gateway', async () => {
    const child = spawn(process.execPath, [entry, 'bridge'], { env, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'smoke-bridge', version: '1' },
      },
    });
    for (let tries = 0; tries < 100 && !stdout.includes('"id":1'); tries++)
      await new Promise((resolve) => setTimeout(resolve, 100));
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_servers', arguments: {} } });
    for (let tries = 0; tries < 100 && !stdout.includes('"id":2'); tries++)
      await new Promise((resolve) => setTimeout(resolve, 100));
    child.stdin.end();
    await new Promise((resolve) => child.on('exit', resolve));
    const lines = stdout.trim().split('\n');
    must(
      lines.every((line) => JSON.parse(line).jsonrpc === '2.0'),
      'stdout carried something other than protocol messages',
    );
    const answer = lines.map((line) => JSON.parse(line)).find((message) => message.id === 2);
    must(answer?.result?.structuredContent?.servers?.length === 2, `no list_servers answer: ${stdout}`);
    return `${lines.length} protocol messages on stdout; list_servers through the bridge: ${answer.result.structuredContent.servers.map((server) => server.name).join(', ')}\nstderr: ${stderr.trim()}`;
  });

  await step(5.5, 'Every command and option the README shows exists in the installed package', () => {
    // [command, options its help must list]
    const commands = [
      ['start', ['--foreground']],
      ['stop', []],
      ['status', []],
      ['open', []],
      ['autostart enable', []],
      ['doctor', []],
      [
        'server add',
        ['--env', '--url', '--header', '--oauth', '--scope', '--client-id', '--client-secret', '--profile'],
      ],
      ['server import', ['--dry-run']],
      ['server list', []],
      ['server show', []],
      ['server restart', []],
      ['server start', []],
      ['server stop', []],
      ['server enable', []],
      ['server disable', []],
      ['server refresh', []],
      ['server remove', []],
      ['server logs', ['--follow']],
      ['profile list', []],
      ['profile show', []],
      ['profile add', ['--server', '--description']],
      ['profile remove', []],
      ['profile add-server', []],
      ['profile remove-server', []],
      ['connect', ['--profile']],
      ['tools list', ['--server']],
      ['tools search', []],
      ['tools call', ['--args']],
      ['tools disable', []],
      ['secret set', []],
      ['secret list', []],
      ['auth login', []],
      ['auth status', []],
      ['stdio', ['--profile']],
      ['bridge', ['--profile']],
      // Sprint 9.
      ['start', ['--no-open', '--json']],
      ['sessions list', ['--json']],
      ['sessions revoke', ['--all', '--json']],
      ['exec', ['--profile', '--json']],
      ['settings', ['--json']],
      ['settings set', []],
      // Sprint 10.
      ['clients', ['--json']],
      ['clients history', ['--json']],
      ['clients undo', ['--yes', '--dry-run']],
      ['clients restore', ['--yes', '--dry-run']],
      ['apply', ['--profile', '--dry-run', '--yes', '--entry']],
      ['import-client', ['--server', '--remove', '--remove-all', '--profile', '--dry-run', '--yes']],
      ['registry search', ['--json']],
      ['registry show', ['--version']],
      ['registry add', ['--version', '--option', '--as', '--var', '--profile', '--yes']],
      ['server update', ['--to', '--yes']],
    ];
    const checked = [];
    for (const [command, options] of commands) {
      const help = mcpier([...command.split(' '), '--help']);
      must(help.code === 0, `mcpier ${command} --help exited ${help.code}`);
      for (const option of options) must(help.out.includes(option), `mcpier ${command} has no ${option}`);
      checked.push(command);
    }
    return `${checked.length} commands: ${checked.join(', ')}`;
  });

  await step(5.6, 'Code mode and sign-in from the installed package (Sprint 9)', async () => {
    // 1. mcpier exec, calling a fixture tool (QuickJS and amaro load from the installed package).
    const exec = mcpier(['exec', '-'], {
      input: 'const text: string = await tools.files__echo({ text: "smoke" });\nreturn text.toUpperCase();',
    });
    must(exec.code === 0 && exec.out.includes('Result:\n"SMOKE"'), `mcpier exec:\n${exec.out}`);
    // 2. execute from a modern client on /mcp.
    // The commands above ran while this process stood still: let it see that the gateway has closed
    // the connections it left idle, or it would use one again.
    await new Promise((resolve) => setTimeout(resolve, 200));
    const client = new Client(
      { name: 'smoke-code', version: '1.0' },
      { versionNegotiation: { mode: { pin: '2026-07-28' } } },
    );
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    const run = await client.callTool({
      name: 'execute',
      arguments: { code: 'return (await tools.notes__add({ a: 2, b: 3 })).sum;' },
    });
    await client.close();
    must(names.includes('execute'), `tools/list: ${names}`);
    must(run.structuredContent?.result === 5, `execute answered ${JSON.stringify(run)}`);
    // 3. A sign-in through the hand-off, then /api/status with only the session cookie.
    const token = readFileSync(join(home, 'admin-token'), 'utf8').trim();
    const code = await (
      await fetch(`${base}/api/session/code`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
      })
    ).json();
    const handoff = await fetch(`${base}${code.path}`, { redirect: 'manual' });
    const setCookie = handoff.headers.getSetCookie().find((value) => value.startsWith('mcpier_session='));
    must(
      setCookie && /Max-Age=2592000/.test(setCookie) && !setCookie.includes(token),
      `the cookie: ${setCookie}`,
    );
    const status = await fetch(`${base}/api/status`, { headers: { cookie: setCookie.split(';')[0] } });
    must(status.status === 200, `/api/status with the session cookie answered ${status.status}`);
    return `mcpier exec: ${exec.out.trim().split('\n').join(' ')}\nexecute on /mcp (tools: ${names.join(', ')}): ${run.structuredContent.result}\nsession cookie: ${setCookie.replace(/=[^;]+/, '=<token>')}\n/api/status with only it: ${status.status}`;
  });

  await step(5.7, 'Clients and the registry from the installed package (Sprint 10)', async () => {
    const cursorFile = join(clientRoot, '.cursor', 'mcp.json');
    mkdirSync(join(clientRoot, '.cursor'), { recursive: true });
    const original = JSON.stringify(
      { mcpServers: { other: { command: 'npx', args: ['-y', 'other'] } } },
      null,
      2,
    );
    writeFileSync(cursorFile, original);
    const clients = mcpier(['clients']);
    must(
      clients.code === 0 && /cursor\s+mcpier: missing/.test(clients.out),
      `mcpier clients:\n${clients.out}`,
    );
    const apply = mcpier(['apply', 'cursor', '--yes']);
    must(apply.code === 0, `mcpier apply cursor --yes:\n${apply.out}`);
    const written = JSON.parse(readFileSync(cursorFile, 'utf8'));
    must(
      written.mcpServers.mcpier?.url === `${base}/mcp`,
      `the file after apply: ${JSON.stringify(written)}`,
    );
    const id = /To undo: mcpier clients undo (\S+)/.exec(apply.out)?.[1];
    const undo = mcpier(['clients', 'undo', id, '--yes']);
    must(
      undo.code === 0 && readFileSync(cursorFile, 'utf8') === original,
      `mcpier clients undo:\n${undo.out}`,
    );
    const search = mcpier(['registry', 'search', 'echo']);
    must(
      search.code === 0 && search.out.includes('io.github.mcpier-fixture/echo'),
      `registry search:\n${search.out}`,
    );
    const lastLines = apply.out.trim().split('\n').slice(-2).join(' ');
    return [
      `mcpier clients:\n${clients.out.trim()}`,
      `apply: ${lastLines}`,
      `file: ${JSON.stringify(written.mcpServers)}`,
      'undo: the file is back to its original bytes',
      `registry search:\n${search.out.trim()}`,
    ].join('\n');
  });

  await step(6, 'mcpier doctor runs and reports the mode', () => {
    const doctor = mcpier(['doctor', '--json']);
    const report = JSON.parse(doctor.out);
    const mode = report.checks.find((check) => check.id === 'install-mode');
    must(mode?.message.includes('(global)'), `install-mode: ${JSON.stringify(mode)}`);
    const text = mcpier(['doctor']).out;
    return `exit ${doctor.code}; ${report.summary.pass} passed, ${report.summary.warn} warnings, ${report.summary.fail} failed\n${text
      .split('\n')
      .filter((line) => /install|mcpier|Gateway|MCPier is running|profiles|Profiles/i.test(line))
      .join('\n')}`;
  });

  await step(7, 'Run once through npx with the tarball path; the mcpier bin runs and the mode is npx', () => {
    const npxEnv = Object.fromEntries(Object.entries(env).filter(([key]) => key !== 'npm_config_prefix'));
    const exec = (execArgs) =>
      execFileSync(process.execPath, [npmCli(), 'exec', '--yes', '--cache', cache, ...execArgs], {
        encoding: 'utf8',
        env: npxEnv,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    // The snippet form, `npx -y mcpier-gateway@2 stdio`, names a registry package and no command:
    // npm then runs the bin it picks from the manifest. That form needs the published package, so
    // npm's own picker (libnpmexec's getBinFromManifest) is asked here with the built manifest.
    // Never pass the tarball path as the first word (`npm exec -- <file.tgz>`): npm runs it as a
    // command, and Windows opens the file with its default program (BUGS Sprint 9).
    const picker = createRequire(npmCli())('../node_modules/libnpmexec/lib/get-bin-from-manifest.js');
    const picked = picker(manifest);
    must(picked === 'mcpier', `npm would run "${picked}" for "npx ${manifest.name}"`);
    // The explicit form runs the package's mcpier bin from the npx cache.
    const out = exec([`--package=${tarball}`, '--', 'mcpier', 'status']);
    must(/Install:\s+npx/.test(out), `status through npx does not say npx:\n${out}`);
    const where = /Install:\s+npx[^:]*:\s+(.*)/.exec(out)?.[1] ?? '';
    must(/[\\/]_npx[\\/]/i.test(where), `not in the npx cache: ${where}`);
    must(
      where.toLowerCase().replaceAll('\\', '/').includes(`node_modules/${manifest.name}`),
      `not the ${manifest.name} package: ${where}`,
    );
    // The same gateway, asked by the global install, says global.
    const global = mcpier(['status']).out;
    must(/Install:\s+global/.test(global), `status of the global install does not say global:\n${global}`);
    return `npm's bin picker for "npx ${manifest.name}": ${picked}\nnpx --package=<tarball> -- mcpier status:\n${out}\n(the global install's status: ${/Install:.*/.exec(global)?.[0]})`;
  });

  if (!onWindows) {
    await step(7.5, 'MCPier is killed: none of its servers is left (the packaged child guard)', async () => {
      const { pid } = JSON.parse(mcpier(['status', '--json']).out);
      // Every process whose command line names the fixture server or the guard.
      const own = () =>
        readdirSync('/proc')
          .filter((name) => /^\d+$/.test(name))
          .filter((name) => {
            try {
              const command = readFileSync(`/proc/${name}/cmdline`, 'utf8');
              return (
                command.includes(fixture) || command.includes(join(installed, 'lib', 'sentinel-linux.js'))
              );
            } catch {
              return false;
            }
          });
      const before = own();
      must(before.length === 3, `expected two servers and the guard, found ${before.length}`);
      process.kill(pid, 'SIGKILL');
      for (let tries = 0; tries < 100 && own().length > 0; tries++) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      must(own().length === 0, `still running: ${own().join(', ')}`);
      return `killed ${pid}; its ${before.length} processes ended`;
    });
  }
} finally {
  // Step 8: remove everything, the gateway first.
  if (existsSync(entry)) mcpier(['stop']);
  await registryHost.close();
  rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  const gone = !existsSync(temp);
  results.push({
    number: 8,
    title: 'Remove the temporary prefix, cache and data folder',
    ok: gone,
    detail: `${temp} ${gone ? 'removed' : 'still there'}`,
  });
  console.log(
    `${gone ? 'ok  ' : 'FAIL'} 8. Remove the temporary prefix, cache and data folder\n${indent(`${temp} ${gone ? 'removed' : 'still there'}`)}`,
  );
}

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length} of ${results.length} steps passed.`);
process.exit(failed.length > 0 ? 1 : 0);

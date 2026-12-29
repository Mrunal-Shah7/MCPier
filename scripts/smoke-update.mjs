// Updates an installed MCPier from its own API, with real npm (change 049). Two versions of the package that
// `pnpm package:pack` assembled are served by an npm registry on this computer, which passes everything else
// on to npm's. Checks: the good update, one that npm refuses, one whose new version does not start, and the
// CLI. Never touches the user's global npm folder, data directory, Credential Manager or logon task.
//
// Usage: node scripts/smoke-update.mjs [--service] (`--service`, Linux only: MCPier runs as a systemd user
// service named MCPierTest-update, removed at the end; needs the network, and about three minutes)
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createSocket } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { npmCli } from './pack-package.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const assembled = join(root, 'dist', 'package');
const onWindows = process.platform === 'win32';
const NAME = 'mcpier-gateway';
const temp = mkdtempSync(join(tmpdir(), 'mcpier-smoke-update-'));
const prefix = join(temp, 'prefix');
const modules = onWindows ? join(prefix, 'node_modules') : join(prefix, 'lib', 'node_modules');
const entry = join(modules, NAME, 'lib', 'mcpier.js');
const realHome = onWindows
  ? join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'MCPier')
  : join(homedir(), '.local', 'share', 'mcpier');
const asService = process.argv.includes('--service');
const SERVICE = 'MCPierTest-update';
const dropIn = join(homedir(), '.config', 'systemd', 'user', `${SERVICE}.service.d`);
let failed = 0;
const step = (ok, text) => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// npm keeps what it packs in its cache and would install from there: packing has one of its own.
/** The assembled package under another version. `broken`: it ends at once when called with this. */
function pack(version, { broken = '' } = {}) {
  const dir = join(temp, `v${version}`, 'package');
  cpSync(assembled, dir, { recursive: true });
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  manifest.version = version;
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest, null, 2));
  if (broken) {
    const arg = JSON.stringify(broken);
    const cli = join(dir, 'lib', 'mcpier.js');
    const code = readFileSync(cli, 'utf8');
    const end = code.indexOf('\n') + 1;
    writeFileSync(
      cli,
      `${code.slice(0, end)}if (process.argv.includes(${arg})) process.exit(3);\n${code.slice(end)}`,
    );
  }
  const out = execFileSync(
    process.execPath,
    [
      npmCli(),
      'pack',
      '--json',
      '--ignore-scripts',
      '--cache',
      join(temp, 'pack-cache'),
      '--pack-destination',
      temp,
    ],
    { cwd: dir, encoding: 'utf8', windowsHide: true },
  );
  const file = join(temp, JSON.parse(out)[0].filename);
  const bytes = readFileSync(file);
  return {
    version,
    manifest,
    bytes,
    integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
  };
}

console.log('Packing four versions…');
const old = pack('2.90.0');
const good = pack('2.91.0');
const broken = pack('2.92.0', { broken: 'run-gateway' });
const dead = pack('2.93.0', { broken: '--version' });
/** What the registry has, and what it says it has without having it. */
let published = [old];
let promised = [];
const registry = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  const base = `http://127.0.0.1:${registry.address().port}`;
  const tarball = /^\/tarballs\/(.+)\.tgz$/.exec(path)?.[1];
  if (tarball) {
    const one = published.find(({ version }) => version === tarball);
    response.writeHead(one ? 200 : 404);
    return response.end(one?.bytes);
  }
  if (path !== `/${NAME}`) {
    response.writeHead(302, { location: `https://registry.npmjs.org${request.url}` });
    return response.end();
  }
  const all = [...published, ...promised];
  response.setHeader('content-type', 'application/json');
  response.end(
    JSON.stringify({
      name: NAME,
      'dist-tags': { latest: all.at(-1).version },
      versions: Object.fromEntries(
        all.map(({ version, manifest, integrity }) => [
          version,
          { ...manifest, dist: { tarball: `${base}/tarballs/${version}.tgz`, integrity } },
        ]),
      ),
    }),
  );
});
await new Promise((resolve) => registry.listen(0, '127.0.0.1', resolve));
const registryUrl = `http://127.0.0.1:${registry.address().port}`;
const port = await new Promise((resolve) => {
  const socket = createSocket().listen(0, '127.0.0.1', () => {
    const { port: free } = socket.address();
    socket.close(() => resolve(free));
  });
});
mkdirSync(join(temp, 'clients'));
const env = {
  ...process.env,
  MCPIER_HOME: join(temp, 'home'),
  MCPIER_PORT: String(port),
  MCPIER_TEST_FORBIDDEN_HOME: realHome,
  MCPIER_TEST_CLIENT_ROOT: join(temp, 'clients'),
  MCPIER_TEST_REGISTRY_URL: 'http://127.0.0.1:9',
  MCPIER_TEST_GITHUB_URL: 'http://127.0.0.1:9',
  MCPIER_TEST_NPM_REGISTRY: registryUrl,
  npm_config_cache: join(temp, 'cache'),
  ...(asService ? { MCPIER_TEST_SERVICE: SERVICE } : {}),
};
/** Never the synchronous kind: the registry above answers from this process. */
const node = (...args) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, args, {
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let text = '';
    child.stdout.on('data', (chunk) => (text += chunk));
    child.stderr.on('data', (chunk) => (text += chunk));
    const timer = setTimeout(() => child.kill(), 300_000);
    // `exit`, not `close`: the gateway that `start` leaves behind may hold the pipes.
    child.once('exit', (code) => {
      clearTimeout(timer);
      setTimeout(() => resolve({ code, text: text.trim() }), 100);
    });
  });
const cli = (...args) => node(entry, ...args);
const api = async (method, path, body) => {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${readFileSync(join(temp, 'home', 'admin-token'), 'utf8').trim()}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return response.json();
};
const running = async () =>
  fetch(`http://127.0.0.1:${port}/healthz`)
    .then((response) => response.json())
    .then(({ version }) => version)
    .catch(() => undefined);
/** Until the update has an end, with how long nothing answered. */
async function ended(before) {
  let away = 0;
  for (const start = Date.now(); Date.now() - start < 240_000;) {
    await sleep(500);
    if (!(await running())) {
      away += 500;
      continue;
    }
    const status = await api('GET', '/api/update').catch(() => undefined);
    if (status?.last && status.last.at !== before) return { ...status, away };
  }
  throw new Error('the update had no end');
}

try {
  const installed = await node(
    npmCli(),
    'install',
    '--global',
    '--prefix',
    prefix,
    '--registry',
    registryUrl,
    '--no-fund',
    '--no-audit',
    `${NAME}@2.90.0`,
  );
  if (installed.code !== 0) throw new Error(installed.text);
  const fixture = join(root, 'packages', 'test-fixtures', 'dist', 'stdio-server.js');
  if (asService) {
    // The unit has only MCPier's own settings: the walk's go beside it.
    mkdirSync(dropIn, { recursive: true });
    const lines = Object.entries(env).filter(([name]) => /^(MCPIER_TEST_|npm_config_cache$)/.test(name));
    writeFileSync(
      join(dropIn, 'walk.conf'),
      ['[Service]', ...lines.map(([name, value]) => `Environment="${name}=${value}"`), ''].join('\n'),
    );
    console.log(`       ${(await cli('autostart', 'enable')).text.split('\n')[0]}`);
  } else await cli('start', '--no-open');
  await cli('server', 'add', 'files', '--', process.execPath, fixture);
  step((await running()) === '2.90.0', '1. Version 2.90.0 is installed and runs');
  step((await cli('update', '--check')).text.includes('up to date'), '2. mcpier update --check: up to date');

  promised = [good];
  await api('POST', '/api/update/check');
  let status = await api('POST', '/api/update/install', { version: '2.91.0' });
  step(status.install?.state === 'installing', '3. The update begins');
  status = await ended();
  step(
    !status.last.ok && (await running()) === '2.90.0' && status.away === 0,
    `4. npm cannot get it: 2.90.0 runs on without a break (${status.last.error})`,
  );

  published = [old, good];
  promised = [];
  let before = status.last.at;
  await api('POST', '/api/update/install', { version: '2.91.0' });
  status = await ended(before);
  step(
    status.last.ok && (await running()) === '2.91.0',
    `5. Updated to 2.91.0; nothing answered for about ${status.away / 1000} s`,
  );
  await sleep(3000);
  const { servers } = await api('GET', '/api/servers');
  step(servers.length === 1 && servers[0].status.state === 'ready', '6. Its server is there and ready again');
  const aside = readdirSync(modules).filter((name) => name.startsWith('.'));
  step(
    aside.length === 0,
    `7. Nothing of the old version is left beside it${aside.length ? `: ${aside}` : ''}`,
  );

  published = [old, good, dead];
  before = (await api('GET', '/api/update')).last.at;
  await api('POST', '/api/update/check');
  await api('POST', '/api/update/install', { version: '2.93.0' });
  status = await ended(before);
  step(
    !status.last.ok && status.away === 0 && (await cli('--version')).text === '2.91.0',
    `8. A version that does not run at all: 2.91.0 is installed again and never stopped (${status.last.error})`,
  );

  published = [old, good, broken];
  const updated = await cli('update', '--yes');
  step(
    updated.code === 1 && updated.text.includes('2.92.0 did not start') && (await running()) === '2.91.0',
    `9. A version that does not start: 2.91.0 is back\n       ${updated.text.split('\n').join('\n       ')}`,
  );
  if (asService) {
    const { service } = (await api('GET', '/api/autostart')).status;
    step(service?.state === 'active', '10. It still runs as the service');
  }
  step((await cli('--version')).text === '2.91.0', '11. The installed command is 2.91.0 too');
} catch (error) {
  step(false, `stopped: ${error.stack}`);
  const log = join(temp, 'home', 'logs', 'gateway.log');
  if (existsSync(log)) console.log(readFileSync(log, 'utf8').split('\n').slice(-25).join('\n'));
} finally {
  if (existsSync(entry)) await cli('stop');
  if (asService) {
    await cli('autostart', 'disable');
    rmSync(dropIn, { recursive: true, force: true });
  }
  registry.close();
  await sleep(1000);
  rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
console.log(failed === 0 ? '\nThe update works.' : `\n${failed} failed.`);
process.exit(failed === 0 ? 0 : 1);

// Assembles the publishable npm package in dist/package (decision record D-089), from the
// built workspace (run `pnpm build` first). Never publishes anything.
//
// - The CLI (which is also the gateway) and the child guard are bundled with rolldown: every
//   @mcpier/* workspace package goes into the package's own files; every third-party import stays
//   an ordinary dependency, declared at the exact version the workspace pins.
// - The built dashboard is copied to web/, with README.md and LICENSE.
// - The package's own package.json has no scripts (npm pack and install would run them).
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { builtinModules, createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const root = fileURLToPath(new URL('..', import.meta.url));
export const PACKAGE_DIR = join(root, 'dist', 'package');

/** The workspace packages whose code runs on a user's machine; their third-party deps are the package's. */
const RUNTIME_WORKSPACES = ['packages/shared', 'packages/core', 'apps/cli'];

const read = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));

/** `@scope/name/deep/path` → `@scope/name`; `name/deep` → `name`. */
export function packageOf(specifier) {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

const builtins = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));
const isBare = (id) =>
  !id.startsWith('.') && !id.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(id) && !id.startsWith('\0');
/** Everything that is not ours, and not a file path, stays an import of the installed package. */
const isExternal = (id) => builtins.has(id) || (isBare(id) && !id.startsWith('@mcpier/'));

/** The third-party runtime dependencies, at the exact versions the workspace pins and installed. */
function runtimeDependencies() {
  const deps = new Map();
  for (const workspace of RUNTIME_WORKSPACES) {
    const pkg = read(`${workspace}/package.json`);
    const require = createRequire(join(root, workspace, 'package.json'));
    for (const [name, version] of Object.entries(pkg.dependencies ?? {})) {
      if (version.startsWith('workspace:')) continue;
      if (!/^\d+\.\d+\.\d+$/.test(version))
        throw new Error(`${workspace}: ${name} is not pinned exactly (${version})`);
      const earlier = deps.get(name);
      if (earlier && earlier !== version)
        throw new Error(`${name} is pinned to both ${earlier} and ${version}`);
      // The version the lockfile installed must be the pinned one.
      let installed;
      try {
        installed = require(`${name}/package.json`).version;
      } catch {
        installed = JSON.parse(
          readFileSync(join(root, workspace, 'node_modules', name, 'package.json'), 'utf8'),
        ).version;
      }
      if (installed !== version)
        throw new Error(`${name}: ${version} is pinned but ${installed} is installed`);
      deps.set(name, version);
    }
  }
  return Object.fromEntries([...deps.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

export async function buildPackage({ log = console.log } = {}) {
  const required = [
    'apps/cli/dist/mcpier.js',
    'packages/core/dist/platform/windows/sentinel.js',
    'packages/core/dist/platform/linux/sentinel-linux.js',
    'packages/core/dist/code/sandbox-worker.js',
    'packages/shared/dist/package-name.js',
    'apps/web/dist/index.html',
  ];
  const missing = required.filter((path) => !existsSync(join(root, path)));
  if (missing.length > 0) throw new Error(`Build MCPier first (pnpm build); missing: ${missing.join(', ')}`);

  const { PACKAGE_NAME, PACKAGE_BIN } = await import(
    pathToFileURL(join(root, 'packages/shared/dist/package-name.js')).href
  );
  const workspaceRoot = read('package.json');
  if (workspaceRoot.name !== PACKAGE_NAME) {
    throw new Error(
      `The root package.json is named "${workspaceRoot.name}", but PACKAGE_NAME is "${PACKAGE_NAME}"`,
    );
  }
  const dependencies = runtimeDependencies();

  rmSync(PACKAGE_DIR, { recursive: true, force: true });
  mkdirSync(PACKAGE_DIR, { recursive: true });

  // The CLI and the child guard of each system. Shared code lands in named chunks beside them in
  // lib/, so the guard's script is found "beside this file" (sentinelScript() of each platform).
  const bundle = await rolldown({
    input: {
      mcpier: join(root, 'apps/cli/dist/mcpier.js'),
      sentinel: join(root, 'packages/core/dist/platform/windows/sentinel.js'),
      'sentinel-linux': join(root, 'packages/core/dist/platform/linux/sentinel-linux.js'),
      // The code-mode sandbox's worker (Sprint 9): found beside the CLI (code/sandbox.ts). QuickJS and
      // amaro stay ordinary dependencies, since QuickJS loads its .wasm from beside its own module.
      'sandbox-worker': join(root, 'packages/core/dist/code/sandbox-worker.js'),
    },
    platform: 'node',
    external: (id) => isExternal(id),
    logLevel: 'warn',
  });
  const { output } = await bundle.write({
    dir: join(PACKAGE_DIR, 'lib'),
    format: 'esm',
    entryFileNames: '[name].js',
    chunkFileNames: '[name].js',
    sourcemap: false,
  });
  await bundle.close();

  // Every third-party import of the bundle must be a declared dependency.
  const imported = new Set();
  // Code both an entry and another share sits in a chunk of our own.
  const own = new Set(output.map((chunk) => chunk.fileName));
  for (const chunk of output) {
    if (chunk.type !== 'chunk') continue;
    for (const id of [...chunk.imports, ...chunk.dynamicImports]) {
      if (!builtins.has(id) && !own.has(id) && isBare(id)) imported.add(packageOf(id));
    }
    if (chunk.code.includes('@mcpier/')) {
      const left = /from\s*["']@mcpier\/|import\(\s*["']@mcpier\//.exec(chunk.code);
      if (left) throw new Error(`${chunk.fileName} still imports a workspace package`);
    }
  }
  const undeclared = [...imported].filter((name) => !(name in dependencies));
  if (undeclared.length > 0)
    throw new Error(`The bundle imports undeclared packages: ${undeclared.join(', ')}`);

  // The CLI is the package's bin: it must start with the shebang.
  const cli = join(PACKAGE_DIR, 'lib', 'mcpier.js');
  const code = readFileSync(cli, 'utf8');
  if (!code.startsWith('#!')) writeFileSync(cli, `#!/usr/bin/env node\n${code}`);

  cpSync(join(root, 'apps/web/dist'), join(PACKAGE_DIR, 'web'), { recursive: true });
  for (const file of ['README.md', 'LICENSE']) cpSync(join(root, file), join(PACKAGE_DIR, file));

  const manifest = {
    name: PACKAGE_NAME,
    version: workspaceRoot.version,
    description:
      'One local MCP gateway for every client and server on Windows and Linux: profiles, OAuth, a dashboard and a CLI.',
    keywords: ['mcp', 'model-context-protocol', 'mcp-gateway', 'mcp-server', 'windows', 'linux', 'cli'],
    homepage: 'https://github.com/Mrunal-Shah7/mcpier#readme',
    bugs: { url: 'https://github.com/Mrunal-Shah7/mcpier/issues' },
    repository: { type: 'git', url: 'git+https://github.com/Mrunal-Shah7/mcpier.git' },
    license: 'MIT',
    type: 'module',
    bin: { [PACKAGE_BIN]: 'lib/mcpier.js' },
    files: ['lib', 'web', 'README.md', 'LICENSE'],
    engines: { node: '>=24' },
    os: ['win32', 'linux'],
    cpu: ['x64', 'arm64'],
    dependencies,
  };
  writeFileSync(join(PACKAGE_DIR, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  log(
    `Assembled ${PACKAGE_NAME}@${manifest.version} in ${PACKAGE_DIR}: ` +
      `${output.filter((chunk) => chunk.type === 'chunk').length} script files, ${Object.keys(dependencies).length} dependencies.`,
  );
  return { dir: PACKAGE_DIR, manifest };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await buildPackage().catch((error) => {
    console.error(`build-package: ${error.message}`);
    process.exit(1);
  });
}

export { root as REPO_ROOT, dirname };

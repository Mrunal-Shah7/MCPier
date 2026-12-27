// Packs dist/package into dist/<name>-<version>.tgz with `npm pack` (decision record D-089).
// Never publishes. The folder is packed from a copy outside the repository, so npm finds no
// repository above it (it would otherwise read .git to record a gitHead), and npm writes its logs
// to a temporary cache instead of the user's own.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const packageDir = join(root, 'dist', 'package');

/** npm's own CLI script, run with this Node (no shell, no .cmd shim). */
export function npmCli() {
  const bin = dirname(process.execPath);
  const modules = process.platform === 'win32' ? bin : join(bin, '..', 'lib');
  const cli = join(modules, 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (!existsSync(cli)) throw new Error(`npm was not found with this Node (${cli})`);
  return cli;
}

/**
 * Runs `npm pack` on a copy of dist/package. `dryRun` lists the files without writing a tarball.
 * Returns npm's JSON report (name, version, size, unpackedSize, files) and the tarball's path.
 */
export function packPackage({ dryRun = false, destination = join(root, 'dist') } = {}) {
  if (!existsSync(join(packageDir, 'package.json'))) {
    throw new Error('Assemble the package first: node scripts/build-package.mjs');
  }
  const staging = mkdtempSync(join(tmpdir(), 'mcpier-pack-'));
  try {
    const copy = join(staging, 'package');
    cpSync(packageDir, copy, { recursive: true });
    const args = [
      npmCli(),
      'pack',
      '--json',
      '--ignore-scripts',
      '--cache',
      join(staging, 'npm-cache'),
      ...(dryRun ? ['--dry-run'] : ['--pack-destination', destination]),
    ];
    const out = execFileSync(process.execPath, args, { cwd: copy, encoding: 'utf8', windowsHide: true });
    const [report] = JSON.parse(out);
    return { report, tarball: dryRun ? undefined : join(destination, report.filename) };
  } finally {
    rmSync(staging, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const { report, tarball } = packPackage();
    const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
    console.log(`Packed ${manifest.name}@${manifest.version}: ${tarball}`);
    console.log(
      `  ${report.size} bytes packed, ${report.unpackedSize} unpacked, ${report.entryCount} files:`,
    );
    for (const file of report.files) console.log(`    ${file.path} (${file.size} bytes)`);
  } catch (error) {
    console.error(`pack-package: ${error.message}`);
    process.exit(1);
  }
}

// Sprint 8: the publishable npm package (decision record D-089). It is assembled from the build
// (`pnpm test` builds first) and listed with `npm pack --dry-run` on a copy outside the
// repository: nothing is written to the registry, and no tarball is kept. The list must hold
// every file MCPier needs to run and nothing decision 15 excludes.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { PACKAGE_BIN, PACKAGE_NAME } from '@mcpier/shared';
// @ts-expect-error: plain JavaScript build scripts, without type declarations.
import { buildPackage, PACKAGE_DIR } from '../scripts/build-package.mjs';
// @ts-expect-error: plain JavaScript build scripts, without type declarations.
import { packPackage } from '../scripts/pack-package.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const built =
  existsSync(join(root, 'apps/cli/dist/mcpier.js')) && existsSync(join(root, 'apps/web/dist/index.html'));

interface PackReport {
  name: string;
  version: string;
  size: number;
  unpackedSize: number;
  files: { path: string; size: number }[];
}

describe.runIf(built)('the npm package', () => {
  let files: string[];
  let manifest: Record<string, unknown>;
  let report: PackReport;

  beforeAll(async () => {
    await buildPackage({ log: () => {} });
    report = (packPackage({ dryRun: true }) as { report: PackReport }).report;
    files = report.files.map((file) => file.path.replace(/\\/g, '/')).sort();
    manifest = JSON.parse(readFileSync(join(PACKAGE_DIR as string, 'package.json'), 'utf8'));
  }, 120_000);

  it('holds every required file', () => {
    for (const required of [
      'package.json',
      'README.md',
      'LICENSE',
      'lib/mcpier.js',
      'lib/sentinel.js',
      'lib/sentinel-linux.js',
      // Sprint 9: the code-mode sandbox's worker.
      'lib/sandbox-worker.js',
      'web/index.html',
    ]) {
      expect(files, required).toContain(required);
    }
    expect(files.some((file) => /^web\/assets\/[^/]+\.js$/.test(file))).toBe(true);
    expect(files.some((file) => /^web\/assets\/[^/]+\.css$/.test(file))).toBe(true);
  });

  it('holds nothing else: no sources, tests, fixtures, docs, maps, design or caches', () => {
    const allowed = [
      /^package\.json$/,
      /^README\.md$/,
      /^LICENSE$/,
      /^lib\/[a-z0-9-]+\.js$/,
      /^web\/index\.html$/,
      // The logo and favicons (TR-042, TR-045), named one by one.
      /^web\/(favicon\.(ico|png|svg)|apple-touch-icon\.png|logo\.png)$/,
      /^web\/assets\/[A-Za-z0-9_-]+\.(js|css|svg|png|woff2)$/,
    ];
    const unexpected = files.filter((file) => !allowed.some((pattern) => pattern.test(file)));
    expect(unexpected).toEqual([]);
    for (const banned of [
      /\.map$/,
      /\.ts$/,
      /\.tsx$/,
      /(^|\/)test/,
      /fixtures/,
      /^docs\//,
      /SPEC\.md/,
      /design/,
      /\.dev-home/,
      /node_modules/,
      /(^|\/)src\//,
      /\.tsbuildinfo$/,
    ]) {
      expect(
        files.filter((file) => banned.test(file)),
        String(banned),
      ).toEqual([]);
    }
  });

  it('installs with plain npm: no workspace versions, exact pins, no scripts', () => {
    expect(manifest.name).toBe(PACKAGE_NAME);
    // Sprint 9: the package is mcpier-gateway and has exactly one bin, mcpier, so npx runs it.
    expect(manifest.name).toBe('mcpier-gateway');
    expect(manifest.bin).toEqual({ mcpier: 'lib/mcpier.js' });
    expect(manifest).not.toHaveProperty('private');
    expect(manifest).not.toHaveProperty('scripts');
    expect(manifest).not.toHaveProperty('devDependencies');
    const dependencies = manifest.dependencies as Record<string, string>;
    expect(Object.keys(dependencies).length).toBeGreaterThan(5);
    for (const [name, version] of Object.entries(dependencies)) {
      expect(name.startsWith('@mcpier/'), name).toBe(false);
      expect(version, name).toMatch(/^\d+\.\d+\.\d+$/);
    }
    for (const native of ['better-sqlite3', '@napi-rs/keyring']) expect(dependencies).toHaveProperty(native);
    // Sprint 9: the sandbox and the type stripper stay external (QuickJS loads its .wasm beside itself).
    for (const external of ['quickjs-emscripten-core', '@jitl/quickjs-wasmfile-release-sync', 'amaro'])
      expect(dependencies).toHaveProperty(external);
    // The bundle carries no workspace import.
    const cli = readFileSync(join(PACKAGE_DIR as string, 'lib', 'mcpier.js'), 'utf8');
    expect(cli.startsWith('#!/usr/bin/env node')).toBe(true);
    expect(cli).not.toMatch(/from\s*["']@mcpier\//);
  });

  it('describes itself: bin, engines, os, cpu, license, links', () => {
    expect(manifest.bin).toEqual({ [PACKAGE_BIN]: 'lib/mcpier.js' });
    expect(manifest.engines).toEqual({ node: '>=24' });
    expect(manifest.os).toEqual(['win32', 'linux']);
    expect(manifest.cpu).toEqual(['x64', 'arm64']);
    expect(manifest.license).toBe('MIT');
    expect(manifest.type).toBe('module');
    expect(JSON.stringify(manifest.repository)).toContain('github.com/Mrunal-Shah7/mcpier');
    expect(manifest.homepage).toBe('https://mcpier.mrunal.tech/');
    expect(JSON.stringify(manifest.bugs)).toContain('github.com/Mrunal-Shah7/mcpier/issues');
    expect(manifest.version).toBe(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version);
    expect(manifest.description).toBe('One local MCP gateway for all your clients and servers.');
    expect((manifest.keywords as string[]).length).toBeGreaterThan(2);
    expect(manifest).not.toHaveProperty('gitHead');
  });

  it('carries no token, key or secret: nothing from the dev home, no cookie or bearer values', () => {
    const secrets: string[] = [];
    for (const file of ['admin-token', 'state-key']) {
      const path = join(root, '.dev-home', file);
      if (existsSync(path)) secrets.push(readFileSync(path, 'utf8').trim());
    }
    for (const file of files) {
      const text = readFileSync(join(PACKAGE_DIR as string, file), 'latin1');
      for (const value of secrets.filter((entry) => entry.length >= 16))
        expect(text.includes(value), file).toBe(false);
      expect(text, file).not.toMatch(/mcpier_admin=[A-Za-z0-9_-]{20,}/);
      expect(text, file).not.toMatch(/Bearer [A-Za-z0-9_-]{30,}/);
      expect(text, file).not.toMatch(/ghp_[A-Za-z0-9]{20,}/);
    }
  });
});

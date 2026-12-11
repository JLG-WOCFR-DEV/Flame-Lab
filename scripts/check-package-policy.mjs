#!/usr/bin/env node
import { readFile, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const exists = async (path) => { try { await stat(path); return true; } catch { return false; } };
const isExactVersion = (value) => /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(value)
  // Versioned archive under vendor/ (Three.js r188 dev, see vendor/README.md).
  || /^file:vendor\/[0-9A-Za-z@._-]+-\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\.tgz$/.test(value);

async function main() {
  const packageJson = JSON.parse(await readFile(join(rootDir, 'package.json'), 'utf8'));
  assert(packageJson.name === 'flame-lab', 'package.json name must be flame-lab');
  assert(packageJson.version === '0.7.0-alpha.1', 'unexpected active milestone version');
  assert(packageJson.private === true, 'package.json must remain private during active development');
  assert(packageJson.type === 'module', 'package.json type must be module');
  assert(packageJson.engines?.node === '>=24', 'Node engine policy must remain >=24');

  for (const section of ['dependencies', 'devDependencies']) {
    for (const [name, version] of Object.entries(packageJson[section] ?? {})) {
      assert(isExactVersion(version), `${section}.${name} must use an exact version, got ${version}`);
    }
  }

  const serializedScripts = JSON.stringify(packageJson.scripts ?? {}).toLowerCase();
  for (const banned of ['bun ', 'bunx', 'pnpm ', 'yarn ']) {
    assert(!serializedScripts.includes(banned), `Package scripts must use npm/Node only; found ${banned.trim()}`);
  }

  for (const script of [
    'core:check', 'app:check', 'desktop:check', 'desktop:native', 'desktop:packaged',
    'scope:check', 'docs:check', 'notices:check', 'validate:project', 'integrity:check',
  ]) {
    assert(typeof packageJson.scripts?.[script] === 'string', `Required script ${script} is missing`);
  }

  const allPackages = new Set([
    ...Object.keys(packageJson.dependencies ?? {}),
    ...Object.keys(packageJson.devDependencies ?? {}),
  ]);
  assert(!allPackages.has('@react-three/fiber'), 'R3F remains out of the Flame Core v2 runtime');
  assert(!allPackages.has('dockview'), 'Dockview is explicitly out of scope');

  const versionSource = await readFile(join(rootDir, 'src/shared/version.ts'), 'utf8');
  assert(
    versionSource.includes(`FLAME_LAB_VERSION = '${packageJson.version}'`),
    'src/shared/version.ts must match package.json version',
  );

  const nvmrc = (await readFile(join(rootDir, '.nvmrc'), 'utf8')).trim();
  assert(/^24\./.test(nvmrc), `.nvmrc must pin Node 24, got ${nvmrc}`);

  const lockPresent = await exists(join(rootDir, 'package-lock.json'));
  console.log(`[package:check] active v0.7.0 alpha.1 policy verified; lockfile ${lockPresent ? 'present' : 'absent (network validation still required)'}.`);
}

main().catch((error) => {
  console.error(`[package:check] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

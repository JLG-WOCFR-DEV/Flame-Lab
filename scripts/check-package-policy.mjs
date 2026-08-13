#!/usr/bin/env node
import { readFile, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const exists = async (path) => { try { await stat(path); return true; } catch { return false; } };
const isExactVersion = (value) => /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(value);

async function main() {
  const packageJson = JSON.parse(await readFile(join(rootDir, 'package.json'), 'utf8'));
  assert(packageJson.name === 'flame-lab', 'package.json name must be flame-lab');
  assert(packageJson.version === '0.6.6-alpha.3', 'unexpected active milestone version');
  assert(packageJson.private === true, 'package.json must remain private during active development');
  assert(packageJson.type === 'module', 'package.json type must be module');
  assert(packageJson.engines?.node === '>=22.12', 'Node engine policy must remain >=22.12');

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
    'scene:check',
    'scene:behavior',
    'scene-document:behavior',
    'field-migration:behavior',
    'checksum:behavior',
    'scene-history:behavior',
    'asset-gc:behavior',
    'solid:check',
    'solid:behavior',
    'solid:cache',
    'solid:benchmark',
    'collision-validation:behavior',
    'browser-baseline:check',
    'browser-baseline:behavior',
    'aperture:behavior',
    'shared-aperture:behavior',
    'aperture-calibration:check',
    'aperture-calibration:behavior',
    'aperture-oracle:behavior',
    'face-clipping:behavior',
    'contour-aperture:behavior',
    'geometric-faces:check',
    'geometric-faces:behavior',
    'geometric-faces:benchmark',
    'cutcell:check',
    'cutcell:behavior',
    'polygon-boolean:behavior',
    'cutcell-packed:behavior',
    'polygon-boolean-cutcell:check',
    'small-cell:check',
    'small-cell:behavior',
    'small-cell:benchmark',
    'small-cell-gpu:check',
    'small-cell-gpu:behavior',
    'runtime-aperture:behavior',
    'small-cell-gpu-diagnostic:check',
    'small-cell-gpu-diagnostic:behavior',
    'pressure-convergence:check',
    'pressure-convergence:behavior',
    'rigid-motion:check',
    'rigid-motion:behavior',
    'rigid-motion-diagnostic:check',
    'rigid-motion-diagnostic:behavior',
  ]) {
    assert(typeof packageJson.scripts?.[script] === 'string', `Required script ${script} is missing`);
  }

  const allPackages = new Set([
    ...Object.keys(packageJson.dependencies ?? {}),
    ...Object.keys(packageJson.devDependencies ?? {}),
  ]);
  assert(!allPackages.has('@react-three/fiber'), 'R3F remains out of the active Volume3D runtime');
  assert(!allPackages.has('dockview'), 'Dockview is explicitly out of scope');

  const versionSource = await readFile(join(rootDir, 'src/version.ts'), 'utf8');
  assert(
    versionSource.includes(`FLAME_LAB_VERSION = '${packageJson.version}'`),
    'src/version.ts must match package.json version',
  );

  const nvmrc = (await readFile(join(rootDir, '.nvmrc'), 'utf8')).trim();
  assert(/^22\./.test(nvmrc), `.nvmrc must pin Node 22, got ${nvmrc}`);

  const lockPresent = await exists(join(rootDir, 'package-lock.json'));
  console.log(`[package:check] active v0.6.6 alpha.3 policy verified; lockfile ${lockPresent ? 'present' : 'absent (network validation still required)'}.`);
}

main().catch((error) => {
  console.error(`[package:check] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

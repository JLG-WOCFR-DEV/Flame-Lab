#!/usr/bin/env node
/**
 * Static smoke/render contract guard.
 *
 * This intentionally does not invoke slangc or a browser. It checks that the
 * canonical Planar2D Slang sources and their checked-in WGSL artefacts retain
 * the semantic anchors used by soot, multi-scale turbulence and self-shadow.
 * Volume3D's TSL implementation is checked for the corresponding independent
 * turbulence/shadow sampling links.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readVolumeEngineSources } from './volume-engine-sources.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];

const read = (path) => readFileSync(resolve(root, path), 'utf8');
const requirePattern = (label, source, pattern) => {
  if (!pattern.test(source)) failures.push(label);
};

const slangReact = read('shaders/react_obstacle.slang');
const wgslReact = read('src/shaders/generated/react_obstacle.wgsl');
const slangCompose = read('shaders/compose_mac.slang');
const wgslCompose = read('src/shaders/generated/compose_mac.wgsl');
const volumeEngine = readVolumeEngineSources(read);
const planarTypes = read('src/types.ts');
const planarSolver = read('src/simulation/FlameMacSolver.ts');
const planarControls = read('src/components/PlanarControlPanel.tsx');

// Discover dedicated Planar2D v2 kernels when they land, without hard-coding
// their eventual names. This keeps the guard useful during the shader split
// while still requiring every Slang/WGSL pair to agree structurally.
const slangNames = new Set(readdirSync(resolve(root, 'shaders'))
  .filter((name) => /\.(?:slang)$/i.test(name))
  .map((name) => name.replace(/\.slang$/i, '')));
for (const generatedName of readdirSync(resolve(root, 'src/shaders/generated'))
  .filter((name) => /\.wgsl$/i.test(name))) {
  const name = generatedName.replace(/\.wgsl$/i, '');
  if (!/(?:soot|smoke|turbulence|shadow)/i.test(name) || !slangNames.has(name)) continue;
  const slang = read(`shaders/${name}.slang`);
  const wgsl = read(`src/shaders/generated/${name}.wgsl`);
  requirePattern(`${name}: marqueur source canonique WGSL`, wgsl, new RegExp(`Canonical source:\\s*shaders/${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.slang`));
  requirePattern(`${name}: entry point Slang`, slang, /(?:void\s+computeMain|computeMain\s*\()/);
  requirePattern(`${name}: entry point WGSL`, wgsl, /fn\s+computeMain\s*\(/);
  const semantic = /(soot|smoke)/i.test(name)
    ? /soot|smoke|Y_soot/i
    : /(turbulence)/i.test(name)
      ? /turbulence|curl|noise|band/i
      : /shadow|optical|transmission|tap/i;
  requirePattern(`${name}: marqueurs sémantiques Slang`, slang, semantic);
  requirePattern(`${name}: marqueurs sémantiques WGSL`, wgsl, semantic);
}

// The generated artefact must identify its canonical source and preserve the
// four-component scalar layout: fuel, temperature, soot, oxygen.
requirePattern('react_obstacle WGSL canonical source marker', wgslReact, /Canonical source:\s*shaders\/react_obstacle\.slang/);
requirePattern('compose_mac WGSL canonical source marker', wgslCompose, /Canonical source:\s*shaders\/compose_mac\.slang/);
for (const [label, source, patterns] of [
  ['Slang réaction', slangReact, [
    /q\.z/, /soot\s*\+=/, /lerp\(0\.08\s*,\s*0\.55/, /soot\s*\*=\s*exp/,
  ]],
  ['WGSL réaction', wgslReact, [
    /q\.z/, /soot\s*\+=/, /mix\(0\.08\s*,\s*0\.55/, /soot\s*\*=\s*exp/,
  ]],
  ['Slang composition', slangCompose, [
    /s\.z/, /soot/, /exp\(/, /emissionVisibility/,
  ]],
  ['WGSL composition', wgslCompose, [
    /s\.z/, /soot/, /exp\(/, /emissionVisibility/,
  ]],
]) {
  for (const pattern of patterns) requirePattern(`${label}: ${pattern}`, source, pattern);
}

// Planar2D v2 smoke contracts. Keep these explicit because the features are
// layered into the existing kernels rather than shipped as new shader files.
const slangInject = read('shaders/inject_mac.slang');
const wgslInject = read('src/shaders/generated/inject_mac.wgsl');
const slangForces = read('shaders/apply_forces_mac.slang');
const wgslForces = read('src/shaders/generated/apply_forces_mac.wgsl');
for (const [label, source] of [
  ['inject_mac Slang', slangInject], ['inject_mac WGSL', wgslInject],
]) {
  for (const pattern of [/sootPattern/, /sootSource/, /params\.numerics\.z/]) {
    requirePattern(`${label}: ${pattern}`, source, pattern);
  }
}
for (const [label, source] of [
  ['apply_forces_mac Slang', slangForces], ['apply_forces_mac WGSL', wgslForces],
]) {
  for (const pattern of [/multiScaleTurbulence/, /coarse/, /detail/, /smokeWeight/, /params\.numerics\.w/]) {
    requirePattern(`${label}: ${pattern}`, source, pattern);
  }
}
for (const [label, source] of [
  ['compose_mac Slang', slangCompose], ['compose_mac WGSL', wgslCompose],
]) {
  for (const pattern of [/sampleSoot/, /smokeSelfShadow/, /opticalDepth/, /smokeLight/, /params\.render\.w/, /params\.background\.rgb/]) {
    requirePattern(`${label}: ${pattern}`, source, pattern);
  }
  // One helper declaration plus exactly four directional taps is the v2
  // bounded auto-shadow contract; no unbounded raymarch is allowed here.
  const sampleCalls = (source.match(/sampleSoot\s*\(/g) ?? []).length - 1;
  if (sampleCalls !== 4) failures.push(`${label}: auto-ombre attend exactement 4 taps sampleSoot (trouvé ${sampleCalls})`);
}

for (const [label, source] of [
  ['types.ts contrôles Planar2D', planarTypes],
  ['FlameMacSolver paramètres Planar2D', planarSolver],
  ['PlanarControlPanel contrôles Planar2D', planarControls],
]) {
  for (const token of ['sootSource', 'smokeTurbulence', 'smokeShadow']) {
    if (!source.includes(token)) failures.push(`${label}: ${token}`);
  }
}

// Slang/WGSL parity is a structural contract, not a claim of compilation.
requirePattern('Slang reaction entry point', slangReact, /void\s+computeMain\s*\(/);
requirePattern('WGSL reaction entry point', wgslReact, /fn\s+computeMain\s*\(/);
requirePattern('Slang compose entry point', slangCompose, /void\s+computeMain\s*\(/);
requirePattern('WGSL compose entry point', wgslCompose, /fn\s+computeMain\s*\(/);

// Volume3D turbulence intentionally has distinct thermal, ambient and wind
// scales. Keep these links visible so a refactor cannot silently collapse the
// multi-scale model to a single noise sample.
for (const token of [
  'thermalNoisePosition',
  'ambientNoisePosition',
  'windNoisePosition',
  'thermalTurbulence',
  'ambientTurbulence',
  'windTurbulence',
  'this.curlNoiseNode.sample(thermalNoisePosition)',
  'this.curlNoiseNode.sample(ambientNoisePosition)',
  'this.curlNoiseNode.sample(windNoisePosition)',
]) {
  if (!volumeEngine.includes(token)) failures.push(`Volume3D turbulence multi-échelle: ${token}`);
}

// Self-shadow must integrate sampled dye along the light direction (T1.3:
// exponential-step, segment-width-weighted quadrature) and apply Beer-Lambert
// absorption plus an ambient floor.
for (const token of [
  'shadowTaps',
  'weightedShadowDensity',
  'shadowPosition',
  'host.dyeReadNode.sample(shadowUVW)',
  'opticalThickness',
  'host.uShadowAbsorption',
  'host.uShadowAmbient',
  'beer',
]) {
  if (!volumeEngine.includes(token)) failures.push(`Volume3D auto-ombre: ${token}`);
}

if (failures.length) {
  console.error('[smoke-render:check] Échecs :');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log('[smoke-render:check] Contrats suie Slang↔WGSL, turbulence multi-échelle et auto-ombre confirmés (statique, sans slangc ni navigateur).');

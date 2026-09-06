#!/usr/bin/env node
import { readVolumePanelSources } from './volume-panel-sources.mjs';
import { readAppShellSources } from './app-shell-sources.mjs';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readVolumeEngineSources } from './volume-engine-sources.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const domain = read('src/volume/domain.ts');
const engine = readVolumeEngineSources(read);
const panel = readVolumePanelSources(read);
const app = [
  readAppShellSources(read),
  read('src/hooks/useVolumeSceneWorkspace.ts'),
].join('\n');
const types = read('src/types.ts');
const report = read('src/diagnostics/exportVolumeReport.ts');
const quality = read('src/volume/quality.ts');
const viewport = read('src/components/VolumeFireViewport.tsx');
const failures = [];

function requireToken(source, token, label = token) {
  if (!source.includes(token)) failures.push(`contrat domaine absent : ${label}`);
}

for (const token of [
  'VOLUME_FLOOR_Y = 0.8',
  'VOLUME_DOMAIN_LIMITS',
  'compact:',
  'standard:',
  'wide:',
  'tall:',
  'domainWidth: 12',
  'domainHeight: 12',
  'domainDepth: 24',
  'sanitizeVolumeDomain(',
  'fitVolumeDomainToEmitterBounds(',
  'boundsCenter: readonly [number, number, number]',
  'showDomainBounds: true',
]) requireToken(domain, token);

for (const token of [
  'this.uVolumeWorldSize = uniform(this.volumeWorldSize.clone())',
  'this.uVolumeCenter = uniform(this.volumeCenter.clone())',
  'this.uVolumeDiagonal = uniform(this.volumeDiagonal)',
  'this.uInverseCellSize = uniform(this.inverseCellSize.clone())',
  'this.uInverseCellSizeSquared = uniform(this.inverseCellSizeSquared.clone())',
  'this.uPressureDenominator = uniform(this.pressureDenominator)',
  'rightFlux.sub(leftFlux).mul(this.uInverseCellSize.x)',
  'coefficientRight = apertureRight.mul(this.uInverseCellSizeSquared.x)',
  'denominator.greaterThan(0.000001).and(centerFluid.greaterThan(0.001))',
  'weightedNeighbors.sub(divergence.mul(stabilizedFluid)).div(denominator)',
  'frontFlux.sub(backFlux).mul(this.uInverseCellSize.z)',
  'this.uCollisionMinimumFluidFraction = uniform(',
  'this.domainPressureDirty = true',
  'this.renderer.compute(this.clearPressurePass)',
  'this.curlNoiseDirty = true',
  'host.volumeMesh.scale.copy(host.volumeWorldSize)',
  'this.domainBoundsHelper.visible = Boolean(controls.showDomainBounds)',
  'this.worldAxesHelper.visible = Boolean(controls.showWorldAxes)',
  'this.clampAllEmittersToDomain()',
  'clampEmitterRecordToDomain(record)',
  'combinedBoundsSize:',
  'domainWorldSize:',
  'cellWorldSize:',
]) requireToken(engine, token);

const resetStart = engine.indexOf('  reset({ rewindTimeline = true } = {}) {');
const resetEnd = engine.indexOf('\n  start(', resetStart);
const resetBody = resetStart >= 0 && resetEnd > resetStart ? engine.slice(resetStart, resetEnd) : '';
if (!resetBody.includes('this.renderer.compute(this.clearPressurePass)')) {
  failures.push('reset ne vide pas la pression du domaine');
}
if (!resetBody.includes('this.domainPressureDirty = false')) {
  failures.push('reset ne désarme pas le clear pression différé');
}

for (const obsolete of [
  'const VOLUME_WORLD_SIZE_X',
  'const VOLUME_WORLD_SIZE_Y',
  'const VOLUME_WORLD_SIZE_Z',
  'const VOLUME_OFFSET_Y',
  'this.clampEmitterToDomain()',
]) {
  if (engine.includes(obsolete)) failures.push(`ancien contrat de domaine encore présent : ${obsolete}`);
}

for (const token of [
  'Domaine de simulation',
  'VOLUME_DOMAIN_PRESETS',
  'Ajuster à l’émetteur sélectionné',
  'Largeur monde X',
  'Hauteur monde Y',
  'Profondeur monde Z',
  'Limites de l’environnement',
  'Axes monde',
  'Meshes émetteurs',
  'Wireframe émetteurs',
  'Cellule monde',
  'projection pondérée par axe',
]) requireToken(panel, token);

for (const token of [
  'fitVolumeDomainToEmitterBounds(boundsSize, boundsCenter)',
  'live.emitterScene.combinedBoundsSize',
  'onDomainChange: workspaceScene.applyDomain',
  'onFitDomainToEmitter: workspaceScene.fitDomainToEmitter',
]) requireToken(app, token);

for (const token of [
  'domainWidth: number',
  'domainHeight: number',
  'domainDepth: number',
  'domainBottomOffset: number',
  'showDomainBounds: boolean',
  'showWorldAxes: boolean',
  'domainWorldSize: readonly [number, number, number]',
  'cellWorldSize: readonly [number, number, number]',
  'combinedEmitterBoundsSize: readonly [number, number, number]',
]) requireToken(types, token);

for (const token of [
  'engine.applyControls(controlsRef.current)',
  'engine.reset({ rewindTimeline: true })',
]) requireToken(viewport, token, `viewport reset: ${token}`);

for (const token of [
  'schemaVersion: 25',
  "domain: 'runtime-configurable world-space box with fixed voxel resolution'",
  "pressureProjection: 'anisotropic finite differences using world-space cell metrics'",
  'interactiveDomainResizeIsNotConservative: true',
  'emitterBoundsAreMeasuredInWorldSpace: true',
]) requireToken(report, token);

const expectedProfiles = [
  ['safe', [64, 64, 128]],
  ['balanced', [80, 80, 160]],
  ['reference', [100, 100, 200]],
  ['high', [128, 128, 256]],
];
for (const [name, grid] of expectedProfiles) {
  requireToken(quality, `${name}: profile(`, `profil ${name}`);
  requireToken(quality, `[${grid.join(', ')}]`, `grille ${name}`);
  const cell = [12 / grid[0], 12 / grid[1], 24 / grid[2]];
  if (Math.max(...cell) - Math.min(...cell) > 1e-12) {
    failures.push(`profil ${name} non isotrope dans le domaine Standard`);
  }
}

if (failures.length > 0) {
  console.error('[domain:check] Échecs :');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log('[domain:check] domaine configurable, fit sélection/ensemble, limites, métrique anisotrope et reset de pression vérifiés.');

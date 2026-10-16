import assert from 'node:assert/strict';
import { createServer } from 'vite';
import * as THREE from 'three/webgpu';
import { computeCollisionBoundaryDiagnostics } from '../src/diagnostics/collisionBoundaryDiagnostics.ts';
import { CollisionDiagnosticsClient } from '../src/diagnostics/CollisionDiagnosticsClient.ts';
import { encodeVolumeFieldTexture } from '../src/volume/fieldMigration.ts';

const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-9 * Math.max(1, Math.abs(expected)), `${message}: ${actual} vs ${expected}`);
function fixture({ grid = [4, 4, 4], size = [8, 8, 8], density = () => 2, maximumSampleCount = 750000 } = {}) {
  const count = grid.reduce((a, b) => a * b, 1), dye = new Float32Array(count * 4);
  for (let z = 0; z < grid[2]; z++) for (let y = 0; y < grid[1]; y++) for (let x = 0; x < grid[0]; x++)
    dye[(x + y * grid[0] + z * grid[0] * grid[1]) * 4] = density(x, y, z);
  const zero = encodeVolumeFieldTexture(new Float32Array(count * 4), grid);
  return { velocity: zero, dye: encodeVolumeFieldTexture(dye, grid), divergence: zero,
    solidField: new Uint8Array(count * 4), solidGeometry: new Uint8Array(count * 4), collisionGrid: grid,
    domainWorldSize: size, domainWorldMinimum: [10, 20, -8],
    smokeInspectionRegion: { label: 'Décor mesuré', minimum: [12, 22, -6], maximum: [16, 26, -2] },
    capturedAtSimulationTime: 7, collisionRevision: 3, maximumSampleCount };
}
function distribution(input) {
  const report = computeCollisionBoundaryDiagnostics(input);
  assert.equal(report.schemaVersion, 2, 'a world-box smoke inspection versions its diagnostic, not the scene');
  const result = report.smokeDistribution;
  assert.ok(result, 'the actual boundary readback analysis must localize smoke rather than only return a global ratio');
  assert.equal(result.method, 'voxel-smoke-box-height-profile-v1');
  close(result.integratedSmokeDensity, report.integratedSmokeDensity, 'same captured density ledger');
  close(result.integratedSmokeDensity,
    result.integratedSmokeDensityInRegion + result.integratedSmokeDensityAbove + result.integratedSmokeDensityBelow + result.integratedSmokeDensityBeside,
    'disjoint box/above/below/beside partition');
  close(result.bands.reduce((sum, bin) => sum + bin.integratedSmokeDensity, 0), result.integratedSmokeDensityInRegion, 'height bands partition the region');
  assert.equal(result.bands.length, 4);
  for (const bin of result.bands) assert.ok(bin.integratedSmokeDensity >= 0 && bin.fractionOfRegion >= 0 && bin.fractionOfRegion <= 1);
  return result;
}
const uniform = distribution(fixture());
close(uniform.integratedSmokeDensity, 1024, 'translated domain integral');
close(uniform.integratedSmokeDensityInRegion, 128, 'interior box integral');
close(uniform.integratedSmokeDensityAbove, 256, 'above box, full domain footprint');
close(uniform.integratedSmokeDensityBelow, 256, 'below box, full domain footprint');
close(uniform.integratedSmokeDensityBeside, 384, 'lateral remainder within the vertical slab');
for (const band of uniform.bands) close(band.fractionOfRegion, .25, 'fractional cell split between height bands');
assert.deepEqual(uniform.region.minimum, [12, 22, -6]);
assert.deepEqual(uniform.region.maximum, [16, 26, -2]);

const layeredInput = fixture({ density: (x, y) => y === 3 ? 10 : 1 });
delete layeredInput.smokeInspectionRegion;
const layered = distribution(layeredInput);
assert.equal(layered.region.label, 'Domaine');
close(layered.bands[3].fractionOfRegion, 10 / 13, 'upper layer appears in the top band');
close(layered.integratedSmokeDensityBeside, 0, 'domain-wide inspection has no outside region');
close(layered.integratedSmokeDensityAbove, 0, 'no outside-top region');
close(layered.integratedSmokeDensityBelow, 0, 'no outside-bottom region');

for (const maximumSampleCount of [1, 7, 12, 750000]) {
  const input = fixture({ grid: [3, 5, 7], size: [6, 10, 14], maximumSampleCount });
  input.smokeInspectionRegion = { label: 'Anisotrope', minimum: [11.5, 22.5, -4.5], maximum: [14.5, 27.5, 2.5] };
  const profile = distribution(input);
  close(profile.integratedSmokeDensity, 1680, 'anisotropic domain integral with trailing partial sampling blocks');
  close(profile.integratedSmokeDensityInRegion, 210, 'subsampled constant density clips actual block volumes');
  assert.ok(computeCollisionBoundaryDiagnostics(input).sampledCellCount <= maximumSampleCount);
}
const clippedInput = fixture();
clippedInput.smokeInspectionRegion = { label: 'Boîte partielle', minimum: [-100, 22, -6], maximum: [100, 26, -2] };
close(distribution(clippedInput).integratedSmokeDensityInRegion, 256, 'region extending beyond domain is clipped');
const exteriorInput = fixture();
exteriorInput.smokeInspectionRegion = { label: 'Hors domaine', minimum: [10, 50, -8], maximum: [18, 60, 0] };
const exterior = distribution(exteriorInput);
assert.equal(exterior.intersectsDomain, false);
close(exterior.integratedSmokeDensityInRegion, 0, 'outside region is empty');
close(exterior.integratedSmokeDensityBelow, 1024, 'all captured density below an exterior region');
const empty = distribution(fixture({ density: () => 0 }));
assert.equal(empty.integratedSmokeDensity, 0);
assert.ok(empty.bands.every(bin => bin.fractionOfRegion === 0));
const nonfiniteInput = fixture();
new Uint16Array(nonfiniteInput.dye.data)[0] = 0x7e00; // Actual RGBA16F readback NaN; the fixture encoder sanitizes JS NaNs.
const nonfinite = computeCollisionBoundaryDiagnostics(nonfiniteInput);
assert.equal(nonfinite.nonFiniteDyeComponentCount, 1);
assert.ok(Number.isFinite(nonfinite.smokeDistribution.integratedSmokeDensity));
for (const change of [
  input => { input.domainWorldMinimum = [10, NaN, -8]; },
  input => { input.smokeInspectionRegion.minimum[0] = input.smokeInspectionRegion.maximum[0]; },
  input => { input.smokeInspectionRegion.maximum[1] = Infinity; },
]) {
  const input = fixture(); change(input);
  assert.throws(() => computeCollisionBoundaryDiagnostics(input), /boîte|minimum|région/i);
}
const legacyInput = fixture(); delete legacyInput.domainWorldMinimum; delete legacyInput.smokeInspectionRegion;
const legacy = computeCollisionBoundaryDiagnostics(legacyInput);
assert.equal(legacy.schemaVersion, 1);
assert.equal(legacy.smokeDistribution, undefined, 'legacy diagnostic remains readable without a fabricated world origin');
assert.deepEqual(JSON.parse(JSON.stringify(uniform)), uniform, 'diagnostic profile JSON preserves finite fields');

const client = new CollisionDiagnosticsClient(), frozenInput = fixture();
const pending = client.measure(frozenInput);
frozenInput.domainWorldMinimum[1] = 100;
frozenInput.smokeInspectionRegion.minimum[1] = 102;
const frozen = await pending;
assert.deepEqual(frozen.smokeDistribution.region.minimum, [12, 22, -6], 'async fallback owns cloned box coordinates');
close(frozen.smokeDistribution.integratedSmokeDensityInRegion, 128, 'late mutation cannot change the captured region');
const cancelled = client.measure(fixture()); client.cancel();
await assert.rejects(cancelled, { name: 'AbortError' }); client.dispose();

const vite = await createServer({ root: process.cwd(), appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
try {
  const { volumeCollisionFieldOps } = await vite.ssrLoadModule('/src/volume/engine/volumeCollisionFieldOps.ts');
  const input = fixture(), bounds = new THREE.Box3(new THREE.Vector3(12, 22, -6), new THREE.Vector3(16, 26, -2));
  let release, reads = [];
  const host = { assertAlive() {}, device: { queue: { onSubmittedWorkDone: () => new Promise(resolve => { release = resolve; }) } },
    selectedEmitterId: 'room', emitters: new Map([['room', { catalog: { name: 'Pièce en feu' }, worldBounds: bounds }]]),
    domainMinimum: new THREE.Vector3(10, 20, -8), volumeWorldSize: new THREE.Vector3(8, 8, 8),
    velocityA: 'velocity', dyeReadNode: { value: 'dye' }, divergence: 'divergence',
    solidFieldData: input.solidField, solidGeometryData: input.solidGeometry,
    collisionGridX: 4, collisionGridY: 4, collisionGridZ: 4, simulationTime: 7, collisionRevision: 3,
    snapshotCaptureInProgress: false, async readNativeTexture3D(texture) { reads.push(texture); return input[texture]; } };
  const capture = volumeCollisionFieldOps.captureCollisionDiagnosticInput.call(host);
  assert.equal(host.snapshotCaptureInProgress, true);
  bounds.min.y = 24; host.selectedEmitterId = null;
  release(); const captured = await capture;
  assert.deepEqual(reads.sort(), ['divergence', 'dye', 'velocity'], 'same three existing explicit readbacks only');
  assert.deepEqual(captured.smokeInspectionRegion.minimum, [12, 22, -6], 'actual engine freezes selected decor bounds before GPU wait');
  assert.equal(captured.smokeInspectionRegion.label, 'Pièce en feu');
  assert.equal(host.snapshotCaptureInProgress, false);
  assert.equal(host.accumulator, 0);
} finally { await vite.close(); }
console.log('[smoke-distribution] PASS: captured RGBA16F density partition, four height bands, translated/anisotropic/clipped/subsampled boxes, empty/invalid/legacy inputs, async ownership/cancellation and three-readback engine seam. Geometry box estimate only.');

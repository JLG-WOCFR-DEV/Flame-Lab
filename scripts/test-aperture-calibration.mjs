import assert from 'node:assert/strict';
import {
  createVolumeApertureCalibrationContext,
  recommendMinimumFluidFraction,
  sanitizeVolumeApertureCalibrationOptions,
  volumeApertureCalibrationMatchesCurrentRuntime,
} from '../src/diagnostics/apertureCalibration.ts';

const options = sanitizeVolumeApertureCalibrationOptions({
  fixture: 'closed-cube',
  minimumFluidFractions: [0.35, 0.1, 0.02, 0.1, Number.NaN, 2],
  warmupSeconds: -3,
  soakSeconds: 99,
});
assert.deepEqual(options.minimumFluidFractions, [0.02, 0.1, 0.35, 0.5]);
assert.equal(options.warmupSeconds, 0.5);
assert.equal(options.soakSeconds, 30);

const sample = (minimumFluidFraction, penetration, smoke, divergence) => ({
  minimumFluidFraction,
  preset: 'custom',
  collisionRevision: 1,
  pressureIterations: 4,
  smallFluidCellCount: 1,
  partialFluidCellCount: 4,
  penetrationSampleRatio: penetration,
  meanInwardNormalVelocity: penetration,
  maximumInwardNormalVelocity: penetration * 2,
  inwardNormalFluxEstimate: penetration,
  smokeInsideSolidRatio: smoke,
  divergenceInterfaceL1: divergence / 2,
  divergenceInterfaceL2: divergence * 0.75,
  divergenceInterfaceLInf: divergence,
  fpsP50: 60,
  simulationCpuP95Maximum: 2,
  gpuTimingAvailable: false,
  gpuComputeP95Maximum: 0,
  droppedSimulationSecondsDelta: 0,
  overloadFramesDelta: 0,
  runtimeSampleCount: 8,
  warnings: [],
});

const recommendation = recommendMinimumFluidFraction([
  sample(0.02, 0.018, 0.006, 0.16),
  sample(0.05, 0.011, 0.0045, 0.12),
  sample(0.10, 0.010, 0.0040, 0.10),
  sample(0.20, 0.0098, 0.0039, 0.099),
  sample(0.35, 0.0097, 0.0038, 0.098),
]);
assert.equal(recommendation.value, 0.05,
  'le plus petit seuil dans la tolérance de 25 % doit être privilégié');
assert.equal(recommendation.strategy, 'lowest-admissible-within-25-percent-v1');

const empty = recommendMinimumFluidFraction([]);
assert.equal(empty.value, null);
assert.equal(empty.strategy, 'none');


const baseControls = {
  paused: true,
  emissionEnabled: false,
  simulationSpeed: 1.7,
  debugView: 'solid-aperture',
  autoRotateEmitter: true,
  timelineEnabled: true,
  timelineClearEnabled: true,
  collisionsEnabled: false,
  collisionSourceMode: 'selected-emitter',
  collisionFillMode: 'shell',
  collisionClosingIterations: 2,
  collisionMinimumComponentVoxels: 12,
  smokeDensity: 11.02,
  temperature: 8,
  surfaceEmissionRate: 1.2,
  surfaceSampleCount: 4096,
  surfaceJitter: 0.25,
  surfaceNormalOffset: 0.08,
  motionBoost: 0.2,
  windStrength: 6.5,
  buoyancy: 7.1,
  smokeWeight: 0.15,
  turbulence: 3.2,
  turbulenceDecay: 0.25,
  turbulenceFrequency: 7.4,
  velocityDamping: 0.25,
  smokeLifespan: 3.5,
  fireLifespan: 1.3,
  collisionShellThickness: 1,
  collisionDistanceBand: 8,
  collisionFaceApertureMode: 'sdf',
  collisionFaceApertureSupersample: 2,
  collisionSmallCellStabilization: 'clamp',
  collisionSmallCellRedistributionStrength: 1,
  collisionSmallCellMinimumOpenFace: 0.01,
  collisionSlip: 0.85,
  collisionPushOut: 1,
};
const contextMetrics = {
  grid: [64, 64, 128],
  collisionGrid: [40, 40, 80],
  domainWorldSize: [12, 12, 24],
  domainCenter: [0, 6.4, 0],
  pressureIterations: 6,
};
const context = createVolumeApertureCalibrationContext(baseControls, contextMetrics);
assert.equal(context.controlProfile, 'closed-all-static-clamp-v3');
assert.equal(context.collision.sourceMode, 'all');
assert.equal(context.collision.fillMode, 'closed');
assert.equal(context.collision.closingIterations, 0);
assert.equal(context.collision.minimumComponentVoxels, 0);
assert.equal(context.collision.faceApertureMode, 'sdf');
assert.equal(context.collision.faceApertureSupersample, 1);
assert.equal(context.collision.smallCellStabilization, 'clamp');
assert.equal(context.collision.smallCellRedistributionStrength, 1);
assert.equal(context.collision.smallCellMinimumOpenFace, 0.01);
const contextReport = {
  quality: 'safe',
  fixture: 'closed-cube',
  context,
};
assert.equal(volumeApertureCalibrationMatchesCurrentRuntime(
  contextReport,
  baseControls,
  contextMetrics,
  'safe',
  'closed-cube',
), true, 'le contexte restauré doit rester valide après le sweep');
assert.equal(volumeApertureCalibrationMatchesCurrentRuntime(
  contextReport,
  baseControls,
  { ...contextMetrics, pressureIterations: 8 },
  'safe',
  'closed-cube',
), false, 'un changement des itérations de pression doit invalider la calibration');
assert.equal(volumeApertureCalibrationMatchesCurrentRuntime(
  contextReport,
  baseControls,
  { ...contextMetrics, domainWorldSize: [10, 12, 24] },
  'safe',
  'closed-cube',
), false, 'un changement du domaine doit invalider la calibration');
assert.equal(volumeApertureCalibrationMatchesCurrentRuntime(
  contextReport,
  baseControls,
  contextMetrics,
  'safe',
  'open-plane',
), false, 'un changement de fixture doit invalider la calibration');
assert.equal(volumeApertureCalibrationMatchesCurrentRuntime(
  contextReport,
  { ...baseControls, collisionFaceApertureMode: 'geometric-supersampled' },
  contextMetrics,
  'safe',
  'closed-cube',
), false, 'un changement de mode de reconstruction des faces doit invalider la calibration');
assert.equal(volumeApertureCalibrationMatchesCurrentRuntime(
  contextReport,
  { ...baseControls, collisionSmallCellStabilization: 'redistribute-rhs' },
  contextMetrics,
  'safe',
  'closed-cube',
), false, 'la calibration clamp-only doit être invalidée par la redistribution GPU expérimentale');

console.log('[aperture-calibration:behavior] option sanitization, deterministic recommendation and context staleness verified.');

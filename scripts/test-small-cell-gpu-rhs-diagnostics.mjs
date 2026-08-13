import assert from 'node:assert/strict';
import {
  solveAperturePressureJacobi,
} from '../src/volume/aperturePressureOracle.ts';
import {
  float32ToFloat16Bits,
  packVolumeFieldTexture,
} from '../src/volume/fieldMigration.ts';
import { buildRuntimeApertureGeometry } from '../src/volume/runtimeApertureSampling.ts';
import {
  redistributePressureRhsOneRingFromGeometry,
} from '../src/volume/smallCellGpuRhsRedistribution.ts';
import {
  createSmallCellGpuRhsDiagnosticReport,
  decodeRgba16fRedChannel,
  SMALL_CELL_GPU_RHS_DIAGNOSTIC_METHOD,
} from '../src/volume/smallCellGpuRhsDiagnostics.ts';

function createRedSnapshot(values, grid) {
  const packed = new Uint16Array(values.length * 4);
  for (let index = 0; index < values.length; index += 1) {
    packed[index * 4] = float32ToFloat16Bits(values[index]);
    packed[index * 4 + 1] = 0;
    packed[index * 4 + 2] = 0;
    packed[index * 4 + 3] = float32ToFloat16Bits(1);
  }
  return packVolumeFieldTexture(packed, grid);
}

function packed1d(fluids, positiveX) {
  const packed = new Uint8Array(fluids.length * 4);
  for (let index = 0; index < fluids.length; index += 1) {
    packed[index * 4] = Math.round((positiveX[index] ?? 1) * 255);
    packed[index * 4 + 1] = 255;
    packed[index * 4 + 2] = 255;
    packed[index * 4 + 3] = Math.round(fluids[index] * 255);
  }
  return packed;
}

const dimensions = [3, 1, 1];
const packedApertures = packed1d([1, 0.05, 1], [1, 1, 1]);
const geometry = buildRuntimeApertureGeometry(
  packedApertures,
  dimensions,
  dimensions,
);
const minimumFluidFraction = 0.1;
const minimumOpenFace = 0.01;
const redistributionStrength = 1;
const rawRhs = new Float64Array([0, 12, -12]);

const clampExtensive = new Float64Array(rawRhs);
const redistributed = redistributePressureRhsOneRingFromGeometry(
  geometry,
  rawRhs,
  {
    enabled: true,
    minimumFluidFraction,
    minimumOpenFace,
    strength: redistributionStrength,
  },
);

const normalize = (extensive) => Float64Array.from(extensive, (value, index) => {
  const fluid = geometry.fluidFraction[index];
  return fluid > 0.001 ? value / Math.max(fluid, minimumFluidFraction) : 0;
});
const clampDivergence = normalize(clampExtensive);
const redistributedDivergence = normalize(redistributed.extensiveRhs);
const cellSize = [1, 1, 1];
const solve = (divergence) => solveAperturePressureJacobi({
  dimensions,
  cellSize,
  fluidFraction: geometry.fluidFraction,
  faceOpenX: geometry.faceOpenX,
  faceOpenY: geometry.faceOpenY,
  faceOpenZ: geometry.faceOpenZ,
  divergence,
  minimumFluidFraction,
}, {
  iterations: 8,
  removeMean: false,
}).pressure;
const clampPressure = solve(clampDivergence);
const redistributedPressure = solve(redistributedDivergence);

const report = createSmallCellGpuRhsDiagnosticReport({
  applicationVersion: 'test',
  quality: 'safe',
  generatedAt: '2026-08-03T00:00:00.000Z',
  collisionRevision: 7,
  faceApertureRequestedMode: 'geometric-cutcell',
  faceApertureActiveMode: 'geometric-cutcell',
  faceApertureMethod: 'test-shared-faces',
  simulationTime: 3.5,
  simulationDimensions: dimensions,
  collisionDimensions: dimensions,
  domainWorldSize: [3, 1, 1],
  packedApertures,
  minimumFluidFraction,
  minimumOpenFace,
  redistributionStrength,
  pressureIterations: 8,
  rawRhs: createRedSnapshot(rawRhs, dimensions),
  clampDivergence: createRedSnapshot(clampDivergence, dimensions),
  clampPressure: createRedSnapshot(clampPressure, dimensions),
  redistributedDivergence: createRedSnapshot(redistributedDivergence, dimensions),
  redistributedPressure: createRedSnapshot(redistributedPressure, dimensions),
  timings: {
    totalCpuMilliseconds: 12.5,
    clampPathCpuMilliseconds: 5.25,
    redistributedPathCpuMilliseconds: 6.75,
  },
});

assert.equal(report.schemaVersion, 1);
assert.equal(report.method, SMALL_CELL_GPU_RHS_DIAGNOSTIC_METHOD);
assert.equal(report.smallCellCount, 1);
assert.equal(report.runtimeSampling.collisionFieldResampledToFluidGrid, true);
assert.equal(report.interpretation.perFrameReadback, false);
assert.equal(report.interpretation.pressureStateRestoredAfterDiagnostic, true);
assert.equal(report.interpretation.cpuMirrorUsesQuantizedRawRhsReadback, true);
assert.equal(report.readback.textureCount, 5);
assert.ok(report.readback.byteLength > 0);
assert.equal(report.timings.totalCpuMilliseconds, 12.5);
assert.equal(report.clamp.mode, 'clamp');
assert.equal(report.redistributed.mode, 'redistribute-rhs');
assert.ok(report.rawRhs.l1 > 0);
assert.ok(report.redistributed.gpuRelativeConservationError < 0.01,
  `GPU conservation error too high after half quantization: ${report.redistributed.gpuRelativeConservationError}`);
assert.ok(report.redistributed.gpuVsCpuMirror.relativeL1Error < 0.01,
  `GPU/CPU mirror error too high after half quantization: ${report.redistributed.gpuVsCpuMirror.relativeL1Error}`);
assert.ok(Number.isFinite(report.clamp.pressureResidual.allFluidCells.l2));
assert.ok(Number.isFinite(report.redistributed.pressureResidual.allFluidCells.l2));
assert.equal(report.redistributed.pressureResidual.smallFluidCells.sampleCount, 1);
assert.ok(report.redistributedVsClamp.extensiveRhsDifference.changedSampleCount > 0);

const decoded = decodeRgba16fRedChannel(createRedSnapshot([1.25, -2.5, 0.125], dimensions));
assert.ok(Math.abs(decoded[0] - 1.25) < 1e-3);
assert.ok(Math.abs(decoded[1] + 2.5) < 1e-3);
assert.ok(Math.abs(decoded[2] - 0.125) < 1e-3);

const noSmallPacked = packed1d([1, 1, 1], [1, 1, 1]);
const noSmallReport = createSmallCellGpuRhsDiagnosticReport({
  applicationVersion: 'test',
  quality: 'safe',
  collisionRevision: 8,
  faceApertureRequestedMode: 'sdf',
  faceApertureActiveMode: 'sdf',
  faceApertureMethod: 'test',
  simulationTime: 0,
  simulationDimensions: dimensions,
  collisionDimensions: dimensions,
  domainWorldSize: [3, 1, 1],
  packedApertures: noSmallPacked,
  minimumFluidFraction,
  minimumOpenFace,
  redistributionStrength,
  pressureIterations: 2,
  rawRhs: createRedSnapshot([0, 0, 0], dimensions),
  clampDivergence: createRedSnapshot([0, 0, 0], dimensions),
  clampPressure: createRedSnapshot([0, 0, 0], dimensions),
  redistributedDivergence: createRedSnapshot([0, 0, 0], dimensions),
  redistributedPressure: createRedSnapshot([0, 0, 0], dimensions),
});
assert.equal(noSmallReport.smallCellCount, 0);
assert.ok(noSmallReport.warnings.some((warning) => warning.includes('Aucune petite cellule')));
assert.ok(noSmallReport.warnings.some((warning) => warning.includes('RHS brut est presque nul')));

console.log('[small-cell-gpu-diagnostic:behavior] dual-mode readback report, CPU mirror and pressure residuals verified.');

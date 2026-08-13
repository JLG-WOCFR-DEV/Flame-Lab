import assert from 'node:assert/strict';
import {
  createPressureField,
  manufactureDivergenceFromPressure,
  solveAperturePressureJacobi,
} from '../src/volume/aperturePressureOracle.ts';
import {
  float32ToFloat16Bits,
  packVolumeFieldTexture,
} from '../src/volume/fieldMigration.ts';
import { buildRuntimeApertureGeometry } from '../src/volume/runtimeApertureSampling.ts';
import {
  createPressureConvergenceDiagnosticReport,
  normalizePressureIterationCounts,
  PRESSURE_CONVERGENCE_DIAGNOSTIC_METHOD,
} from '../src/volume/pressureConvergenceDiagnostics.ts';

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

function createPackedApertures(dimensions) {
  const [nx, ny, nz] = dimensions;
  const packed = new Uint8Array(nx * ny * nz * 4);
  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const index = x + nx * (y + ny * z);
        packed[index * 4] = x === nx - 1 ? 0 : 255;
        packed[index * 4 + 1] = y === ny - 1 ? 0 : 255;
        packed[index * 4 + 2] = z === nz - 1 ? 0 : 255;
        packed[index * 4 + 3] = (x === 1 && y === 1 && z === 0) ? 13 : 255;
      }
    }
  }
  return packed;
}

const dimensions = [5, 4, 2];
const packedApertures = createPackedApertures(dimensions);
const geometry = buildRuntimeApertureGeometry(
  packedApertures,
  dimensions,
  dimensions,
);
const cellSize = [1, 1.25, 0.75];
const minimumFluidFraction = 0.1;
const manufacturedPressure = createPressureField(
  dimensions,
  (x, y, z) => Math.sin((x + 1) * 0.7) + Math.cos((y + 1) * 0.45) + z * 0.2,
);
const divergence = manufactureDivergenceFromPressure({
  dimensions,
  cellSize,
  fluidFraction: geometry.fluidFraction,
  faceOpenX: geometry.faceOpenX,
  faceOpenY: geometry.faceOpenY,
  faceOpenZ: geometry.faceOpenZ,
}, manufacturedPressure, minimumFluidFraction);
const rawRhs = Float64Array.from(divergence, (value, index) => (
  value * Math.max(geometry.fluidFraction[index], minimumFluidFraction)
));
const iterationCounts = [2, 4, 8, 12, 16];
const pressureSamples = iterationCounts.map((iterations) => ({
  iterations,
  pressure: createRedSnapshot(solveAperturePressureJacobi({
    dimensions,
    cellSize,
    fluidFraction: geometry.fluidFraction,
    faceOpenX: geometry.faceOpenX,
    faceOpenY: geometry.faceOpenY,
    faceOpenZ: geometry.faceOpenZ,
    divergence,
    minimumFluidFraction,
  }, {
    iterations,
    removeMean: false,
  }).pressure, dimensions),
  cpuMilliseconds: iterations * 0.25,
}));

const report = createPressureConvergenceDiagnosticReport({
  applicationVersion: 'test',
  quality: 'safe',
  generatedAt: '2026-08-03T00:00:00.000Z',
  collisionRevision: 12,
  faceApertureRequestedMode: 'geometric-cutcell',
  faceApertureActiveMode: 'geometric-cutcell',
  faceApertureMethod: 'test-cutcell',
  smallCellStabilizationMode: 'clamp',
  simulationTime: 4.25,
  simulationDimensions: dimensions,
  collisionDimensions: dimensions,
  domainWorldSize: [5, 5, 1.5],
  packedApertures,
  minimumFluidFraction,
  requestedIterationCounts: [1, 4, 7, 12, 15],
  rawRhs: createRedSnapshot(rawRhs, dimensions),
  divergence: createRedSnapshot(divergence, dimensions),
  pressureSamples,
  timings: {
    totalCpuMilliseconds: 19,
    setupCpuMilliseconds: 2,
  },
});

assert.equal(report.schemaVersion, 1);
assert.equal(report.method, PRESSURE_CONVERGENCE_DIAGNOSTIC_METHOD);
assert.deepEqual(report.parameters.effectiveIterationCounts, iterationCounts);
assert.deepEqual(report.parameters.requestedIterationCounts, [2, 4, 8, 12, 16]);
assert.equal(report.samples.length, iterationCounts.length);
assert.equal(report.smallCellCount, 1);
assert.equal(report.readback.textureCount, 2 + iterationCounts.length);
assert.ok(report.readback.byteLength > 0);
assert.equal(report.interpretation.perFrameReadback, false);
assert.equal(report.interpretation.sameDivergenceForEveryIterationCount, true);
assert.equal(report.interpretation.samePressureWarmStartForEveryIterationCount, true);
assert.ok(iterationCounts.includes(report.recommendedIterations));
assert.ok(report.residualFloor.l2 >= 0);
assert.ok(report.samples.at(-1).residual.allFluidCells.l2 <= report.samples[0].residual.allFluidCells.l2 * 1.05,
  `residual did not decrease enough: ${report.samples[0].residual.allFluidCells.l2} -> ${report.samples.at(-1).residual.allFluidCells.l2}`);
assert.ok(report.samples[1].pressureDeltaFromPrevious !== null);
assert.ok(report.timings.pressurePathCpuMilliseconds > 0);
assert.equal(report.timings.setupCpuMilliseconds, 2);

assert.deepEqual(normalizePressureIterationCounts(undefined), [2, 4, 6, 8, 12, 16]);
assert.deepEqual(normalizePressureIterationCounts([1, 2, 3, 64, 65, Number.NaN]), [2, 4, 64]);

const noSmallPacked = new Uint8Array(packedApertures);
for (let index = 0; index < noSmallPacked.length / 4; index += 1) {
  noSmallPacked[index * 4 + 3] = 255;
}
const noSmallReport = createPressureConvergenceDiagnosticReport({
  applicationVersion: 'test',
  quality: 'safe',
  collisionRevision: 13,
  faceApertureRequestedMode: 'sdf',
  faceApertureActiveMode: 'sdf',
  faceApertureMethod: 'test',
  smallCellStabilizationMode: 'clamp',
  simulationTime: 0,
  simulationDimensions: dimensions,
  collisionDimensions: dimensions,
  domainWorldSize: [5, 5, 1.5],
  packedApertures: noSmallPacked,
  minimumFluidFraction,
  rawRhs: createRedSnapshot(new Float64Array(rawRhs.length), dimensions),
  divergence: createRedSnapshot(new Float64Array(divergence.length), dimensions),
  pressureSamples: [
    { iterations: 2, pressure: createRedSnapshot(new Float64Array(divergence.length), dimensions) },
    { iterations: 4, pressure: createRedSnapshot(new Float64Array(divergence.length), dimensions) },
  ],
});
assert.equal(noSmallReport.smallCellCount, 0);
assert.ok(noSmallReport.warnings.some((warning) => warning.includes('Aucune petite cellule')));
assert.ok(noSmallReport.warnings.some((warning) => warning.includes('RHS brut est presque nul')));

console.log('[pressure-convergence:behavior] same-RHS Jacobi sweep, residual floor and recommendation verified.');

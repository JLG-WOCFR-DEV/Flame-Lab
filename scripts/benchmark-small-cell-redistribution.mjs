#!/usr/bin/env node
import { runSmallCellConservationStudy } from '../src/volume/smallCellStateRedistribution.ts';

function createPackedApertures(dimensions) {
  const [nx, ny, nz] = dimensions;
  const count = nx * ny * nz;
  const packed = new Uint8Array(count * 4);
  const index = (x, y, z) => x + nx * (y + ny * z);

  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const cell = index(x, y, z);
        const offset = cell * 4;
        packed[offset] = x + 1 < nx ? 255 : 0;
        packed[offset + 1] = y + 1 < ny ? 255 : 0;
        packed[offset + 2] = z + 1 < nz ? 255 : 0;
        packed[offset + 3] = 255;

        const band = (x * 17 + y * 31 + z * 13) % 211;
        if (band === 0 || band === 1) {
          packed[offset + 3] = band === 0 ? 8 : 20;
          if (x + 1 < nx) packed[offset] = 96;
          if (y + 1 < ny) packed[offset + 1] = 128;
          if (z + 1 < nz) packed[offset + 2] = 160;
        }
      }
    }
  }
  return packed;
}

function percentile(values, ratio) {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1));
  return sorted[index];
}

const profiles = [
  ['Safe', [40, 40, 80]],
  ['Balanced', [48, 48, 96]],
  ['Reference', [64, 64, 128]],
  ['High', [80, 80, 160]],
];
const repeats = Math.max(1, Math.min(5, Number.parseInt(process.env.REPEATS ?? '1', 10) || 1));
const rows = [];

for (const [profile, dimensions] of profiles) {
  const packed = createPackedApertures(dimensions);
  const elapsed = [];
  let report = null;
  for (let iteration = 0; iteration < repeats; iteration += 1) {
    const started = performance.now();
    report = runSmallCellConservationStudy(packed, dimensions, {
      minimumFluidFraction: 0.1,
      targetNeighborhoodVolume: 0.5,
      maximumNeighborhoodCells: 24,
      maximumNeighborhoodRadius: 2,
    });
    elapsed.push(performance.now() - started);
  }
  rows.push({
    profile,
    grid: dimensions.join('×'),
    cells: dimensions[0] * dimensions[1] * dimensions[2],
    smallCells: report.neighborhoods.smallCellCount,
    resolved: report.neighborhoods.resolvedSmallCellCount,
    maximumOverlap: report.neighborhoods.maximumOverlapCount,
    conservationError: report.manufacturedCase.redistributionRelativeMassError,
    peakRatio: report.manufacturedCase.redistributionPeakRatio,
    minimumMs: Math.min(...elapsed),
    medianMs: percentile(elapsed, 0.5),
    p95Ms: percentile(elapsed, 0.95),
    maximumMs: Math.max(...elapsed),
  });
}

const payload = {
  schemaVersion: 1,
  benchmark: 'small-cell-weighted-state-redistribution-synthetic-aperture-field',
  repeats,
  note: 'Mesure CPU/Node uniquement ; ni Worker navigateur, ni solveur GPU actif.',
  rows: rows.map((row) => ({
    ...row,
    conservationError: Number(row.conservationError.toExponential(6)),
    peakRatio: Number(row.peakRatio.toFixed(6)),
    minimumMs: Number(row.minimumMs.toFixed(3)),
    medianMs: Number(row.medianMs.toFixed(3)),
    p95Ms: Number(row.p95Ms.toFixed(3)),
    maximumMs: Number(row.maximumMs.toFixed(3)),
  })),
};

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(payload, null, 2));
} else {
  console.log(`[small-cell:benchmark] ${repeats} répétition(s), champ d’apertures synthétique déterministe.`);
  console.table(rows.map((row) => ({
    Profil: row.profile,
    Grille: row.grid,
    Cellules: row.cells,
    Petites: row.smallCells,
    Résolues: row.resolved,
    'Overlap max': row.maximumOverlap,
    'Erreur masse': row.conservationError.toExponential(2),
    'Pic ratio': row.peakRatio.toFixed(3),
    'Médiane ms': row.medianMs.toFixed(2),
    'P95 ms': row.p95Ms.toFixed(2),
  })));
  console.log(`[small-cell:benchmark] ${payload.note}`);
}

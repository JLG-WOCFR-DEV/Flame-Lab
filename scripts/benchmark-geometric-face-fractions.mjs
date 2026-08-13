#!/usr/bin/env node
import {
  buildGeometricFaceFractionField,
} from '../src/volume/geometricFaceFractions.ts';

function cubeTriangles(minimum, maximum) {
  const [x0, y0, z0] = minimum;
  const [x1, y1, z1] = maximum;
  const vertices = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ];
  const faces = [
    [0, 2, 1], [0, 3, 2],
    [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4],
    [3, 7, 6], [3, 6, 2],
    [0, 4, 7], [0, 7, 3],
    [1, 2, 6], [1, 6, 5],
  ];
  return new Float32Array(faces.flatMap((face) => face.flatMap((index) => vertices[index])));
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
const repeats = Math.max(1, Math.min(10, Number.parseInt(process.env.REPEATS ?? '3', 10) || 3));
const triangles = cubeTriangles([-1.13, -0.91, -1.07], [1.09, 1.17, 1.03]);
const worldMinimum = [-2, -2, -2];
const worldMaximum = [2, 2, 2];

const rows = [];
for (const [profile, dimensions] of profiles) {
  const elapsed = [];
  let last = null;
  for (let iteration = 0; iteration < repeats; iteration += 1) {
    const started = performance.now();
    last = buildGeometricFaceFractionField({
      triangles,
      dimensions,
      worldMinimum,
      worldMaximum,
      maximumTrianglePlaneTests: 25_000_000,
    });
    elapsed.push(performance.now() - started);
  }
  rows.push({
    profile,
    grid: dimensions.join('×'),
    faces: last.metrics.totalFaceCount,
    partialFaces: last.metrics.partiallyOpenFaceCount,
    loops: last.metrics.closedLoopCount,
    openChains: last.metrics.openChainComponentCount,
    minimumMs: Math.min(...elapsed),
    medianMs: percentile(elapsed, 0.5),
    p95Ms: percentile(elapsed, 0.95),
    maximumMs: Math.max(...elapsed),
  });
}

const payload = {
  schemaVersion: 1,
  benchmark: 'geometric-face-fractions-shifted-cube',
  repeats,
  triangleCount: triangles.length / 9,
  worldMinimum,
  worldMaximum,
  note: 'Mesure CPU/Node uniquement ; ni Worker navigateur, ni GPU.',
  rows: rows.map((row) => ({
    ...row,
    minimumMs: Number(row.minimumMs.toFixed(3)),
    medianMs: Number(row.medianMs.toFixed(3)),
    p95Ms: Number(row.p95Ms.toFixed(3)),
    maximumMs: Number(row.maximumMs.toFixed(3)),
  })),
};

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(payload, null, 2));
} else {
  console.log(`[geometric-faces:benchmark] ${repeats} répétition(s), cube décalé à 12 triangles.`);
  console.table(rows.map((row) => ({
    Profil: row.profile,
    Grille: row.grid,
    Faces: row.faces,
    Partielles: row.partialFaces,
    Boucles: row.loops,
    'Chaînes ouvertes': row.openChains,
    'Min ms': row.minimumMs.toFixed(2),
    'Médiane ms': row.medianMs.toFixed(2),
    'P95 ms': row.p95Ms.toFixed(2),
    'Max ms': row.maximumMs.toFixed(2),
  })));
  console.log(`[geometric-faces:benchmark] ${payload.note}`);
}

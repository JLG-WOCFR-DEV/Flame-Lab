#!/usr/bin/env node

import { performance } from 'node:perf_hooks';
import { voxelizeTriangleSoup } from '../src/volume/solidVoxelizer.ts';
import { VOLUME_QUALITY_PROFILES } from '../src/volume/quality.ts';

function cubeTriangles(minimum = 3, maximum = 9) {
  const vertices = {
    '000': [minimum, minimum, minimum],
    '001': [minimum, minimum, maximum],
    '010': [minimum, maximum, minimum],
    '011': [minimum, maximum, maximum],
    '100': [maximum, minimum, minimum],
    '101': [maximum, minimum, maximum],
    '110': [maximum, maximum, minimum],
    '111': [maximum, maximum, maximum],
  };
  const quad = (a, b, c, d) => [
    [vertices[a], vertices[b], vertices[c]],
    [vertices[a], vertices[c], vertices[d]],
  ];
  return Float32Array.from([
    ...quad('000', '100', '110', '010'),
    ...quad('001', '011', '111', '101'),
    ...quad('000', '001', '101', '100'),
    ...quad('010', '110', '111', '011'),
    ...quad('000', '010', '011', '001'),
    ...quad('100', '101', '111', '110'),
  ].flat(2));
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

const repetitions = Math.max(1, Math.min(20, Number.parseInt(process.env.FLAME_SOLID_BENCH_RUNS ?? '3', 10) || 3));
const triangles = cubeTriangles();
const worldMinimum = [0, 0, 0];
const worldMaximum = [12, 12, 24];
const results = [];

for (const [key, profile] of Object.entries(VOLUME_QUALITY_PROFILES)) {
  const samples = [];
  let lastResult = null;
  for (let iteration = 0; iteration < repetitions; iteration += 1) {
    const startedAt = performance.now();
    lastResult = voxelizeTriangleSoup({
      triangles,
      dimensions: profile.collisionGrid,
      worldMinimum,
      worldMaximum,
      fillMode: 'closed',
      shellThickness: 0,
      distanceBand: 12,
      maxCandidateTests: 80_000_000,
    });
    samples.push(performance.now() - startedAt);
  }
  results.push({
    profile: key,
    label: profile.label,
    collisionGrid: profile.collisionGrid,
    repetitions,
    minimumMilliseconds: Math.min(...samples),
    medianMilliseconds: median(samples),
    maximumMilliseconds: Math.max(...samples),
    triangleCount: lastResult.metrics.triangleCount,
    candidateTests: lastResult.metrics.candidateTests,
    solidVoxelCount: lastResult.metrics.solidVoxelCount,
    normalVoxelCount: lastResult.metrics.normalVoxelCount,
    distanceMethod: lastResult.metrics.distanceMethod,
  });
}

const payload = {
  generatedAt: new Date().toISOString(),
  environment: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
  },
  scene: 'axis-aligned closed cube, 12 triangles, world domain 12×12×24',
  caveat: 'CPU/Node diagnostic only; it is not a browser Worker or GPU performance claim.',
  results,
};

if (process.argv.includes('--json')) {
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
} else {
  console.log('[solid:benchmark] CPU/Node diagnostic — not a browser/GPU claim');
  for (const result of results) {
    console.log(
      `${result.label.padEnd(12)} ${result.collisionGrid.join('×').padEnd(12)} `
      + `median ${result.medianMilliseconds.toFixed(1).padStart(7)} ms `
      + `(min ${result.minimumMilliseconds.toFixed(1)}, max ${result.maximumMilliseconds.toFixed(1)})`,
    );
  }
}

// Inputs and expected values from the shipped TS kernels' independent CPU mirrors.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { PRESETS } from '../../src/core/presets.ts';
import {
  DEFAULT_COMBUSTION,
  deficitAfterStep,
  reactCell,
  transportDeficitConservative,
} from '../../src/core/sim/combustion.ts';
import { fuelBrushWeight, fuelProfileNoise } from '../../src/core/sim/emitters.ts';
import { createGridSpec } from '../../src/core/sim/gridSpec.ts';
import {
  planMultigridLevels,
  createCpuHierarchy,
  boundaryGhostVelocity,
  clampBoundaryVelocity,
  vCycleCpu,
} from '../../src/core/sim/multigrid.ts';
import { windAtTime } from '../../src/core/sim/windGust.ts';

const assets = new URL('../../crates/flame-core/assets/', import.meta.url);
const fixture = new URL('native-solver-vectors.json', assets);
// Inputs, velocities and curl magnitudes are exactly representable in RGBA16F.
const dt = 1 / 60,
  dims = [6, 4, 2],
  h = 1 / 16,
  count = dims.reduce((a, b) => a * b);
const velocity = [],
  deficit = [],
  curl = [],
  fluid = [];
const index = (x, y, z) => x + dims[0] * (y + dims[1] * z);
const at = (c, a, dir) =>
  index(...c.map((v, k) => Math.min(dims[k] - 1, Math.max(0, v + (k === a ? dir : 0)))));
for (let i = 0; i < count; i++) {
  const x = i % dims[0],
    y = Math.floor(i / dims[0]) % dims[1];
  velocity.push([(2 - y) / 4, (x - 2) / 4, 0.125]);
  deficit.push([1, 0.5, 0.25, 0.875, 0, 1][x]);
  fluid.push(i === 11 ? 0 : 1);
}
for (let i = 0; i < count; i++) {
  const c = [i % dims[0], Math.floor(i / dims[0]) % dims[1], Math.floor(i / (dims[0] * dims[1]))];
  const diff = (a, k) => (velocity[at(c, a, 1)][k] - velocity[at(c, a, -1)][k]) / (2 * h);
  curl.push(Math.hypot(diff(1, 2) - diff(2, 1), diff(2, 0) - diff(0, 2), diff(0, 1) - diff(1, 0)));
}
const cell = { fuel: 1, heat: 1, soot: 0.25, reaction: 0 };
const combustion = { ...DEFAULT_COMBUSTION, oxygenDemand: 4, oxygenMix: 12, sootFormation: 3 };
const fields = [0, 1].map((open) => {
  const flags = { topOpen: open, sidesOpen: open };
  return deficit.map((_, i) => {
    const c = [i % dims[0], Math.floor(i / dims[0]) % dims[1], Math.floor(i / (dims[0] * dims[1]))];
    const d = transportDeficitConservative(
      deficit,
      velocity.flat(),
      curl,
      fluid,
      dims,
      c,
      dt,
      h,
      combustion.oxygenMix,
      flags,
    );
    const reacted = reactCell(cell, combustion, dt, d);
    return {
      d,
      scalars: Object.values(reacted).map((v) => fluid[i] * v),
      after: deficitAfterStep(d, reacted.reaction, combustion.oxygenDemand, dt, fluid[i]),
    };
  });
});
const base = [0.1, -0.25, 0.5],
  gust = {
    peak: [1.5, 2, -1],
    frequency: 72,
    spread: 75,
    variation: 70,
    durationVariation: 90,
    gapVariation: 55,
  };
const wind = [0, 0.25, 1.5, 2, 9.3, 1240.125].map((time) => ({ time, value: windAtTime(base, gust, time) }));
const brasier = PRESETS.find((p) => p.id === 'brasier'),
  brush = brasier.brushes.find((b) => b.id === 'nappe');
const profiles = {
  brasier: {
    nappe: [brush.fuelEdgeNoise, brush.fuelFalloff, 1 + brush.fuelFalloff * brush.fuelFalloffCompensation],
  },
};
const noise = readFileSync(new URL('noise.rgba8', assets));
const sources = [0, 0.25, 0.34, 0.41, 0.45, 0.49].map((x) => {
  const p = [x, 0.02, -0.1],
    n = fuelProfileNoise(noise, 64, p);
  return { p, noise: n, weight: fuelBrushWeight(brush, p, n) * profiles.brasier.nappe[2] };
});
const grid = createGridSpec('M', 1.8 * 1.5, [1, 2, 1], [-0.25, 1, 0.5]);
// A constant incoming velocity isolates the closed-face divergence, V-cycle and projection.
const incoming = [0.25, -0.5, 0.125],
  flags = { topOpen: 0, sidesOpen: 0 };
const hierarchy = createCpuHierarchy(dims),
  fine = hierarchy[0];
function coord(i) {
  return [i % dims[0], Math.floor(i / dims[0]) % dims[1], Math.floor(i / (dims[0] * dims[1]))];
}
for (let i = 0; i < count; i++) {
  const c = coord(i);
  for (let a = 0; a < 3; a++) {
    const side = (dir) =>
      c[a] + dir < 0 || c[a] + dir >= dims[a]
        ? boundaryGhostVelocity(incoming[a], a, dir, flags)
        : incoming[a];
    fine.rhs[i] += (side(1) - side(-1)) / (2 * h);
  }
}
vCycleCpu(hierarchy, h, flags);
const pressure = {
  incoming,
  rhs: [...fine.rhs],
  solution: [...fine.a],
  projected: Array.from(fine.a, (_, i) => {
    const c = coord(i);
    const v = incoming.map((u, a) => u - (fine.a[at(c, a, 1)] - fine.a[at(c, a, -1)]) / (2 * h));
    return clampBoundaryVelocity(v, c, dims, flags);
  }),
};
const vectors = {
  dims,
  h,
  velocity,
  deficit,
  fluid,
  cell,
  combustion,
  fields,
  pressure,
  base,
  gust,
  wind,
  sources,
  grid,
  levels: planMultigridLevels(grid.dims).map((l) => l.dims),
};
if (process.argv.includes('--write')) writeFileSync(fixture, JSON.stringify(vectors) + '\n');
else assert.deepEqual(JSON.parse(readFileSync(fixture)), vectors);
assert.deepEqual(JSON.parse(readFileSync(new URL('native-fuel-profiles.json', assets))), profiles);
assert.ok(sources.some((s) => s.weight > 0 && s.weight < 1));
assert.ok(fields[1].some((v, i) => v.d < fields[0][i].d));

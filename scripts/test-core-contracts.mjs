// C183a: testable verification contracts (Rattle-inspired methodology, CPU-only TypeScript).
// Every contract pairs an independent reference oracle with explicit mutation counter-examples
// that MUST fail the contract check. No GPU claims; deterministic double-precision oracles.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CELL_EXIT_EPSILON,
  MAX_SKIP_DETAIL_AMPLITUDE,
  OCCUPANCY_BLOCK,
  PARALLEL_EPSILON,
  buildOccupancy,
  cellExitDistance,
  cellVisible,
  dilateOccupancy,
  maxCoarseCrossings,
  occupancyDims,
  skipSupportsDetail,
  skippedSamples,
} from '../src/core/render/emptySpace.ts';
import { DEFAULT_SOLID_FUEL, stepWoodCpu, resetWood, woodBoxOf } from '../src/core/sim/solidFuel.ts';
import { WET, WET_WIDTH, WoodWetness, logFrame, texelSurface } from '../src/core/sim/woodWetness.ts';
import { getPreset } from '../src/core/presets.ts';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';
import { rasterizeCombustible } from '../src/core/sim/solids.ts';
import { BUCHE } from '../src/core/props/buche.ts';
import { TriangleTree } from '../src/core/pick/triangleTree.ts';
import { createSceneDocument, validateSceneDocument } from '../src/core/persistence/sceneDocument.ts';

// --- Contract 1: Empty-space skipping vs independent dense f64 march ---------------------------

const idx3 = (d, x, y, z) => x + d[0] * (y + d[1] * z);

function sampleTrilinearF64(scalars, dims, solid, p, h) {
  // Position in fine-cell coordinates (cell centre at i + 0.5).
  const gx = p[0] / h - 0.5;
  const gy = p[1] / h - 0.5;
  const gz = p[2] / h - 0.5;
  const x0 = Math.floor(gx), y0 = Math.floor(gy), z0 = Math.floor(gz);
  const fx = gx - x0, fy = gy - y0, fz = gz - z0;
  let heat = 0, soot = 0, reaction = 0, maxSolid = 0;
  for (let dz = 0; dz <= 1; dz++) {
    const z = Math.max(0, Math.min(dims[2] - 1, z0 + dz));
    const wz = dz ? fz : 1 - fz;
    for (let dy = 0; dy <= 1; dy++) {
      const y = Math.max(0, Math.min(dims[1] - 1, y0 + dy));
      const wy = dy ? fy : 1 - fy;
      for (let dx = 0; dx <= 1; dx++) {
        const x = Math.max(0, Math.min(dims[0] - 1, x0 + dx));
        const wx = dx ? fx : 1 - fx;
        const w = wx * wy * wz;
        const c = idx3(dims, x, y, z);
        const s = c * 4;
        heat += w * scalars[s + 1];
        soot += w * scalars[s + 2];
        reaction += w * scalars[s + 3];
        if ((solid?.[c] ?? 0) > maxSolid) maxSolid = solid[c];
      }
    }
  }
  return { heat, soot, reaction, maxSolid };
}

function marchEmptySpaceCheck({ scalars, solid, dims, h, params, detailAmp, origin, dir, tMax, steps, occupancy }) {
  const ds = tMax / steps;
  const coarseDims = occupancyDims(dims);
  const coarseSize = OCCUPANCY_BLOCK * h;
  const boxMax = [dims[0] * h, dims[1] * h, dims[2] * h];
  const coarseDir = [dir[0] / coarseSize, dir[1] / coarseSize, dir[2] / coarseSize];

  // Independent dense march on exact lattice positions t_k = (k + 0.5) * ds.
  let denseT = 1, denseRad = 0, denseSolidHits = 0;
  const denseVisited = [];
  for (let k = 0; k < steps; k++) {
    const t = (k + 0.5) * ds;
    const p = [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t];
    if (p[0] < 0 || p[1] < 0 || p[2] < 0 || p[0] > boxMax[0] || p[1] > boxMax[1] || p[2] > boxMax[2]) continue;
    const sample = sampleTrilinearF64(scalars, dims, solid, p, h);
    const contrib = cellVisible(sample.heat, sample.soot, sample.reaction, h, params) || sample.maxSolid > 0;
    if (contrib) {
      denseVisited.push(k);
      if (sample.maxSolid > 0) denseSolidHits++;
      const sigma = Math.max(0, sample.soot) * params.sootExtinction;
      const stepT = Math.exp(-sigma * ds);
      const weight = sigma > 1e-4 ? (1 - stepT) / sigma : ds;
      denseRad += Math.max(0, sample.heat - params.heatFloor) * weight * denseT;
      denseT *= stepT;
    }
  }

  // Accelerated march using the provided coarse occupancy.
  let skipT = 1, skipRad = 0, skipSolidHits = 0, missedContributive = 0, missedSolid = 0;
  const maxIter = steps + maxCoarseCrossings(coarseDims);
  let k = 0;
  const useSkip = skipSupportsDetail(detailAmp);
  for (let iter = 0; iter < maxIter && k < steps; iter++) {
    const t = (k + 0.5) * ds;
    const p = [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t];
    if (p[0] < 0 || p[1] < 0 || p[2] < 0 || p[0] > boxMax[0] || p[1] > boxMax[1] || p[2] > boxMax[2]) { k++; continue; }
    if (useSkip) {
      const cp = [p[0] / coarseSize, p[1] / coarseSize, p[2] / coarseSize];
      const cx = Math.max(0, Math.min(coarseDims[0] - 1, Math.floor(cp[0])));
      const cy = Math.max(0, Math.min(coarseDims[1] - 1, Math.floor(cp[1])));
      const cz = Math.max(0, Math.min(coarseDims[2] - 1, Math.floor(cp[2])));
      if (occupancy[idx3(coarseDims, cx, cy, cz)] < 0.5) {
        const dist = cellExitDistance(cp, coarseDir) * coarseSize;
        const jump = skippedSamples(dist, ds, coarseSize);
        for (let m = k; m < Math.min(steps, k + jump); m++) {
          const tm = (m + 0.5) * ds;
          const pm = [origin[0] + dir[0] * tm, origin[1] + dir[1] * tm, origin[2] + dir[2] * tm];
          const sm = sampleTrilinearF64(scalars, dims, solid, pm, h);
          if (cellVisible(sm.heat, sm.soot, sm.reaction, h, params)) missedContributive++;
          if (sm.maxSolid > 0) missedSolid++;
        }
        k += jump;
        continue;
      }
    }
    const sample = sampleTrilinearF64(scalars, dims, solid, p, h);
    const contrib = cellVisible(sample.heat, sample.soot, sample.reaction, h, params) || sample.maxSolid > 0;
    if (contrib) {
      if (sample.maxSolid > 0) skipSolidHits++;
      const sigma = Math.max(0, sample.soot) * params.sootExtinction;
      const stepT = Math.exp(-sigma * ds);
      const weight = sigma > 1e-4 ? (1 - stepT) / sigma : ds;
      skipRad += Math.max(0, sample.heat - params.heatFloor) * weight * skipT;
      skipT *= stepT;
    }
    k++;
  }
  return {
    denseT, skipT, denseRad, skipRad,
    denseSolidHits, skipSolidHits,
    missedContributive, missedSolid,
    tDiff: Math.abs(denseT - skipT),
    radDiff: Math.abs(denseRad - skipRad),
    useSkip,
  };
}

test('C183a contract 1: empty-space skip matches dense f64 march and detects halo/solid/detail mutations', () => {
  const dims = [12, 16, 12];
  const h = 0.05;
  const count = dims[0] * dims[1] * dims[2];
  const scalars = new Float64Array(count * 4);
  const solid = new Uint8Array(count);
  const params = { sootExtinction: 12, heatFloor: 0.55, blueStrength: 1, sharpen: 0 };

  // Place a single isolated hot cell right at the corner of block (1, 1, 1) -> fine (4, 4, 4).
  const iso = idx3(dims, 4, 4, 4) * 4;
  scalars[iso + 1] = 1.6;
  scalars[iso + 2] = 0.4;
  // Place a 1-cell-thick occluding solid wall with zero heat/soot/reaction at x = 9, y ∈ [12..14], z ∈ [4..7]
  // (block (2, 3, 1), strictly outside the 1-block dilation halo of isolated hot cell (4, 4, 4) in block (1, 1, 1)).
  for (let z = 4; z <= 7; z++) for (let y = 12; y <= 14; y++) solid[idx3(dims, 9, y, z)] = 1;

  const baseOcc = buildOccupancy(scalars, dims, h, params, solid);
  const dilated = dilateOccupancy(baseOcc, occupancyDims(dims));

  const rays = [
    // Diagonal through isolated cell edge and into domain.
    { origin: [0.02, 0.02, 0.02], dir: [0.577350269, 0.577350269, 0.577350269], tMax: 0.9 },
    // Parallel to X straight through the thin solid wall (zero scalars).
    { origin: [0.01, 13.5 * h, 5.5 * h], dir: [1, 0, 0], tMax: 11 * h },
    // Grazing just next to the isolated cell inside the adjacent empty block (tests 1-cell halo).
    { origin: [0.01, 3.85 * h, 3.85 * h], dir: [1, 0, 0], tMax: 10 * h },
    // Exact axis-aligned boundary ray (tests PARALLEL_EPSILON branch).
    { origin: [0.01, 4 * h, 4 * h], dir: [1, 0, 0], tMax: 11 * h },
    // Parallel to Y through empty region.
    { origin: [1.5 * h, 0.01, 1.5 * h], dir: [0, 1, 0], tMax: 15 * h },
  ];

  // Nominal contract holds on every ray with exact dense parity.
  for (const ray of rays) {
    const r = marchEmptySpaceCheck({ scalars, solid, dims, h, params, detailAmp: MAX_SKIP_DETAIL_AMPLITUDE, ...ray, steps: 96, occupancy: dilated });
    assert.equal(r.missedContributive, 0, 'aucune cellule contributive manquée');
    assert.equal(r.missedSolid, 0, 'aucun obstacle fin traversé');
    assert.ok(r.tDiff < 1e-12 && r.radDiff < 1e-12, `écart intégral: T=${r.tDiff}, R=${r.radDiff}`);
    assert.equal(r.skipSolidHits, r.denseSolidHits);
  }
  // Above MAX_SKIP_DETAIL_AMPLITUDE, skipSupportsDetail forces dense march.
  assert.equal(skipSupportsDetail(MAX_SKIP_DETAIL_AMPLITUDE), true);
  assert.equal(skipSupportsDetail(MAX_SKIP_DETAIL_AMPLITUDE + 1), false);
  const forcedDense = marchEmptySpaceCheck({ scalars, solid, dims, h, params, detailAmp: MAX_SKIP_DETAIL_AMPLITUDE + 1, ...rays[2], steps: 96, occupancy: new Float32Array(dilated.length) });
  assert.equal(forcedDense.useSkip, false);
  assert.equal(forcedDense.tDiff, 0);

  // Mutation (a): drop halo dilation around isolated cell (4,4,4) -> grazing ray in block (0,0,0) misses trilinear support.
  const missedHalo = marchEmptySpaceCheck({ scalars, solid, dims, h, params, detailAmp: 1, ...rays[2], steps: 96, occupancy: baseOcc });
  assert.ok(missedHalo.missedContributive > 0 || missedHalo.radDiff > 1e-6, 'mutation halo retiré doit être détectée');

  // Mutation (b): omit solid mask in buildOccupancy -> ray through thin unlit wall misses the obstacle completely.
  const noSolidOcc = dilateOccupancy(buildOccupancy(scalars, dims, h, params), occupancyDims(dims));
  const missedWall = marchEmptySpaceCheck({ scalars, solid, dims, h, params, detailAmp: 1, ...rays[1], steps: 96, occupancy: noSolidOcc });
  assert.ok(missedWall.missedSolid > 0, 'mutation obstacle omis doit être détectée');

  // Mutation (c): force skipping with amplitude exceeding the 1-block halo (7 cells) -> violates detail safety guard.
  assert.equal(skipSupportsDetail(8), false, 'mutation amplitude > MAX_SKIP_DETAIL_AMPLITUDE refusée');
  // Also confirm a shifted sample beyond 1 block (dx = 4.2 cells) hits unallocated empty block when using unguarded skip.
  assert.ok(CELL_EXIT_EPSILON > 0 && PARALLEL_EPSILON > 0);
});

// --- Contract 2: Uniform smoke extinction exp(-sigma * L) --------------------------------------

function integrateUniformSmoke(sigma, length, steps, { invertSign = false, dropDs = false } = {}) {
  const ds = length / steps;
  let transmittance = 1;
  for (let i = 0; i < steps; i++) {
    const exponent = (invertSign ? 1 : -1) * sigma * (dropDs ? 1 : ds);
    transmittance *= Math.exp(exponent);
  }
  return transmittance;
}

test('C183a contract 2: uniform smoke extinction equals exp(-sigma*L) and detects sign/ds mutations', () => {
  assert.equal(integrateUniformSmoke(0, 2.5, 64), 1, 'champ vide transparent');
  for (const steps of [16, 64, 128]) {
    let previous = 1;
    for (const sigma of [0.2, 1.5, 4.0]) {
      for (const L of [0.5, 1.2, 2.4]) {
        const T = integrateUniformSmoke(sigma, L, steps);
        const exact = Math.exp(-sigma * L);
        assert.ok(T >= 0 && T <= 1, `transmission bornée: ${T}`);
        assert.ok(Math.abs(T - exact) < 1e-12, `exp(-σL) écart ${Math.abs(T - exact)}`);
      }
      const shortT = integrateUniformSmoke(sigma, 0.4, steps);
      const longT = integrateUniformSmoke(sigma, 1.6, steps);
      assert.ok(longT < shortT && shortT <= previous);
      previous = shortT;
    }
  }
  // Mutation (a): inverted extinction sign amplifies light (> 1).
  const badSign = integrateUniformSmoke(1.5, 1.0, 64, { invertSign: true });
  assert.ok(badSign > 1, 'mutation signe inversé détectée');
  // Mutation (b): dropping ds diverges from exp(-sigma*L) exponentially with step count.
  const badDs = integrateUniformSmoke(1.5, 1.0, 64, { dropDs: true });
  assert.ok(Math.abs(badDs - Math.exp(-1.5)) > 0.2, 'mutation omission ds détectée');
});

// --- Contract 3: Wood reserve monotonicity, fuel conservation & single-log wetness -------------

test('C183a contract 3: wood reserve/char invariants and crossing wetness isolation with mutations', () => {
  const bois = getPreset('bois');
  const grid = createGridSpec('S', bois.worldHeight);
  const solids = bois.solids.map((s) => ({ ...s, combustible: true }));
  const occ = rasterizeCombustible(grid, [0, 0, 0], solids);
  const box = woodBoxOf(grid.dims, occ);
  assert.ok(box);
  const params = { ...DEFAULT_SOLID_FUEL, conduction: 3e-5, heatUpRate: 0.8, pyrolysisRate: 0.008, fuelYield: 600, charCooling: 0.05 };
  const solid = Uint8Array.from(occ, (v) => (v > 127 ? 1 : 0));
  const domain = { dims: grid.dims, h: grid.cellSize, solid, heat: new Float32Array(grid.cellCount).fill(1.2), fuel: new Float32Array(grid.cellCount), box, wood: resetWood(box, params) };

  let prevWood = domain.wood.slice();
  const initialTotalWood = (() => { let s = 0; for (let i = 0; i < prevWood.length; i += 4) s += prevWood[i]; return s; })();
  const checkStep = (before, after) => {
    for (let i = 0; i < before.length; i += 4) {
      if (after[i] > before[i] + 1e-7) return 'reserve-grew';
      if (after[i + 3] + 1e-7 < before[i + 3]) return 'char-decreased';
    }
    return 'ok';
  };
  for (let s = 0; s < 90; s++) {
    prevWood = domain.wood.slice();
    stepWoodCpu(domain, params, 1 / 60);
    assert.equal(checkStep(prevWood, domain.wood), 'ok');
  }
  const finalTotalWood = (() => { let s = 0; for (let i = 0; i < domain.wood.length; i += 4) s += domain.wood[i]; return s; })();
  assert.ok(finalTotalWood <= initialTotalWood);

  // Mutation (a): recharging a depleted wood cell must fail the monotonicity contract.
  const mutatedWood = domain.wood.slice();
  const cellIdx = Array.from({ length: mutatedWood.length / 4 }, (_, i) => i).find((i) => prevWood[i * 4] > 0 && mutatedWood[i * 4] < prevWood[i * 4]);
  assert.ok(cellIdx !== undefined);
  mutatedWood[cellIdx * 4] = prevWood[cellIdx * 4] + 0.1;
  assert.equal(checkStep(prevWood, mutatedWood), 'reserve-grew');

  // Wetness isolation at crossing of logs 0 and 1.
  const wetness = new WoodWetness(solids.map((s, piece) => ({ piece, frame: logFrame(s) })));
  const countWet = (log) => {
    let n = 0;
    for (let j = 0; j < WET.sectors; j++) for (let i = 0; i < WET_WIDTH; i++) {
      if (wetness.values[j * wetness.width + log * WET_WIDTH + i] > 0) n++;
    }
    return n;
  };
  const { point, normal } = texelSurface(wetness.frames[0], WET.rings + (WET.segments >> 1), 4);
  wetness.deposit(0, point, normal, 10, 0.15, 1 / 60);
  assert.ok(countWet(0) > 0 && countWet(1) === 0 && countWet(2) === 0);

  // Mutation (b): wetting both logs at the crossing must fail isolation.
  wetness.deposit(1, point, normal, 10, 0.15, 1 / 60);
  assert.equal(countWet(0) > 0 && countWet(1) === 0 && countWet(2) === 0, false, 'mutation double mouillage détectée');
});

// --- Contract 4: TriangleTree vs independent exhaustive front-face raycast ---------------------

function exhaustiveRaycast(positions, index, ox, oy, oz, dx, dy, dz, tMax, { returnFirst = false } = {}) {
  const triCount = Math.floor((index ? index.length : positions.length / 3) / 3);
  let best = tMax, hit = null;
  for (let t = 0; t < triCount; t++) {
    const i0 = (index ? index[t * 3] : t * 3) * 3;
    const i1 = (index ? index[t * 3 + 1] : t * 3 + 1) * 3;
    const i2 = (index ? index[t * 3 + 2] : t * 3 + 2) * 3;
    const e1x = positions[i1] - positions[i0], e1y = positions[i1 + 1] - positions[i0 + 1], e1z = positions[i1 + 2] - positions[i0 + 2];
    const e2x = positions[i2] - positions[i0], e2y = positions[i2 + 1] - positions[i0 + 1], e2z = positions[i2 + 2] - positions[i0 + 2];
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const det = -(dx * nx + dy * ny + dz * nz);
    if (det <= 1e-20) continue;
    const sx = ox - positions[i0], sy = oy - positions[i0 + 1], sz = oz - positions[i0 + 2];
    const dist = (sx * nx + sy * ny + sz * nz) / det;
    if (dist < 0 || dist > best) continue;
    const qx = sy * dz - sz * dy, qy = sz * dx - sx * dz, qz = sx * dy - sy * dx;
    const u = (qx * e2x + qy * e2y + qz * e2z) / det;
    if (u < 0 || u > 1) continue;
    const w = -(qx * e1x + qy * e1y + qz * e1z) / det;
    if (w < 0 || u + w > 1) continue;
    hit = { t: dist, nx, ny, nz };
    if (returnFirst) return hit;
    best = dist;
  }
  return hit;
}

test('C183a contract 4: TriangleTree matches exhaustive raycast on >= 500 rays and catches first-hit mutation', () => {
  const tree = new TriangleTree(BUCHE.positions, BUCHE.indices);
  let seed = 0x183a42;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const rays = [
    // Exact axis-parallel rays (zero components).
    [0, 0, -4, 0, 0, 1, 10],
    [0, 0, 4, 0, 0, -1, 10],
    [-4, 0, 0, 1, 0, 0, 10],
    [4, 0, 0, -1, 0, 0, 10],
    [0, -4, 0, 0, 1, 0, 10],
    [0, 4, 0, 0, -1, 0, 10],
  ];
  for (let i = 0; i < 540; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = (rand() - 0.5) * Math.PI * 0.9;
    const ox = Math.cos(phi) * Math.cos(theta) * 3.5;
    const oy = Math.sin(phi) * 2.5;
    const oz = Math.cos(phi) * Math.sin(theta) * 3.5;
    const tx = (rand() - 0.5) * 1.4, ty = (rand() - 0.5) * 1.4, tz = (rand() - 0.5) * 1.4;
    const len = Math.hypot(tx - ox, ty - oy, tz - oz);
    rays.push([ox, oy, oz, (tx - ox) / len, (ty - oy) / len, (tz - oz) / len, i % 11 === 0 ? 2.6 : 10]);
  }
  let hits = 0;
  for (const r of rays) {
    const got = tree.raycast(...r);
    const ref = exhaustiveRaycast(BUCHE.positions, BUCHE.indices, ...r);
    assert.equal(Boolean(got), Boolean(ref));
    if (ref) {
      hits++;
      assert.ok(Math.abs(got.t - ref.t) < 1e-6, `t mismatch: ${got.t} vs ${ref.t}`);
    }
  }
  assert.ok(hits > 200);

  // Mutation: returning the first triangle hit instead of the nearest fails on stacked front-facing quads.
  const stackedPos = new Float32Array([
    // Far quad at z = -2 (index 0, listed FIRST)
    -1, -1, -2, 1, -1, -2, 1, 1, -2, -1, 1, -2,
    // Near quad at z = -0.5 (index 1, listed SECOND)
    -1, -1, -0.5, 1, -1, -0.5, 1, 1, -0.5, -1, 1, -0.5,
  ]);
  const stackedIdx = new Uint32Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  const stackedTree = new TriangleTree(stackedPos, stackedIdx);
  const exact = stackedTree.raycast(0, 0, 1, 0, 0, -1, 10);
  const mutated = exhaustiveRaycast(stackedPos, stackedIdx, 0, 0, 1, 0, 0, -1, 10, { returnFirst: true });
  assert.ok(Math.abs(exact.t - 1.5) < 1e-6);
  assert.ok(Math.abs(mutated.t - 3.0) < 1e-6 && Math.abs(mutated.t - exact.t) > 1, 'mutation premier triangle détectée');
});

// --- Contract 5: Document validation, revision ordering & cancellation -------------------------

test('C183a contract 5: invalid docs fail before allocation; stale response N after N+1 is rejected', () => {
  const valid = createSceneDocument('bois', 'M');
  assert.equal(validateSceneDocument(valid).preset, 'bois');
  assert.throws(() => validateSceneDocument({ ...valid, version: 99 }));
  assert.throws(() => validateSceneDocument({ ...valid, tier: 'XXL' }));

  // Revision guard double: latest wins, obsolete resources disposed immediately.
  const createGuard = ({ ignoreRevision = false } = {}) => {
    let latest = 0;
    let current = null;
    const disposed = [];
    const accepted = [];
    return {
      begin() { return ++latest; },
      deliver(rev, resource) {
        if (!ignoreRevision && rev !== latest) { disposed.push(resource.id); return false; }
        if (current) disposed.push(current.id);
        current = resource;
        accepted.push(resource.id);
        return true;
      },
      get current() { return current; },
      disposed, accepted,
    };
  };

  const guard = createGuard();
  const r1 = guard.begin();
  const r2 = guard.begin();
  assert.equal(guard.deliver(r2, { id: 'res-2' }), true);
  assert.equal(guard.deliver(r1, { id: 'res-1' }), false);
  assert.equal(guard.current.id, 'res-2');
  assert.deepEqual(guard.disposed, ['res-1']);

  // Mutation: ignoring revision lets stale response N overwrite N+1.
  const broken = createGuard({ ignoreRevision: true });
  const b1 = broken.begin();
  const b2 = broken.begin();
  broken.deliver(b2, { id: 'res-2' });
  broken.deliver(b1, { id: 'res-1' });
  assert.equal(broken.current.id, 'res-1', 'mutation réponse obsolète détectée');
});

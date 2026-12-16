// C171.0: how many simulation cells does a Bois log really get? CPU only, no GPU.
// For each grid size (S, M, L, XL) at the default domain, the three logs are
// rasterised as combustible solids (what C171.1 would do; Bois has none today),
// then measured: cells per log, across the diameter and along the axis, cells
// shared by two logs, surface cells. The two layers read by the log material
// (createLogMaterial: 0.35 and 1.1 cell under the drawn C55 surface) and the
// cells under water impacts aimed from the recipe camera (C170 picker) are
// classified: wood of the same log, wood of another log, or no wood.
// Two section images per size: across log 0 at mid-length and along its axis.
//
// Usage: node scripts/refonte/c171-resolution.mjs [--out artifacts/refonte/C171/resolution]
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import * as THREE from 'three/webgpu';
import { getPreset } from '../../src/core/presets.ts';
import { createGridSpec, GRID_TIERS } from '../../src/core/sim/gridSpec.ts';
import { rasterizeSolids } from '../../src/core/sim/solids.ts';
import { SurfacePicker } from '../../src/core/pick/surfacePick.ts';
import { BUCHE } from '../../src/core/props/buche.ts';

const args = process.argv.slice(2);
const OUT = resolve(args.includes('--out') ? args[args.indexOf('--out') + 1] : 'artifacts/refonte/C171/resolution');
await mkdir(OUT, { recursive: true });

const bois = getPreset('bois');
const logs = bois.solids.map((solid) => ({ ...solid, combustible: true }));
const OUTER = 0.35, INNER = 1.1; // createLogMaterial depths, in cells
const picker = new SurfacePicker(bois.props.map((prop) => ({ solid: prop.solid, model: prop.model })), null, 0);
const meshes = picker.root.children;

const sub = (a, b) => a.map((v, i) => v - b[i]);
const add = (a, b) => a.map((v, i) => v + b[i]);
const scale = (a, s) => a.map((v) => v * s);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const len = (a) => Math.hypot(...a);
const unit = (a) => scale(a, 1 / len(a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** World vertices and normals of every drawn log (C55 model, placed like the studio). */
const surfaces = meshes.map((mesh) => {
  // The picker keeps positions only; the studio draws the model's own normals.
  const { position } = mesh.geometry.attributes;
  const normal = new THREE.Float32BufferAttribute(BUCHE.normals, 3);
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  const points = [], normals = [];
  for (let i = 0; i < position.count; i += 1) {
    p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    n.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize();
    points.push(p.toArray()); normals.push(n.toArray());
  }
  return { points, normals, mesh };
});

/** Water impacts from the recipe camera: a screen grid of rays, first contact on wood. */
const camera = new THREE.PerspectiveCamera(bois.camera.fov, 1440 / 900, 0.01, 20);
camera.position.set(...bois.camera.position);
camera.lookAt(...bois.camera.target);
camera.updateMatrixWorld(true);
const impacts = [];
const ndc = new THREE.Vector3();
for (let y = -1; y <= 1.0001; y += 0.02) for (let x = -1; x <= 1.0001; x += 0.02) {
  ndc.set(x, y, 0.5).unproject(camera);
  const hit = picker.pick(camera.position.toArray(), sub(ndc.toArray(), camera.position.toArray()));
  if (hit && hit.kind === 'bois') impacts.push({ point: hit.point, normal: hit.normal, log: Number(hit.id.slice(6)) });
}

function measure(tier) {
  const grid = createGridSpec(tier, bois.worldHeight);
  const [nx, ny, nz] = grid.dims, h = grid.cellSize;
  const origin = [-grid.worldSize[0] / 2, 0, -grid.worldSize[2] / 2];
  const masks = logs.map((log) => rasterizeSolids(grid, [0, 0, 0], [log]));
  const all = rasterizeSolids(grid, [0, 0, 0], logs);
  const index = (x, y, z) => x + nx * (y + ny * z);
  const cellOf = (p) => sub(p, origin).map((v) => Math.floor(v / h));
  const inside = ([x, y, z]) => x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz;
  const ownerOf = (cell) => {
    if (!inside(cell)) return -1;
    const i = index(...cell);
    let best = -1, value = 127;
    masks.forEach((mask, log) => { if (mask[i] > value) { value = mask[i]; best = log; } });
    return best;
  };
  const perLog = logs.map((log, k) => {
    const mask = masks[k];
    // The C55 model ends at (length + radius) / 2 from the middle (placeCapsuleProp),
    // the capsule at length / 2 + radius: its caps reach past the sawn ends.
    const axisLength = len(sub(log.b, log.a));
    const ends = unit(sub(log.b, log.a));
    let cells = 0, shared = 0, surface = 0, pastCut = 0;
    for (let z = 0; z < nz; z += 1) for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) {
      const i = index(x, y, z);
      if (mask[i] <= 127) continue;
      cells += 1;
      const centre = add(origin, [(x + 0.5) * h, (y + 0.5) * h, (z + 0.5) * h]);
      if (Math.abs(dot(sub(centre, scale(add(log.a, log.b), 0.5)), ends)) > (axisLength + log.radius) / 2) pastCut += 1;
      if (masks.some((other, j) => j !== k && other[i] > 127)) shared += 1;
      const open = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
        .some(([dx, dy, dz]) => !inside([x + dx, y + dy, z + dz]) || all[index(x + dx, y + dy, z + dz)] <= 127);
      if (open) surface += 1;
    }
    // Runs of solid cells through the middle of the log: vertical and along the axis.
    const middle = scale(add(log.a, log.b), 0.5);
    const axis = unit(sub(log.b, log.a));
    const run = (from, direction, reach) => {
      const seen = new Set();
      for (let t = -reach; t <= reach; t += h / 8) {
        const cell = cellOf(add(from, scale(direction, t)));
        if (inside(cell) && mask[index(...cell)] > 127) seen.add(cell.join(','));
      }
      return seen.size;
    };
    const length = len(sub(log.b, log.a)) + 2 * log.radius;
    return {
      cells, surface, shared, pastCut,
      diameterCells: run(middle, [0, 1, 0], log.radius * 1.5),
      lengthCells: run(middle, axis, length),
      diameterInCells: +(2 * log.radius / h).toFixed(1),
      lengthInCells: +(length / h).toFixed(1),
    };
  });
  // Layers read by the material, under each drawn vertex.
  const layers = { outer: { same: 0, other: 0, none: 0 }, inner: { same: 0, other: 0, none: 0 }, bothNone: 0, vertices: 0 };
  surfaces.forEach(({ points, normals }, k) => {
    points.forEach((p, i) => {
      const read = (depth) => ownerOf(cellOf(sub(p, scale(normals[i], h * depth))));
      const o = read(OUTER), n = read(INNER);
      layers.outer[o === k ? 'same' : o < 0 ? 'none' : 'other'] += 1;
      layers.inner[n === k ? 'same' : n < 0 ? 'none' : 'other'] += 1;
      if (o !== k && n !== k) layers.bothNone += 1;
      layers.vertices += 1;
    });
  });
  // Impacts: the cell a dose would reach, half a cell under the hit along its normal.
  const hits = { same: 0, other: 0, none: 0, total: impacts.length };
  for (const { point, normal, log } of impacts) {
    const o = ownerOf(cellOf(sub(point, scale(normal, h * 0.5))));
    hits[o === log ? 'same' : o < 0 ? 'none' : 'other'] += 1;
  }
  // Bark distance from the axis, against the capsule radius of the solid.
  const barkOut = surfaces.map(({ points }, k) => {
    const log = logs[k], axis = unit(sub(log.b, log.a));
    let out = 0;
    for (const p of points) {
      const t = Math.min(Math.max(dot(sub(p, log.a), axis), 0), len(sub(log.b, log.a)));
      out = Math.max(out, len(sub(p, add(log.a, scale(axis, t)))) - log.radius);
    }
    return +(out * 1000).toFixed(1);
  });
  return { tier, dims: grid.dims, cellMm: +(h * 1000).toFixed(2), perLog, layers, hits, barkBeyondSolidMm: barkOut, grid, masks, ownerOf, cellOf, origin };
}

// --- Images ---------------------------------------------------------------------

function png(width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 3 + 1)] = 0;
    rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const COLORS = [[150, 96, 52], [70, 120, 170], [120, 160, 70]];
/**
 * A plane section, `u`/`v` world axes, `size` metres, 2 px per mm: cell owner
 * colours, cell edges, the drawn C55 contour (white), the two read layers
 * (yellow 0.35 cell, red 1.1 cell) and impacts near the plane (cyan).
 */
function section(m, centre, u, v, size, file) {
  const px = 2000, W = Math.round(size * px), H = W;
  const rgb = Buffer.alloc(W * H * 3);
  const h = m.grid.cellSize;
  const normal = cross(u, v);
  const at = (i, j) => add(centre, add(scale(u, (i / px) - size / 2), scale(v, size / 2 - (j / px))));
  for (let j = 0; j < H; j += 1) for (let i = 0; i < W; i += 1) {
    const p = at(i + 0.5, j + 0.5);
    const owner = m.ownerOf(m.cellOf(p));
    const c = owner >= 0 ? COLORS[owner] : [24, 22, 26];
    const q = sub(p, m.origin).map((x) => x / h);
    const edge = q.some((x, axis) => Math.abs(normal[axis]) < 0.99 && Math.abs(x - Math.round(x)) < 0.5 / px / h);
    const o = (j * W + i) * 3;
    rgb[o] = edge ? c[0] * 0.6 : c[0]; rgb[o + 1] = edge ? c[1] * 0.6 : c[1]; rgb[o + 2] = edge ? c[2] * 0.6 : c[2];
  }
  const plot = (p, color, r = 1) => {
    const d = sub(p, centre);
    const i = Math.round((dot(d, u) + size / 2) * px), j = Math.round((size / 2 - dot(d, v)) * px);
    for (let dy = -r; dy <= r; dy += 1) for (let dx = -r; dx <= r; dx += 1) {
      const x = i + dx, y = j + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const o = (y * W + x) * 3; rgb[o] = color[0]; rgb[o + 1] = color[1]; rgb[o + 2] = color[2];
    }
  };
  // Contour: triangle edges crossing the plane, sampled.
  for (const { mesh } of surfaces) {
    const { position } = mesh.geometry.attributes;
    const indexArray = mesh.geometry.index?.array;
    const count = indexArray ? indexArray.length : position.count;
    const vertex = (k) => new THREE.Vector3().fromBufferAttribute(position, indexArray ? indexArray[k] : k).applyMatrix4(mesh.matrixWorld).toArray();
    for (let t = 0; t < count; t += 3) {
      const tri = [vertex(t), vertex(t + 1), vertex(t + 2)];
      const s = tri.map((p) => dot(sub(p, centre), normal));
      const cuts = [];
      for (let e = 0; e < 3; e += 1) {
        const a = tri[e], b = tri[(e + 1) % 3], sa = s[e], sb = s[(e + 1) % 3];
        if ((sa < 0) !== (sb < 0)) cuts.push(add(a, scale(sub(b, a), sa / (sa - sb))));
      }
      if (cuts.length === 2) for (let k = 0; k <= 12; k += 1) plot(add(cuts[0], scale(sub(cuts[1], cuts[0]), k / 12)), [240, 240, 240], 0);
    }
  }
  surfaces.forEach(({ points, normals }) => points.forEach((p, i) => {
    if (Math.abs(dot(sub(p, centre), normal)) > h * 0.5) return;
    plot(sub(p, scale(normals[i], h * OUTER)), [250, 210, 60], 1);
    plot(sub(p, scale(normals[i], h * INNER)), [230, 60, 40], 1);
  }));
  for (const { point } of impacts) if (Math.abs(dot(sub(point, centre), normal)) < h) plot(point, [60, 230, 230], 2);
  return writeFile(join(OUT, file), png(W, H, rgb));
}

// Bark radius of the unit C55 model away from the sawn ends, in log radii.
const bark = [];
for (let i = 0; i < BUCHE.positions.length; i += 3) {
  if (Math.abs(BUCHE.positions[i + 1]) < 0.9) bark.push(Math.hypot(BUCHE.positions[i], BUCHE.positions[i + 2]));
}
bark.sort((a, b) => a - b);
const quantile = (f) => +bark[Math.floor(f * (bark.length - 1))].toFixed(3);
const report = { lot: 'C171.0', date: new Date().toISOString(), recipe: 'bois', depths: { outer: OUTER, inner: INNER }, impactsAimed: impacts.length,
  barkRadius: { p10: quantile(0.1), p50: quantile(0.5), p90: quantile(0.9), max: quantile(1) }, tiers: {} };
for (const tier of GRID_TIERS) {
  const m = measure(tier);
  report.tiers[tier] = { dims: m.dims, cellMm: m.cellMm, perLog: m.perLog, layers: m.layers, hits: m.hits, barkBeyondSolidMm: m.barkBeyondSolidMm };
  const log = logs[0], axis = unit(sub(log.b, log.a));
  const middle = scale(add(log.a, log.b), 0.5);
  const across = unit(cross(axis, [0, 1, 0]));
  await section(m, middle, across, [0, 1, 0], 0.2, `coupe-${tier}.png`);
  await section(m, [middle[0], 0.12, middle[2]], axis, [0, 1, 0], 0.8, `long-${tier}.png`);
  const l = m.layers;
  console.log(`${tier} ${m.dims.join('×')} cellule ${m.cellMm} mm | bûches ${m.perLog.map((p) => `${p.cells} cellules, Ø ${p.diameterCells}, L ${p.lengthCells}, partagées ${p.shared}, après la coupe ${p.pastCut}`).join(' ; ')}`
    + ` | couche 0,35 : même ${(l.outer.same / l.vertices * 100).toFixed(1)} % autre ${(l.outer.other / l.vertices * 100).toFixed(1)} % rien ${(l.outer.none / l.vertices * 100).toFixed(1)} %`
    + ` | couche 1,1 : même ${(l.inner.same / l.vertices * 100).toFixed(1)} % | aucune des deux ${(l.bothNone / l.vertices * 100).toFixed(1)} %`
    + ` | impacts ${m.hits.same}/${m.hits.total} même bûche, ${m.hits.other} autre, ${m.hits.none} rien | écorce hors solide ${m.barkBeyondSolidMm.join('/')} mm`);
}
await writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`[C171.0] rapport ${join(OUT, 'report.json')}`);

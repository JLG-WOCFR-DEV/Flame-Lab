/**
 * C187: the surface of a log, one tile baked once on the CPU (own procedural
 * work, no asset, deterministic, Node-testable). The tile wraps in both
 * directions: u goes once around the log, v follows its grain. Mipmaps filter
 * the pattern in the distance, so a small log keeps its dark mass and never
 * shimmers. Shared by every log and every coal of a scene; each one reads it
 * at its own offset.
 *
 *   r  height of the bark: long ridges, broken across the grain
 *   g  height of the charcoal: 1 on a plate, 0 at the bottom of its cracks
 *   b  random value of the charcoal plate (its ash, its heat)
 *   a  fine mottling (fibres, ash dust)
 *
 * Visual effect only.
 */
import * as THREE from 'three/webgpu';

export const BARK_TILE_SIZE = 512;

const hash = (x: number, y: number, seed: number): number => {
  let h = Math.imul(x, 0x1f1f1f1f) ^ Math.imul(y, 0x5f356495) ^ Math.imul(seed, 0x6c8e9cf5);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};
const wrap = (i: number, n: number) => ((i % n) + n) % n;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** One periodic value-noise octave on a `size`² tile, `nu` × `nv` lattice cells. */
function octave(size: number, nu: number, nv: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  const row0 = new Float32Array(size), row1 = new Float32Array(size);
  const fill = (row: Float32Array, j: number) => {
    for (let x = 0; x < size; x += 1) {
      const p = x * nu / size, i = Math.floor(p), f = p - i, t = f * f * (3 - 2 * f);
      const a = hash(wrap(i, nu), wrap(j, nv), seed), b = hash(wrap(i + 1, nu), wrap(j, nv), seed);
      row[x] = a + (b - a) * t;
    }
  };
  let last = -1;
  for (let y = 0; y < size; y += 1) {
    const p = y * nv / size, j = Math.floor(p), f = p - j, t = f * f * (3 - 2 * f);
    if (j !== last) { fill(row0, j); fill(row1, j + 1); last = j; }
    for (let x = 0; x < size; x += 1) out[y * size + x] = row0[x] + (row1[x] - row0[x]) * t;
  }
  return out;
}

/** Weighted sum of octaves, each twice as fine as the one before. */
function fbm(size: number, nu: number, nv: number, octaves: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  let weight = 0.5, total = 0;
  for (let k = 0; k < octaves; k += 1) {
    const layer = octave(size, nu << k, nv << k, seed + k);
    for (let i = 0; i < out.length; i += 1) out[i] += layer[i] * weight;
    total += weight; weight *= 0.5;
  }
  for (let i = 0; i < out.length; i += 1) out[i] /= total;
  return out;
}

/**
 * Cracked plates: distance to the nearest border between two cells of a
 * jittered periodic grid (0 on the border), and the random value of the cell.
 */
function plates(size: number, nu: number, nv: number, seed: number, warpU: Float32Array, warpV: Float32Array, amount: number) {
  const edge = new Float32Array(size * size), id = new Float32Array(size * size);
  // Cell centres with a margin of 4 cells, so the inner loops never wrap.
  const m = 4, w = nu + 2 * m, px = new Float32Array(w * (nv + 2 * m)), py = new Float32Array(px.length);
  for (let j = 0; j < nv + 2 * m; j += 1) for (let i = 0; i < w; i += 1) {
    px[j * w + i] = i - m + 0.1 + 0.8 * hash(wrap(i - m, nu), wrap(j - m, nv), seed);
    py[j * w + i] = j - m + 0.1 + 0.8 * hash(wrap(i - m, nu), wrap(j - m, nv), seed + 1);
  }
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    const at = y * size + x;
    const u = x * nu / size + (warpU[at] - 0.5) * amount, v = y * nv / size + (warpV[at] - 0.5) * amount;
    const cell = (Math.floor(v) + m) * w + Math.floor(u) + m;
    let near = Infinity, best = 0;
    for (let dj = -w; dj <= w; dj += w) for (let di = -1; di <= 1; di += 1) {
      const dx = px[cell + dj + di] - u, dy = py[cell + dj + di] - v, d = dx * dx + dy * dy;
      if (d < near) { near = d; best = cell + dj + di; }
    }
    const nx = px[best] - u, ny = py[best] - v;
    let border = Infinity;
    for (let dj = -2 * w; dj <= 2 * w; dj += w) for (let di = -2; di <= 2; di += 1) {
      const other = best + dj + di;
      if (other === best || other < 0 || other >= px.length) continue;
      const ox = px[other] - u, oy = py[other] - v, ex = ox - nx, ey = oy - ny;
      const d = ((nx + ox) * ex + (ny + oy) * ey) / (2 * Math.sqrt(ex * ex + ey * ey));
      if (d < border) border = d;
    }
    edge[at] = border;
    id[at] = hash(wrap((best % w) - m, nu), wrap(Math.floor(best / w) - m, nv), seed + 2);
  }
  return { edge, id };
}

/** RGBA8 bytes of the tile. */
export function createBarkData(size = BARK_TILE_SIZE): Uint8Array<ArrayBuffer> {
  const wide = fbm(size, 6, 5, 4, 11), wide2 = fbm(size, 5, 6, 4, 23);
  const fibres = fbm(size, 72, 7, 3, 37), mottle = fbm(size, 28, 28, 4, 53);
  // Bark: long furrows wander along the grain and meet; a few cross breaks.
  const grain = fbm(size, 11, 2, 5, 67), grain2 = fbm(size, 23, 4, 4, 79);
  const breaks = plates(size, 9, 7, 71, wide, wide2, 2.2);
  // Charcoal breaks at three scales: a few deep cracks, plates between them, then a fine net.
  const deep = plates(size, 7, 6, 97, wide2, wide, 1.6);
  const plate = plates(size, 19, 15, 113, wide, wide2, 2.4);
  const fine = plates(size, 46, 40, 131, mottle, fibres, 1.1);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i += 1) {
    const furrow = smooth(0, 0.13, Math.abs(grain[i] - 0.5)) * (0.55 + 0.45 * smooth(0, 0.1, Math.abs(grain2[i] - 0.5)));
    const across = 0.55 + 0.45 * smooth(0, 0.09 + 0.1 * mottle[i], breaks.edge[i]);
    const bark = furrow * across * (0.7 + 0.3 * wide2[i]) + 0.3 * (fibres[i] - 0.5) + 0.18 * (mottle[i] - 0.5);
    // Depth of the crack at this point, 0 on a plate: the widths vary along each crack, some never open.
    const open = smooth(0.32, 0.62, wide[i]);
    const c0 = (1 - smooth(0.004, 0.02 + 0.045 * open, deep.edge[i])) * (0.75 + 0.25 * open);
    const c1 = (1 - smooth(0.01, 0.05 + 0.09 * open, plate.edge[i])) * (0.42 + 0.3 * smooth(0.35, 0.65, wide2[i]));
    const c2 = (1 - smooth(0, 0.1, fine.edge[i])) * 0.38 * smooth(0.44, 0.62, mottle[i] * 0.45 + wide2[i] * 0.55);
    const slopeDown = 0.14 * (1 - smooth(0, 0.3, plate.edge[i]));
    data[i * 4] = 255 * Math.min(1, Math.max(0, bark * 1.15));
    data[i * 4 + 1] = 255 * Math.min(1, Math.max(0, 1 - Math.max(c0, c1, c2) - slopeDown * (1 - Math.max(c0, c1))));
    data[i * 4 + 2] = 255 * plate.id[i];
    data[i * 4 + 3] = 255 * Math.min(1, Math.max(0, mottle[i] * 0.6 + fibres[i] * 0.4));
  }
  return data;
}

/** Bytes of the last tile, kept for the next build: the bake takes a few tenths of a second. */
let baked: { size: number; data: Uint8Array<ArrayBuffer> } | undefined;

/** The caller owns the texture; its bytes are shared and never written again. */
export function createBarkTexture(size = BARK_TILE_SIZE): THREE.DataTexture {
  if (baked?.size !== size) baked = { size, data: createBarkData(size) };
  const map = new THREE.DataTexture(baked.data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.name = 'core/bark';
  map.needsUpdate = true;
  return map;
}

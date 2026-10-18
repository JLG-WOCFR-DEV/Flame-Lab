/** Repeatable, smooth VFX detail; never writes a simulated field. */
export const FLAME_DETAIL_NOISE_SIZE = 32;
// The first 3.5-frequency pilot was visually weak; use broader features.
export const FLAME_DETAIL_SCALE = .875;
export const FLAME_DETAIL_RISE = 1.2;

export function sanitizeFlameDetail(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

/** Periodic value noise on two low-frequency lattices, sampled at texel centres. */
export function generateFlameDetailNoise(seed = 0x6d2b79f5): Uint8Array {
  let state = seed >>> 0;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 0x100000000; };
  const lattices = [2, 4].map(size => ({size, values: Array.from({length: size ** 3}, random)}));
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const sample = ({size, values}: typeof lattices[number], x: number, y: number, z: number) => {
    const p = [x, y, z].map(v => v * size);
    const base = p.map(Math.floor), f = p.map((v, i) => smooth(v - base[i]));
    let sum = 0;
    for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const index = ((base[2] + dz) % size * size + (base[1] + dy) % size) * size + (base[0] + dx) % size;
      sum += values[index] * (dx ? f[0] : 1 - f[0]) * (dy ? f[1] : 1 - f[1]) * (dz ? f[2] : 1 - f[2]);
    }
    return sum;
  };
  const n = FLAME_DETAIL_NOISE_SIZE, values = new Float32Array(n ** 3);
  let mean = 0;
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const v = .75 * sample(lattices[0], (x + .5) / n, (y + .5) / n, (z + .5) / n)
      + .25 * sample(lattices[1], (x + .5) / n, (y + .5) / n, (z + .5) / n);
    values[(z * n + y) * n + x] = v; mean += v / values.length;
  }
  const extent = values.reduce((bound, v) => Math.max(bound, Math.abs(v - mean)), 0);
  const gain = extent > 0 ? .49 / extent : 0;
  return Uint8Array.from(values, v => Math.round((.5 + (v - mean) * gain) * 255));
}

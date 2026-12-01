/**
 * Deterministic tileable 3D value-noise fBm, three decorrelated channels.
 * Pure CPU (Node-testable). The solver uses it as a turbulence vector field
 * (its divergent part is removed by the projection) and for source flicker;
 * the renderer uses it to displace look-ups for sub-voxel flame tongues.
 *
 * C127: the lattices of the three fBm channels are also given alone (8³ and 16³
 * RGBA8, 18 KiB together). The raymarch of the high profiles reads them instead
 * of the 64³ volume, whose megabyte it left the texture cache at every step;
 * `sampleNoiseLattices` mirrors that kernel and `sampleNoiseTexture` the sampler.
 */

export const NOISE_METHOD_ID = 'flame-core-tileable-value-fbm-v1' as const;
export const NOISE_SIZE = 64;
/** Lattice periods of the two bands of the fBm channels (r, g, b), in cells per texture period, and their weights. */
export const NOISE_FBM_PERIODS = [8, 16] as const;
export const NOISE_FBM_WEIGHTS = [0.65, 0.35] as const;

function hash(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Random lattice of one octave: `period`³ values in [0, 1), x fastest. */
function lattice(period: number, random: () => number): Float32Array {
  const values = new Float32Array(period * period * period);
  for (let i = 0; i < values.length; i += 1) values[i] = random();
  return values;
}

/** One tileable octave: lattice `period` cells, sampled on a `size`³ grid. */
function octave(size: number, period: number, random: () => number): Float32Array {
  const values = lattice(period, random);
  const at = (x: number, y: number, z: number) => values[
    (x % period) + period * ((y % period) + period * (z % period))
  ];
  const out = new Float32Array(size * size * size);
  const scale = period / size;
  for (let z = 0; z < size; z += 1) for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    const px = x * scale;
    const py = y * scale;
    const pz = z * scale;
    const x0 = Math.floor(px);
    const y0 = Math.floor(py);
    const z0 = Math.floor(pz);
    const fx = fade(px - x0);
    const fy = fade(py - y0);
    const fz = fade(pz - z0);
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    out[x + size * (y + size * z)] = lerp(
      lerp(lerp(at(x0, y0, z0), at(x0 + 1, y0, z0), fx), lerp(at(x0, y0 + 1, z0), at(x0 + 1, y0 + 1, z0), fx), fy),
      lerp(lerp(at(x0, y0, z0 + 1), at(x0 + 1, y0, z0 + 1), fx), lerp(at(x0, y0 + 1, z0 + 1), at(x0 + 1, y0 + 1, z0 + 1), fx), fy),
      fz,
    );
  }
  return out;
}

/**
 * RGBA8 texel data: r/g/b are independent fBm channels (periods 8 + 16,
 * weights 0.65/0.35: NOISE_FBM_PERIODS, NOISE_FBM_WEIGHTS), a is a fine single octave (period 32).
 * Every channel is centred near 0.5 and tiles with period `size`.
 */
export function createNoiseVolumeData(size = NOISE_SIZE, seed = 1337): Uint8Array {
  const random = hash(seed);
  const channels: Float32Array[] = [];
  for (let channel = 0; channel < 3; channel += 1) {
    const low = octave(size, NOISE_FBM_PERIODS[0], random);
    const high = octave(size, NOISE_FBM_PERIODS[1], random);
    const mixed = new Float32Array(low.length);
    for (let i = 0; i < low.length; i += 1) mixed[i] = NOISE_FBM_WEIGHTS[0] * low[i] + NOISE_FBM_WEIGHTS[1] * high[i];
    channels.push(mixed);
  }
  channels.push(octave(size, 32, random));
  const data = new Uint8Array(size * size * size * 4);
  for (let i = 0; i < size * size * size; i += 1) {
    for (let channel = 0; channel < 4; channel += 1) {
      data[i * 4 + channel] = Math.round(Math.min(1, Math.max(0, channels[channel][i])) * 255);
    }
  }
  return data;
}

// ---------------------------------------------------------------------------
// C127 — the lattices alone, and the mirrors of the two ways to read the noise.

/** RGBA8 lattices of the fBm channels: `low` is 8³ texels, `high` 16³ (one texel per lattice cell, a = 255). */
export interface NoiseLattices { readonly low: Uint8Array; readonly high: Uint8Array }

/**
 * The lattices createNoiseVolumeData(…, seed) builds its r, g and b channels from, in the same
 * order of the same random sequence: texel (x, y, z) of the volume at a lattice point holds
 * 0.65 · low + 0.35 · high of that point (to the 8-bit rounding of each).
 */
export function createNoiseLatticeData(seed = 1337): NoiseLattices {
  const random = hash(seed);
  const [lowPeriod, highPeriod] = NOISE_FBM_PERIODS;
  const low = new Uint8Array(lowPeriod ** 3 * 4).fill(255), high = new Uint8Array(highPeriod ** 3 * 4).fill(255);
  for (let channel = 0; channel < 3; channel += 1) {
    const a = lattice(lowPeriod, random), b = lattice(highPeriod, random);
    for (let i = 0; i < a.length; i += 1) low[i * 4 + channel] = Math.round(a[i] * 255);
    for (let i = 0; i < b.length; i += 1) high[i * 4 + channel] = Math.round(b[i] * 255);
  }
  return { low, high };
}

/** Rounding of every intermediate value of the kernel: the identity (exact mirror), or Math.fround to follow the GPU's single precision. */
export type NoiseRounding = (value: number) => number;
const exact: NoiseRounding = (value) => value;

/**
 * The quintic fade as the `size`³ volume holds it for a lattice of `period` cells: the volume
 * samples it size / period times per cell and its sampler interpolates linearly in between.
 * Reading the lattices with this fade gives what the volume gives; the smooth quintic would not.
 */
export function latticeFade(f: number, period: number, size = NOISE_SIZE, round: NoiseRounding = exact): number {
  const n = size / period, a = round(f * n), k = Math.floor(a);
  const from = round(fade(k / n)), to = round(fade((k + 1) / n));
  return round(from + round(round(to - from) * round(a - k)));
}

/**
 * Coordinate, along one axis, at which the lattice texture of `period` texels is read for the
 * volume coordinate `coordinate` (mirror of the kernel): the cell, plus the fade as the position
 * inside it, so that the sampler's linear filter does the interpolation between two lattice values.
 * As in the kernel, the coordinate is brought into its period first, the volume's half texel is
 * subtracted after and the result wrapped again: in single precision (`round` = Math.fround) the
 * half texel then survives at any coordinate.
 */
export function latticeLookup(coordinate: number, period: number, size = NOISE_SIZE, round: NoiseRounding = exact): number {
  const inPeriod = round(coordinate) - Math.floor(round(coordinate));
  const shifted = round(inPeriod - round(0.5 / size));
  const x = round(round(shifted - Math.floor(shifted)) * period);
  const cell = Math.floor(x);
  return round(round(cell + latticeFade(round(x - cell), period, size, round) + 0.5) / period);
}

/** Mirror of the sampler: linear filter, repeat wrap, of an RGBA8 `size`³ texture at `uvw`; r, g, b in [0, 1]. */
export function sampleNoiseTexture(data: ArrayLike<number>, size: number, uvw: readonly [number, number, number]): [number, number, number] {
  const base: number[] = [], weight: number[] = [];
  for (let axis = 0; axis < 3; axis += 1) {
    const x = uvw[axis] * size - 0.5, floor = Math.floor(x);
    base.push(floor); weight.push(x - floor);
  }
  const wrap = (i: number) => ((i % size) + size) % size;
  const out: [number, number, number] = [0, 0, 0];
  for (let corner = 0; corner < 8; corner += 1) {
    const dx = corner & 1, dy = (corner >> 1) & 1, dz = corner >> 2;
    const w = (dx ? weight[0] : 1 - weight[0]) * (dy ? weight[1] : 1 - weight[1]) * (dz ? weight[2] : 1 - weight[2]);
    const texel = 4 * (wrap(base[0] + dx) + size * (wrap(base[1] + dy) + size * wrap(base[2] + dz)));
    for (let channel = 0; channel < 3; channel += 1) out[channel] += w * data[texel + channel] / 255;
  }
  return out;
}

/**
 * Mirror of the lattice kernel of the raymarch: the fBm channels at the volume coordinate `uvw`,
 * from two reads of the lattices at latticeLookup(). Equal to sampleNoiseTexture() of the volume
 * to the 8-bit rounding of the volume and of the lattices (tested in test-core-render.mjs).
 * With `round` = Math.fround the lookups are computed as the GPU computes them, in single
 * precision (the sampler's own filter stays exact here): what the GPU check compares with.
 */
export function sampleNoiseLattices(lattices: NoiseLattices, uvw: readonly [number, number, number], size = NOISE_SIZE,
  round: NoiseRounding = exact): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0];
  const bands = [lattices.low, lattices.high];
  for (let band = 0; band < 2; band += 1) {
    const period = NOISE_FBM_PERIODS[band];
    const at = uvw.map((c) => latticeLookup(c, period, size, round)) as [number, number, number];
    const value = sampleNoiseTexture(bands[band], period, at);
    for (let channel = 0; channel < 3; channel += 1) out[channel] += NOISE_FBM_WEIGHTS[band] * value[channel];
  }
  return out;
}

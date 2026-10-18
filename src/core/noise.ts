/**
 * Deterministic tileable 3D value-noise fBm, three decorrelated channels.
 * Pure CPU (Node-testable). The solver uses it as a turbulence vector field
 * (its divergent part is removed by the projection) and for source flicker;
 * the renderer uses it to displace look-ups for sub-voxel flame tongues.
 */

export const NOISE_METHOD_ID = 'flame-core-tileable-value-fbm-v1' as const;
export const NOISE_SIZE = 64;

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

/** One tileable octave: lattice `period` cells, sampled on a `size`³ grid. */
function octave(size: number, period: number, random: () => number): Float32Array {
  const lattice = new Float32Array(period * period * period);
  for (let i = 0; i < lattice.length; i += 1) lattice[i] = random();
  const at = (x: number, y: number, z: number) => lattice[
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
 * weights 0.65/0.35), a is a fine single octave (period 32) for render detail.
 * Every channel is centred near 0.5 and tiles with period `size`.
 */
export function createNoiseVolumeData(size = NOISE_SIZE, seed = 1337): Uint8Array {
  const random = hash(seed);
  const channels: Float32Array[] = [];
  for (let channel = 0; channel < 3; channel += 1) {
    const low = octave(size, 8, random);
    const high = octave(size, 16, random);
    const mixed = new Float32Array(low.length);
    for (let i = 0; i < low.length; i += 1) mixed[i] = 0.65 * low[i] + 0.35 * high[i];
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

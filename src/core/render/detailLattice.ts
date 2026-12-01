/**
 * C127 — the detail noise of the raymarch read in its lattices (TSL side).
 *
 * The noise volume (64³ RGBA8, noise.ts) is two random lattices of 8 and 16 cells
 * interpolated by a quintic and sampled 64 times per period. Reading the volume at
 * every step of the march leaves the texture cache each time; the lattices (8³ and
 * 16³ texels, 18 KiB) stay in it. The kernel below reads them and does the volume's
 * interpolation itself. CPU mirror: sampleNoiseLattices (noise.ts).
 *
 * Nothing here is created until a renderer asks for the lattices: the profiles that
 * read the volume allocate neither the textures nor the material that reads them.
 */
import * as THREE from 'three/webgpu';
import { floor, fract, mix, texture3D } from 'three/tsl';
import { NOISE_FBM_PERIODS, NOISE_FBM_WEIGHTS, NOISE_SIZE, createNoiseLatticeData } from '../noise.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** Low band (8³) and high band (16³): one texel per lattice cell, filtered, repeated. */
export type DetailLattices = readonly [THREE.Data3DTexture, THREE.Data3DTexture];

export function createDetailLattices(): DetailLattices {
  const data = createNoiseLatticeData();
  return [data.low, data.high].map((bytes, band) => {
    const period = NOISE_FBM_PERIODS[band];
    const lattice = new THREE.Data3DTexture(bytes, period, period, period);
    lattice.name = `core/noise-lattice-${period}`;
    lattice.format = THREE.RGBAFormat;
    lattice.type = THREE.UnsignedByteType;
    lattice.minFilter = lattice.magFilter = THREE.LinearFilter;
    lattice.wrapS = lattice.wrapT = lattice.wrapR = THREE.RepeatWrapping;
    lattice.needsUpdate = true;
    return lattice;
  }) as unknown as DetailLattices;
}

/**
 * The detail noise at a coordinate of the noise volume, minus 0.5 (mirror: sampleNoiseLattices).
 * Each band is one filtered read of its lattice: the lookup sits in the cell at the fade of the
 * position (latticeLookup), so the sampler's linear filter interpolates between the lattice
 * values. The fade is the quintic as the 64³ volume holds it, sampled 64 / period times per
 * cell and linear in between (latticeFade): the result is the volume's own value, to the 8-bit
 * rounding of the two textures.
 *
 * Order of the first two operations (review of C127): the coordinate is brought into its period
 * FIRST (exact in single precision), the volume's half texel is subtracted after, and the result
 * wrapped again. Subtracting first loses the half texel as soon as the coordinate reaches 2¹⁷
 * (one unit in the last place is then 1/64): after an hour of session the noise had moved by up
 * to 25/255 against the volume's.
 */
export function latticeDetailNode(lattices: DetailLattices, coordinate: Node): Node {
  const quintic = (t: Node): Node => t.mul(t).mul(t).mul(t.mul(t.mul(6).sub(15)).add(10));
  const inPeriod = fract(coordinate).toVar();
  const band = (index: 0 | 1): Node => {
    const period = NOISE_FBM_PERIODS[index], samples = NOISE_SIZE / period;
    const x = fract(inPeriod.sub(0.5 / NOISE_SIZE)).mul(period).toVar();
    const cell = floor(x).toVar();
    const a = x.sub(cell).mul(samples).toVar();
    const k = floor(a).toVar();
    const fade = mix(quintic(k.div(samples)), quintic(k.add(1).div(samples)), a.sub(k));
    return texture3D(lattices[index], cell.add(fade).add(0.5).div(period), 0).xyz.mul(NOISE_FBM_WEIGHTS[index]);
  };
  return band(0).add(band(1)).sub(0.5);
}

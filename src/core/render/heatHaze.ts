/**
 * C126 heat haze, CPU mirror of HeatHazeField.ts (the deviation march) and of
 * the composition of FlameVolumeRenderer.ts (the displaced lookup). Look only:
 * the simulation is untouched.
 *
 * Hot air is thinner than cold air, so its refractive index is lower: a ray of
 * light bends toward the cold side. For a gas at pressure, n − 1 ∝ 1/T:
 *
 *   ν(heat) = 1 − T₀/T = heat / (heat + HAZE_AMBIENT)      heat = (T − T₀) / 1000 K
 *   n − 1   = (n₀ − 1) · (1 − ν)
 *
 * A ray that crosses the gas turns by the integral of the index gradient
 * across it (paraxial): α = −(n₀ − 1) · ∫ ∇⊥ν ds. The march below integrates
 * ∇⊥ν along the view ray, on the camera's right and up axes, from the simulated
 * heat: the deviation is the simulation's, not a noise laid over the image.
 *
 *   G   = Σ ∇⊥ν(pᵢ) · c(tᵢ) · ds          (per pixel, dimensionless)
 *   c   = clamp((t_scene − t) / contact, 0, 1)
 *
 * `c` fades the gas that touches the surface seen through it: what lies at the
 * surface cannot displace it, and a march cut by the scene depth ends without a
 * step. (The physical lever arm is (t_scene − t) / t_scene; a wall just behind
 * the flame would then never move. The fade is a look choice, see journal C126.)
 *
 * The composition turns G into a screen offset, α · projection / 2, bounded,
 * faded toward the borders of the image, and refused where the surface under
 * the pixel, or under the displaced lookup, stands in front of the hot gas.
 */

/** Fixed samples of the deviation march along the view ray (no jitter). */
export const HAZE_STEPS = 24;
/** Ambient temperature in heat units: 293 K over the 1000 K of one unit of heat. */
export const HAZE_AMBIENT = 0.293;
/** Refractivity of air at ambient temperature, n₀ − 1. A gain of 1 is that of real air. */
export const HAZE_AIR_REFRACTIVITY = 2.9e-4;
/** Half width of the central difference of the gradient, in fine cells. */
export const HAZE_STENCIL_CELLS = 1.5;
/** Depth of the contact fade in front of the surface seen through the gas, in fine cells. */
export const HAZE_CONTACT_CELLS = 6;
/** Largest displacement of a lookup, as a share of the image height. */
export const HAZE_MAX_OFFSET = 0.006;
/** Width of the fade toward the borders of the image, as a share of the image. */
export const HAZE_EDGE_BAND = 0.05;
/** Resolution of the deviation target, per axis, relative to the drawing buffer. */
export const HAZE_RESOLUTION_SCALE = 0.25;
/** Weight under which a pixel holds no haze: its mean depth is then undefined. */
export const HAZE_WEIGHT_EPSILON = 1e-6;

export type HazeVec3 = readonly [number, number, number];

/** Index contrast of the gas, 1 − T₀/T: 0 in cold air, toward 1 in the flame. */
export function hazeIndex(heat: number): number {
  const h = Math.max(heat, 0);
  return h / (h + HAZE_AMBIENT);
}

/** Share of a sample at distance `t` that counts for a surface at `sceneT` (both along the ray). */
export function hazeContactWeight(t: number, sceneT: number, contact: number): number {
  return Math.min(1, Math.max(0, (sceneT - t) / contact));
}

export interface HazeRay {
  origin: HazeVec3;
  /** Unit direction of the view ray. */
  direction: HazeVec3;
  /** Camera axes (unit, world). */
  right: HazeVec3;
  up: HazeVec3;
  forward: HazeVec3;
  boxMin: HazeVec3;
  boxSize: HazeVec3;
  /** Fine cell edge (m). */
  cellSize: number;
  /** Distance along the ray to the opaque scene. */
  sceneT: number;
}

export interface HazeSample {
  /** ∫ ∇⊥ν ds on the camera's right and up axes. */
  deviation: [number, number];
  /** Σ |∇⊥ν| ds and its first moment in view depth: their ratio is the mean depth of the haze. */
  weight: number;
  depthMoment: number;
}

/**
 * Filtered read of a heat grid at a box coordinate, as the GPU sampler does it:
 * texel centres at (i + 0.5) / n, trilinear, clamped at the faces. `heat(x, y, z)`
 * returns the value of one cell. Used by the parity check and the tests.
 */
export function hazeGridSampler(heat: (x: number, y: number, z: number) => number, dims: readonly [number, number, number]): (uvw: HazeVec3) => number {
  return (uvw) => {
    const base = [0, 0, 0], frac = [0, 0, 0];
    for (let a = 0; a < 3; a += 1) {
      const x = Math.min(dims[a] - 0.5, Math.max(0.5, uvw[a] * dims[a])) - 0.5;
      base[a] = Math.min(dims[a] - 1, Math.floor(x));
      frac[a] = x - base[a];
    }
    let sum = 0;
    for (let k = 0; k < 8; k += 1) {
      const dx = k & 1, dy = (k >> 1) & 1, dz = k >> 2;
      const weight = (dx ? frac[0] : 1 - frac[0]) * (dy ? frac[1] : 1 - frac[1]) * (dz ? frac[2] : 1 - frac[2]);
      if (weight === 0) continue;
      sum += weight * heat(Math.min(dims[0] - 1, base[0] + dx), Math.min(dims[1] - 1, base[1] + dy), Math.min(dims[2] - 1, base[2] + dz));
    }
    return sum;
  };
}

/** Entry and exit of the ray in the box; `far < near` when it misses. */
export function hazeBoxSpan(ray: Pick<HazeRay, 'origin' | 'direction' | 'boxMin' | 'boxSize'>): { near: number; far: number } {
  let near = 0, far = Infinity;
  for (let a = 0; a < 3; a += 1) {
    const d = Math.abs(ray.direction[a]) < 1e-6 ? 1e-6 : ray.direction[a];
    const t0 = (ray.boxMin[a] - ray.origin[a]) / d, t1 = (ray.boxMin[a] + ray.boxSize[a] - ray.origin[a]) / d;
    near = Math.max(near, Math.min(t0, t1));
    far = Math.min(far, Math.max(t0, t1));
  }
  return { near, far };
}

/**
 * Deviation march of one pixel. `heat(uvw)` is the filtered heat at a box
 * coordinate (0…1 per axis, clamped at the faces like the GPU sampler).
 */
export function hazeMarch(heat: (uvw: HazeVec3) => number, ray: HazeRay): HazeSample {
  const { near, far: boxFar } = hazeBoxSpan(ray);
  const far = Math.min(boxFar, ray.sceneT);
  const out: HazeSample = { deviation: [0, 0], weight: 0, depthMoment: 0 };
  if (!(far > near)) return out;
  const ds = (far - near) / HAZE_STEPS;
  const reach = HAZE_STENCIL_CELLS * ray.cellSize, contact = HAZE_CONTACT_CELLS * ray.cellSize;
  const cosine = ray.direction[0] * ray.forward[0] + ray.direction[1] * ray.forward[1] + ray.direction[2] * ray.forward[2];
  const index = (p: HazeVec3, axis: HazeVec3, sign: number) => hazeIndex(heat([
    (p[0] + axis[0] * reach * sign - ray.boxMin[0]) / ray.boxSize[0],
    (p[1] + axis[1] * reach * sign - ray.boxMin[1]) / ray.boxSize[1],
    (p[2] + axis[2] * reach * sign - ray.boxMin[2]) / ray.boxSize[2],
  ]));
  for (let i = 0; i < HAZE_STEPS; i += 1) {
    const t = near + (i + 0.5) * ds;
    const p: HazeVec3 = [ray.origin[0] + ray.direction[0] * t, ray.origin[1] + ray.direction[1] * t, ray.origin[2] + ray.direction[2] * t];
    const gx = (index(p, ray.right, 1) - index(p, ray.right, -1)) / (2 * reach);
    const gy = (index(p, ray.up, 1) - index(p, ray.up, -1)) / (2 * reach);
    const w = hazeContactWeight(t, ray.sceneT, contact) * ds;
    out.deviation[0] += gx * w;
    out.deviation[1] += gy * w;
    const magnitude = Math.hypot(gx, gy) * w;
    out.weight += magnitude;
    out.depthMoment += magnitude * t * cosine;
  }
  return out;
}

/** Fade of the displacement toward the borders of the image (uv in 0…1): 0 on the border. */
export function hazeEdgeFade(uv: readonly [number, number]): number {
  const distance = Math.min(uv[0], 1 - uv[0], uv[1], 1 - uv[1]);
  const x = Math.min(1, Math.max(0, distance / HAZE_EDGE_BAND));
  return x * x * (3 - 2 * x);
}

/**
 * Share of the displacement kept for a surface at view depth `sceneDepth`,
 * seen through haze of mean view depth `hazeDepth`: 1 behind the haze, 0 once
 * the surface stands more than `contact` in front of it.
 */
export function hazeDepthGuard(sceneDepth: number, hazeDepth: number, contact: number): number {
  return Math.min(1, Math.max(0, (sceneDepth - hazeDepth) / contact + 1));
}

/**
 * Screen offset (uv, y down) of a lookup before the depth guards: the ray turns
 * toward the cold side, by −(n₀ − 1) · gain · G, projected by the camera
 * (`projection`: elements [0][0] and [1][1] of its projection matrix), bounded
 * to HAZE_MAX_OFFSET of the image height and faded toward the borders.
 */
export function hazeOffset(
  deviation: readonly [number, number],
  gain: number,
  projection: readonly [number, number],
  uv: readonly [number, number],
): [number, number] {
  const k = -HAZE_AIR_REFRACTIVITY * gain;
  const x = 0.5 * k * deviation[0] * projection[0], y = -0.5 * k * deviation[1] * projection[1];
  // Length in shares of the image height: the horizontal uv is `aspect` times shorter.
  const aspect = projection[1] / projection[0];
  const length = Math.hypot(x * aspect, y);
  const scale = (length > HAZE_MAX_OFFSET ? HAZE_MAX_OFFSET / length : 1) * hazeEdgeFade(uv);
  return [x * scale, y * scale];
}

/**
 * The displaced lookup of one pixel. `sceneDepth(uv)` is the view depth of the
 * opaque scene. The surface under the pixel, then the one under the displaced
 * lookup, must lie behind the haze: an object in front of the fire is neither
 * displaced nor pulled into what lies behind it.
 */
export function hazeLookup(
  sample: HazeSample,
  gain: number,
  projection: readonly [number, number],
  uv: readonly [number, number],
  sceneDepth: (uv: readonly [number, number]) => number,
  contact: number,
): [number, number] {
  if (!(gain > 0)) return [uv[0], uv[1]];
  const offset = hazeOffset(sample.deviation, gain, projection, uv);
  const hazeDepth = sample.depthMoment / Math.max(sample.weight, HAZE_WEIGHT_EPSILON);
  const own = hazeDepthGuard(sceneDepth(uv), hazeDepth, contact);
  const reached: [number, number] = [uv[0] + offset[0] * own, uv[1] + offset[1] * own];
  const landed = own * hazeDepthGuard(sceneDepth(reached), hazeDepth, contact);
  return [uv[0] + offset[0] * landed, uv[1] + offset[1] * landed];
}

/** Displacement of a lookup in pixels of an image `height` pixels tall (uv offsets; x in uv of the width). */
export function hazePixels(offset: readonly [number, number], width: number, height: number): number {
  return Math.hypot(offset[0] * width, offset[1] * height);
}

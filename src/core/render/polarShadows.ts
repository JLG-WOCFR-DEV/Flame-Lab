/**
 * C240: 2D polar radial shadow & stone-contact AO map baked once on CPU when
 * the night clearing is built (0 compute passes per frame, 1 bilinear lookup
 * per fragment, 0 GPU readbacks). Ported from `campfire.wgsl` (`shadeUv`,
 * `shadePoint`, `seenPastStone`) of `vercel-labs/vgpu` (MIT License,
 * Copyright (c) 2025 Vercel, Inc.).
 *
 * Shadows around a campfire fan outward from the hearth centre, so storing
 * visibility in (bearing, sqrt(distance)) concentrates resolution right behind
 * the ring stones while reaching far into the pine needles and tree feet.
 *
 * Visual effects only.
 */
import * as THREE from 'three/webgpu';
import { atan, clamp, float, fract, length, mix, smoothstep, sqrt, texture, vec2 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

export const POLAR_SHADOW = {
  width: 512,
  height: 64,
  near: 0.24,
  far: 7.5,
  minVisibility: 0.14,
} as const;

export interface PolarShadowOccluder {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
  /** Optional Y rotation (radians) of the ellipsoid in world XZ. */
  readonly yaw?: number;
}

export interface PolarShadowOptions {
  readonly center: readonly [number, number];
  readonly lampY: number;
  readonly lampRadius: number;
  readonly near: number;
  readonly far: number;
  readonly occluders: readonly PolarShadowOccluder[];
  readonly heightAt?: (x: number, z: number) => number;
  readonly width?: number;
  readonly height?: number;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function smooth(a: number, b: number, x: number): number {
  if (b <= a) return x >= b ? 1 : 0;
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** Map a horizontal offset `(dx, dz)` from the hearth centre to polar shadow UV in `[0, 1)`. */
export function polarShadowUv(dx: number, dz: number, near: number, far: number): [number, number] {
  const angle = Math.atan2(dz, dx) / (2 * Math.PI);
  const u = ((angle % 1) + 1) % 1;
  const span = Math.max(far - near, 1e-6);
  const r = Math.hypot(dx, dz);
  const v = Math.sqrt(clamp01((r - near) / span));
  return [u, v];
}

/** Inverse of `polarShadowUv`: return `(dx, dz)` from the hearth centre. */
export function polarShadowPoint(u: number, v: number, near: number, far: number): [number, number] {
  const angle = u * 2 * Math.PI;
  const vc = clamp01(v);
  const r = near + (far - near) * vc * vc;
  return [Math.cos(angle) * r, Math.sin(angle) * r];
}

/**
 * Analytic soft shadow factor in `[0, 1]` cast by an ellipsoidal occluder
 * illuminated by a spherical flame lamp (`seenPastStone`, adapted with yaw).
 */
export function seenPastOccluder(
  wx: number,
  wy: number,
  wz: number,
  lampX: number,
  lampY: number,
  lampZ: number,
  lampRadius: number,
  occ: PolarShadowOccluder,
): number {
  const rx = Math.max(occ.rx, 1e-4);
  const ry = Math.max(occ.ry, 1e-4);
  const rz = Math.max(occ.rz, 1e-4);

  let sx = wx - occ.x;
  const sy = wy - occ.y;
  let sz = wz - occ.z;
  let dx = lampX - wx;
  const dy = lampY - wy;
  let dz = lampZ - wz;

  if (occ.yaw) {
    const c = Math.cos(-occ.yaw);
    const s = Math.sin(-occ.yaw);
    const rsx = sx * c - sz * s;
    const rsz = sx * s + sz * c;
    sx = rsx;
    sz = rsz;
    const rdx = dx * c - dz * s;
    const rdz = dx * s + dz * c;
    dx = rdx;
    dz = rdz;
  }

  const px = sx / rx;
  const py = sy / ry;
  const pz = sz / rz;
  const qx = dx / rx;
  const qy = dy / ry;
  const qz = dz / rz;
  const q2 = qx * qx + qy * qy + qz * qz;
  if (!(q2 > 1e-8)) return 1;

  const t = -(px * qx + py * qy + pz * qz) / q2;
  // Ignore points in front of the occluder or behind the lamp itself.
  if (t <= 0.015 || t >= 0.985) return 1;

  const gap = Math.hypot(px + qx * t, py + qy * t, pz + qz * t);
  const soft = (0.72 * lampRadius * t + 0.008) / Math.min(rx, rz);
  const block = (1 - smooth(0.92 - soft, 0.92 + soft, gap)) * Math.min(1, 0.92 / Math.max(soft, 1e-4));
  return clamp01(1 - block);
}

/** Gentle ground contact AO around the base of each occluder (`0.52..1.0`). */
export function stoneContactAo(wx: number, wz: number, occluders: readonly PolarShadowOccluder[]): number {
  let ao = 1;
  for (const occ of occluders) {
    let dx = wx - occ.x;
    let dz = wz - occ.z;
    if (occ.yaw) {
      const c = Math.cos(-occ.yaw);
      const s = Math.sin(-occ.yaw);
      const rdx = dx * c - dz * s;
      const rdz = dx * s + dz * c;
      dx = rdx;
      dz = rdz;
    }
    const rx = Math.max(occ.rx, 1e-4);
    const rz = Math.max(occ.rz, 1e-4);
    const d = Math.hypot(dx / rx, dz / rz);
    if (d < 1.9) {
      const ring = smooth(0.75, 1.85, d);
      ao *= 0.52 + 0.48 * ring;
    }
  }
  return clamp01(ao);
}

/** Bake RGBA8 polar shadow data: R = visibility, G = contact AO, B = 255, A = 255. */
export function buildPolarShadowData(options: PolarShadowOptions): Uint8Array {
  const width = options.width ?? POLAR_SHADOW.width;
  const height = options.height ?? POLAR_SHADOW.height;
  const { center, lampY, lampRadius, near, far, occluders, heightAt } = options;
  const data = new Uint8Array(width * height * 4);
  const lampX = center[0];
  const lampZ = center[1];

  for (let iy = 0; iy < height; iy += 1) {
    const v = (iy + 0.5) / height;
    for (let ix = 0; ix < width; ix += 1) {
      const u = (ix + 0.5) / width;
      const [dx, dz] = polarShadowPoint(u, v, near, far);
      const wx = lampX + dx;
      const wz = lampZ + dz;
      const wy = heightAt ? heightAt(wx, wz) : 0;

      let vis = 1;
      for (const occ of occluders) {
        vis *= seenPastOccluder(wx, wy, wz, lampX, lampY, lampZ, lampRadius, occ);
        if (vis <= POLAR_SHADOW.minVisibility) {
          vis = POLAR_SHADOW.minVisibility;
          break;
        }
      }
      vis = Math.max(POLAR_SHADOW.minVisibility, vis);
      const ao = stoneContactAo(wx, wz, occluders);
      const idx = (iy * width + ix) * 4;
      data[idx] = Math.round(vis * 255);
      data[idx + 1] = Math.round(ao * 255);
      data[idx + 2] = 255;
      data[idx + 3] = 255;
    }
  }
  return data;
}

/** Create the Three.js `DataTexture` for polar shadows (seam-free RepeatU, ClampV). */
export function createPolarShadowTexture(options: PolarShadowOptions): THREE.DataTexture {
  const width = options.width ?? POLAR_SHADOW.width;
  const height = options.height ?? POLAR_SHADOW.height;
  const bytes = buildPolarShadowData({ ...options, width, height });
  const tex = new THREE.DataTexture(bytes, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.name = 'core/polar-shadow';
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * TSL node: read the polar visibility × contact AO at `worldPos`, fading back
 * to 1 inside `near` so the hot coal bed at the centre is never darkened.
 */
export function samplePolarShadowNode(
  tex: THREE.DataTexture,
  worldPos: Node,
  center: readonly [number, number],
  near: number,
  far: number,
  strengthUniform: Node,
): Node {
  const dx = worldPos.x.sub(center[0]);
  const dz = worldPos.z.sub(center[1]);
  const r = length(vec2(dx, dz));
  const u = fract(atan(dz, dx).div(2 * Math.PI).add(1));
  const span = Math.max(far - near, 1e-6);
  const v = sqrt(clamp(r.sub(near).div(span), float(0), float(1)));
  const raw = texture(tex, vec2(u, v)).level(float(0));
  const mask = smoothstep(near * 0.85, near * 1.15, r);
  const factor = mix(float(1), raw.r.mul(raw.g), mask);
  return mix(float(1), factor, strengthUniform);
}

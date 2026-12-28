/**
 * C240: length-preserving wind bend and leaf edge flutter. Pure CPU mirrors +
 * TSL vertex nodes, ported from `length-preserving-wind-bend.wgsl` of
 * `vercel-labs/vgpu` (MIT License, Copyright (c) 2025 Vercel, Inc.), after
 * Tiago Sousa's chapter 16 in GPU Gems 3.
 *
 * Visual effects only. Root-relative coordinates with Y up.
 */
import { abs, float, fract, length, max, normalize, select, vec3 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

/** Triangle wave in [0, 1] with period 1 cycle (CPU mirror). */
export function windTriangleWave(cycles: number): number {
  const f = cycles - Math.floor(cycles);
  return 1 - Math.abs(2 * f - 1);
}

/** Cubic smooth curve on [0, 1] (CPU mirror). */
export function windSmoothCurve(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

/**
 * Displace a root-relative point by horizontal wind while projecting it back
 * onto its rest sphere so blades, ferns and stems never stretch (CPU mirror).
 */
export function windBendMain(
  position: readonly [number, number, number],
  wind: readonly [number, number],
  bendScale: number,
): [number, number, number] {
  const [x, y, z] = position;
  const h = Math.max(y, 0) * bendScale;
  if (h === 0 || (wind[0] === 0 && wind[1] === 0)) return [x, y, z];
  const restLen = Math.hypot(x, y, z);
  if (restLen === 0) return [x, y, z];
  const response = h * (2 + h);
  const push = response * response;
  const sx = x + wind[0] * push;
  const sy = y;
  const sz = z + wind[1] * push;
  const shiftedLen = Math.hypot(sx, sy, sz);
  if (shiftedLen === 0) return [x, y, z];
  const k = restLen / shiftedLen;
  return [sx * k, sy * k, sz * k];
}

/**
 * Multi-frequency leaf edge and stem flutter along the surface normal and Y.
 * Phases are in cycles; amplitudes are peak distances [edge, leaf] (CPU mirror).
 */
export function windDetailFlutter(
  normal: readonly [number, number, number],
  seconds: number,
  phase: readonly [number, number],
  amplitude: readonly [number, number],
): [number, number, number] {
  const edge = windSmoothCurve(windTriangleWave(seconds * 1.975 + phase[0]))
    + windSmoothCurve(windTriangleWave(seconds * 0.793 + phase[0])) - 1;
  const leaf = windSmoothCurve(windTriangleWave(seconds * 0.375 + phase[1]))
    + windSmoothCurve(windTriangleWave(seconds * 0.193 + phase[1])) - 1;
  return [
    normal[0] * amplitude[0] * edge,
    normal[1] * amplitude[0] * edge + amplitude[1] * leaf,
    normal[2] * amplitude[0] * edge,
  ];
}

/** TSL triangle wave in [0, 1]. */
function windTriangleWaveNode(cycles: Node): Node {
  return float(1).sub(abs(fract(cycles).mul(2).sub(1)));
}

/** TSL smoothstep curve x²(3 - 2x). */
function windSmoothCurveNode(x: Node): Node {
  const t = x.clamp(0, 1);
  return t.mul(t).mul(float(3).sub(t.mul(2)));
}

/**
 * TSL node: length-preserving wind bend on root-relative `position` (Y up).
 * Keeps the root pinned at y <= 0 and preserves distance to the origin.
 */
export function windBendMainNode(position: Node, wind: Node, bendScale: Node | number): Node {
  const scale = typeof bendScale === 'number' ? float(bendScale) : bendScale;
  const h: Node = max(position.y, float(0)).mul(scale);
  const response: Node = h.mul(h.add(2));
  const push: Node = response.mul(response);
  const shifted: Node = position.add(vec3(wind.x, float(0), wind.y).mul(push));
  const restLen: Node = length(position);
  const shiftedLen: Node = max(length(shifted), float(1e-6));
  const active: Node = h.greaterThan(0).and((length(wind) as Node).greaterThan(1e-7)).and(restLen.greaterThan(1e-7));
  return select(active, shifted.div(shiftedLen).mul(restLen), position);
}

/**
 * TSL node: leaf edge & stem flutter (two incommensurate waves per axis).
 * Zero displacement where `amplitude` is (0, 0).
 */
export function windDetailFlutterNode(normal: Node, seconds: Node, phase: Node, amplitude: Node): Node {
  const edge = windSmoothCurveNode(windTriangleWaveNode(seconds.mul(1.975).add(phase.x)))
    .add(windSmoothCurveNode(windTriangleWaveNode(seconds.mul(0.793).add(phase.x))))
    .sub(1);
  const leaf = windSmoothCurveNode(windTriangleWaveNode(seconds.mul(0.375).add(phase.y)))
    .add(windSmoothCurveNode(windTriangleWaveNode(seconds.mul(0.193).add(phase.y))))
    .sub(1);
  return normalize(normal).mul(amplitude.x.mul(edge)).add(vec3(float(0), amplitude.y.mul(leaf), float(0)));
}

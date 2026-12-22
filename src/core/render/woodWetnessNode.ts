/**
 * C171.3: GPU reading of the wetness of the logs (sim/woodWetness.ts). The
 * same function serves the log material (fragment) and the pyrolysis pass
 * (compute), so the colour, the glow and the release read one value. Mirror
 * of `wetCoord` and `WoodWetness.sample`/`nearest` (linear sampler, u clamped
 * to the log's texels, v repeating).
 */
import * as THREE from 'three/webgpu';
import { abs, atan, float, floor, length, min, select, texture, vec2 } from 'three/tsl';
import { WET, WET_WIDTH, type LogFrame, type WoodWetness } from '../sim/woodWetness.ts';

// @types/three types TSL chains loosely; the solver uses the same alias.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** The compact texture of a WoodWetness: r8unorm, linear, v repeating; it shares the bytes of `wetness`, so set `needsUpdate` after a `sync()` that changed them. */
export function createWetnessTexture(wetness: WoodWetness): THREE.DataTexture {
  const map = new THREE.DataTexture(wetness.bytes, wetness.width, wetness.height, THREE.RedFormat, THREE.UnsignedByteType);
  map.minFilter = THREE.LinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = false;
  map.name = 'core/wood-wetness';
  map.needsUpdate = true;
  return map;
}

const vec = (v: readonly number[]) => [float(v[0]), float(v[1]), float(v[2])] as const;

/** Wetness of log `log` at the world point `p` (TSL vec3). */
export function wetAt(map: THREE.DataTexture, wetness: WoodWetness, log: number, p: Node): Node {
  const frame = wetness.frames[log];
  const [mx, my, mz] = vec(frame.mid);
  const dx = p.x.sub(mx), dy = p.y.sub(my), dz = p.z.sub(mz);
  const along = (axis: readonly number[]) => dx.mul(axis[0]).add(dy.mul(axis[1])).add(dz.mul(axis[2]));
  const x = along(frame.axis);
  const c1 = along(frame.e1), c2 = along(frame.e2);
  const rho = length(vec2(c1, c2)).div(frame.radius);
  const turn = atan(c2, c1).div(2 * Math.PI);
  const v = turn.sub(floor(turn)).mul(WET.sectors);
  const end = frame.half - WET.capDepth * frame.radius;
  const disc = min(rho.div(WET.capRadius), 1);
  const bark = x.add(frame.half).div(2 * frame.half).clamp(0, 1).mul(WET.segments).add(WET.rings);
  const onCap = rho.lessThan(WET.capRadius);
  const u = select(x.lessThan(-end).and(onCap), disc.mul(WET.rings),
    select(x.greaterThan(end).and(onCap), float(1).sub(disc).mul(WET.rings).add(WET.rings + WET.segments), bark));
  const uv = vec2(u.clamp(0.5, WET_WIDTH - 0.5).add(log * WET_WIDTH).div(wetness.width), v.div(WET.sectors));
  return texture(map, uv).level(float(0)).r;
}

/** Gap from `p` to the surface of log `log` (capsule of the drawn model), as in `nearest`. */
function gapTo(frame: LogFrame, p: Node): Node {
  const [mx, my, mz] = vec(frame.mid);
  const dx = p.x.sub(mx), dy = p.y.sub(my), dz = p.z.sub(mz);
  const x = dx.mul(frame.axis[0]).add(dy.mul(frame.axis[1])).add(dz.mul(frame.axis[2])).clamp(-frame.half, frame.half);
  const rx = dx.sub(x.mul(frame.axis[0])), ry = dy.sub(x.mul(frame.axis[1])), rz = dz.sub(x.mul(frame.axis[2]));
  return length(vec2(length(vec2(rx, ry)), abs(rz))).sub(frame.radius);
}

/**
 * Wetness at a world point inside the wood: the log whose surface is nearest decides (`nearest`).
 * C176.2: with `count` (uniform), the logs from that index on are not in the fire yet.
 */
export function wetNearest(map: THREE.DataTexture, wetness: WoodWetness, p: Node, count?: Node): Node {
  let value: Node = wetAt(map, wetness, 0, p);
  let gap: Node = gapTo(wetness.frames[0], p);
  for (let log = 1; log < wetness.frames.length; log += 1) {
    const gapHere = gapTo(wetness.frames[log], p);
    const g = count ? gapHere.add(select(count.greaterThan(log), float(0), float(1e3))) : gapHere;
    const closer = g.lessThan(gap);
    value = select(closer, wetAt(map, wetness, log, p), value);
    gap = min(g, gap);
  }
  return value;
}

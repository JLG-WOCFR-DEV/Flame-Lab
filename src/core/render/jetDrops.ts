/**
 * C250: the drops of the burning stream, drawn as short streaks along their path (the shutter of a
 * camera). The core of the jet is thinner than a cell of the grid: these drops give it its bright,
 * sharp line; the gas around them is computed. Placed in the vertex stage from the nodes of
 * jetStreamNodes.ts, so nothing is stepped and a reset replays the same drops. Drawn in the scene
 * of the embers: same pass, same smoke and lens.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, If, cameraProjectionMatrix, cameraViewMatrix, cos, float, floor, instanceIndex, int, length, max, mix, positionGeometry, screenSize,
  select, sin, smoothstep, sqrt, varyingProperty, vec2, vec3, vec4,
} from 'three/tsl';
import { MAX_DISC } from '../lens.ts';
import { STREAM_NODES } from '../sim/jetStream.ts';
import type { JetStreamNodes } from '../sim/jetStreamNodes.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

export const JET_DROPS = {
  count: 5200,
  /** Radius of a drop (m) and shutter (s). */
  size: 0.0055, shutter: 1 / 110,
  /** Radiance at the nozzle, and what is left of it at the end of the flight. */
  glow: 13, last: 0.3,
  /** Share of the drops that leave the stream and rain under it, and how far they fall behind (m/s²). */
  astray: 0.011, fall: 6,
} as const;

/** `lens`: distance of focus and blur at infinity (lens.ts); `smoke`: what the smoke lets through at a place. */
export function createJetDrops(stream: JetStreamNodes, sceneViewZ: Node, lens: Node, smoke: (p: Node) => Node): THREE.Mesh {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.instanceCount = JET_DROPS.count;
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
  material.name = 'core/jet-drops';
  material.fog = false; material.toneMapped = false;
  material.blending = THREE.CustomBlending; material.blendEquation = THREE.AddEquation;
  material.blendSrc = material.blendDst = material.blendSrcAlpha = material.blendDstAlpha = THREE.OneFactor;
  const vColor: Node = varyingProperty('vec3', 'vDropColor'), vCorner: Node = varyingProperty('vec2', 'vDropCorner'), vShape: Node = varyingProperty('vec3', 'vDropShape');
  const lerp = mix as (...args: Node[]) => Node;
  const chance = (n: Node, k: number): Node => sin(n.mul(12.9898 + k * 7.233).add(k * 3.7)).mul(43758.5453).fract();

  material.vertexNode = Fn(() => {
    const slot: Node = float(instanceIndex), life = stream.step.mul(STREAM_NODES - 1);
    // Each slot throws a drop per flight; its cycle number gives it a new path.
    const clock: Node = stream.time.div(life).add(slot.mul(0.61803398875).fract()).toVar(), seed: Node = slot.add(floor(clock).mod(97).mul(17.31)).toVar();
    const age: Node = clock.fract().toVar(), at: Node = age.mul(STREAM_NODES - 1).toVar(), i: Node = int(floor(at).min(STREAM_NODES - 2)).toVar(), t = at.sub(float(i));
    const a: Node = stream.places.element(i).toVar(), b: Node = stream.places.element(i.add(1)).toVar();
    const m: Node = stream.motions.element(i).toVar(), n: Node = stream.motions.element(i.add(1)).toVar();
    const clip: Node = vec4(2, 2, 2, 1).toVar();
    vColor.assign(vec3(0)); vCorner.assign(vec2(0)); vShape.assign(vec3(1, 0, 1));
    If(m.w.greaterThan(0).and(n.w.greaterThan(0)), () => {
      const astray: Node = chance(seed, 4).lessThan(JET_DROPS.astray), radius: Node = lerp(a.w, b.w, t);
      // Dense along the axis; a few drops stray out of the stream and fall behind it.
      const away: Node = select(astray, chance(seed, 1).mul(0.9).add(0.5), chance(seed, 1).pow(1.6).mul(0.62)).mul(radius).mul(age.mul(3).min(1).mul(0.85).add(0.15));
      const y = chance(seed, 2).mul(2).sub(1), ring = sqrt(float(1).sub(y.mul(y)).max(0)), angle = chance(seed, 3).mul(2 * Math.PI);
      const seconds: Node = age.mul(life), drop: Node = select(astray, seconds.mul(JET_DROPS.fall).mul(chance(seed, 5)), float(0));
      const place: Node = lerp(a.xyz, b.xyz, t).add(vec3(ring.mul(cos(angle)), y, ring.mul(sin(angle))).mul(away)).sub(vec3(0, drop.mul(seconds).mul(0.5), 0)).toVar();
      const speed: Node = lerp(m.xyz, n.xyz, t).sub(vec3(0, drop, 0));
      const view: Node = cameraViewMatrix.mul(vec4(place, 1)).xyz.toVar(), motion: Node = cameraViewMatrix.mul(vec4(speed, 0)).xyz.mul(JET_DROPS.shutter).toVar();
      const depth: Node = view.z.negate().max(1e-4).toVar(), drift: Node = motion.xy.add(view.xy.mul(motion.z.div(depth))).toVar(), streak: Node = length(drift).toVar();
      const axis: Node = select(streak.greaterThan(1e-6), drift.div(streak.max(1e-6)), vec2(0, 1)).toVar();
      const pixel: Node = depth.mul(2).div((cameraProjectionMatrix as Node).element(1).element(1).mul(screenSize.y));
      const disc = float(1).sub(lens.x.div(depth)).abs().mul(lens.y).min(MAX_DISC).mul(pixel.mul(screenSize.y)).mul(0.5);
      const size: Node = chance(seed, 6).pow(3).mul(1.6).add(0.5).mul(JET_DROPS.size).toVar();
      const half: Node = max(max(size, pixel.mul(0.7)), disc).toVar(), along: Node = half.add(streak.mul(0.5)).toVar(), corner: Node = positionGeometry.xy;
      clip.assign(cameraProjectionMatrix.mul(vec4(view.xy.add(axis.mul(corner.y.mul(along))).add(vec2(axis.y, axis.x.negate()).mul(corner.x.mul(half))), view.z, 1)));
      const energy = size.div(half).pow(2).mul(half.div(along).max(0.3)), rest = lerp(float(1), float(JET_DROPS.last), smoothstep(0.1, 1, age));
      const flare = smoothstep(0, 0.03, age).mul(float(1).sub(smoothstep(0.96, 1, age))).mul(chance(seed, 7).mul(0.9).add(0.35)).mul(rest).mul(JET_DROPS.glow).mul(select(astray, float(0.5), float(1)))
        // The thin tail of a shot goes out little by little.
        .mul(lerp(m.w, n.w, t).div(stream.fuel.mul(0.12)).min(1));
      vColor.assign(lerp(vec3(1, 0.72, 0.36), vec3(1, 0.42, 0.11), smoothstep(0.05, 0.8, age)).mul(flare).mul(energy).mul(smoke(place)));
      vCorner.assign(corner); vShape.assign(vec3(along.div(half), view.z, half));
    });
    return clip;
  })();
  material.fragmentNode = Fn(() => {
    const y = vCorner.y.mul(vShape.x), rest = y.sub(y.clamp(vShape.x.sub(1).negate(), vShape.x.sub(1)));
    const profile = float(1).sub(vCorner.x.mul(vCorner.x).add(rest.mul(rest))).max(0);
    const visible = vShape.y.sub(sceneViewZ).div(vShape.z.mul(2)).add(0.5).clamp(0, 1);
    return vec4(vColor.mul(profile.mul(profile)).mul(visible), 0);
  })();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'core/jet-drops';
  mesh.frustumCulled = false;
  return mesh;
}

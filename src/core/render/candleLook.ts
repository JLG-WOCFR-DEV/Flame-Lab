/**
 * C202: drawing of the candle: translucent wax, melted pool that mirrors the flame, bent wick, dish.
 * Drawn by code from fixed numbers, no model, no texture. Look only: the solver keeps its capsule.
 *
 *   wax    the light of the fire enters by the pool and dies in the wax, blue first (Beer–Lambert):
 *          pale at the rim, orange below. The light is the one of the fire's own field, read once
 *          above the pool, so the wax flickers, bends and goes out with the simulated flame
 *   pool   a mirror at grazing angles: the reflected ray is marched through the simulated field,
 *          the reflection is therefore the flame of that very image, wind included
 *   wick   charred, with an ember at the tip that outlives the flame
 */
import * as THREE from 'three/webgpu';
import { Fn, Loop, attribute, cameraPosition, exp, float, int, mix, normalWorld, positionWorld, select, smoothstep, texture3D, uniform, vec3 } from 'three/tsl';
import type { CandleSpec } from '../candle.ts';
import type { Vec3 } from '../sim/emitters.ts';
import type { FlameVolumeRenderer } from './FlameVolumeRenderer.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

export const CANDLE_LOOK = {
  wax: [0.86, 0.77, 0.63], liquid: [0.74, 0.52, 0.27], wickColor: [0.012, 0.01, 0.009], dish: [0.075, 0.062, 0.055],
  /** Extinction of the wax for red, green and blue (1/m). */
  extinction: [30, 56, 104],
  /** Share of the fire's light that comes back out of the wax. */
  glow: 0.024,
  /** March of the reflected ray: steps and length (m). */
  mirrorSteps: 30, mirrorLength: 0.08,
} as const;

const SEGMENTS = 128;
/** Frozen drips on the side: angle, half width (rad), end (share of the height), swell (m). */
const DRIPS = [[0.55, 0.1, 0.5, 0.0013], [1.05, 0.07, 0.74, 0.001], [2.7, 0.12, 0.3, 0.0016], [4.1, 0.08, 0.62, 0.0011], [5.3, 0.11, 0.42, 0.0014]] as const;

const wave = (angle: number) => 0.5 * Math.sin(angle * 2 + 0.7) + 0.3 * Math.sin(angle * 3 + 2.1) + 0.2 * Math.sin(angle * 5 + 4);

/** Outer wall, crest and bowl of the candle, one closed ring per height. */
export function candleWall(spec: CandleSpec): { rings: number; at(ring: number, angle: number): Vec3 } {
  const { radius: r, rim, pool, poolRadius } = spec, wall = 44;
  const inside: readonly (readonly [number, number])[] = [
    [r * 0.985, rim - 0.0022], [r * 0.965, rim - 0.0008], [r * 0.93, rim - 0.0001], [r * 0.895, rim],
    [(r * 0.86 + poolRadius) / 2 + 0.0008, rim - 0.0006], [(r * 0.86 + poolRadius) / 2, rim - 0.0014], [poolRadius, pool + 0.0002], [poolRadius * 0.97, pool - 0.0012], [poolRadius * 0.6, pool - 0.0024], [0, pool - 0.003],
  ];
  return {
    rings: wall + inside.length,
    at(ring, angle) {
      if (ring >= wall) {
        const [radius, y] = inside[ring - wall], share = Math.max(0, Math.min(1, (radius - poolRadius) / (r - poolRadius)));
        const own = radius * (1 + 0.012 * wave(angle) * share);
        return [Math.cos(angle) * own, y + 0.0011 * wave(angle + 1.3) * share, Math.sin(angle) * own];
      }
      const t = ring / wall, y = t * (rim - 0.0035);
      let own = r * (1.015 - 0.02 * t + 0.008 * wave(angle)) - 0.0012 * Math.max(0, 1 - t * 14);
      for (const [at, width, end, swell] of DRIPS) {
        const across = Math.atan2(Math.sin(angle - at), Math.cos(angle - at)) / width;
        const bead = Math.exp(-(((t - end) / 0.035) ** 2)) * 0.8, run = t > end ? 0.75 : Math.exp(-(((t - end) / 0.022) ** 2)) * 0.75;
        own += swell * (run + bead) * Math.exp(-(across ** 2));
      }
      return [Math.cos(angle) * own, y + 0.0011 * wave(angle + 1.3) * t ** 6, Math.sin(angle) * own];
    },
  };
}

/** Closed surface of revolution-like rings; the first and last rings may collapse to a point. */
function ringGeometry(rings: number, at: (ring: number, angle: number) => Vec3): THREE.BufferGeometry {
  const positions = new Float32Array(rings * SEGMENTS * 3), index: number[] = [];
  for (let ring = 0; ring < rings; ring += 1) for (let s = 0; s < SEGMENTS; s += 1) {
    positions.set(at(ring, s / SEGMENTS * Math.PI * 2), (ring * SEGMENTS + s) * 3);
    if (ring === 0) continue;
    const a = (ring - 1) * SEGMENTS + s, b = (ring - 1) * SEGMENTS + (s + 1) % SEGMENTS;
    index.push(a, a + SEGMENTS, b, b, a + SEGMENTS, b + SEGMENTS);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

const DISH: readonly (readonly [number, number])[] = [
  [0, 0.0014], [0.02, 0.0014], [0.03, 0.0016], [0.036, 0.0024], [0.0405, 0.0048], [0.0432, 0.0074], [0.0441, 0.0078], [0.0447, 0.0073], [0.0435, 0.0045], [0.04, 0.0014], [0.034, 0.0002], [0, 0],
];

export class CandleLook {
  readonly group = new THREE.Group();
  /** Glow of the wick's tip, 0…1; one uniform per image. */
  readonly ember = uniform(1);
  /** Gain of the fire's light field on the scene; 0 when the profile computes none: the wax then follows `lit` alone. */
  readonly gain = uniform(0);
  readonly lit = uniform(1);
  private readonly owned: { dispose(): void }[] = [];

  constructor(spec: CandleSpec, foot: Vec3, volume: FlameVolumeRenderer, noise: THREE.Data3DTexture) {
    this.group.name = 'core/candle';
    this.group.position.set(...foot);
    const source = vec3(foot[0], foot[1] + spec.pool + 0.006, foot[2]);
    // Light that enters the wax, read at one place above the pool.
    const field: Node = Fn(() => {
      const light = volume.decorLight.surfaceLight(source, vec3(0, 1, 0));
      return light.direct.add(light.ambient);
    })();
    const entering: Node = select(this.gain.greaterThan(0), field.mul(this.gain), vec3(1, 0.5, 0.17).mul(3.2).mul(this.lit));
    this.mesh('cire', this.wall(spec), this.wax(spec, foot, entering, noise));
    this.mesh('bassin', this.disc(spec), this.pool(spec, foot, entering, volume, noise));
    this.mesh('meche', this.tube(spec), this.wick(spec));
    this.mesh('coupelle', this.own(ringGeometry(DISH.length, (ring, angle) => {
      const [r, y] = DISH[ring]; return [Math.cos(angle) * r, y, Math.sin(angle) * r];
    })), this.dish(spec, foot, entering));
  }

  private own<T extends { dispose(): void }>(item: T): T { this.owned.push(item); return item; }

  private mesh(name: string, geometry: THREE.BufferGeometry, material: THREE.Material): void {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `core/candle/${name}`;
    this.group.add(mesh);
  }

  private wall(spec: CandleSpec): THREE.BufferGeometry {
    const wall = candleWall(spec), geometry = this.own(ringGeometry(wall.rings, wall.at));
    return geometry;
  }

  /** Bent wick, a little frayed, closed at its tip. */
  private tube(spec: CandleSpec): THREE.BufferGeometry {
    const steps = 28, sides = 10, tube = this.own(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spec.wick.map((p) => new THREE.Vector3(...p))), steps, 0.0006, sides));
    const position = tube.getAttribute('position') as THREE.BufferAttribute, centre = new THREE.Vector3(), point = new THREE.Vector3();
    for (let ring = 0; ring <= steps; ring += 1) {
      const t = ring / steps, first = ring * (sides + 1);
      centre.set(0, 0, 0);
      for (let side = 0; side < sides; side += 1) centre.add(point.fromBufferAttribute(position, first + side));
      centre.divideScalar(sides);
      const width = (1 + 0.14 * Math.sin(ring * 1.9) + 0.35 * Math.exp(-(((t - 0.9) / 0.09) ** 2))) * (t > 0.93 ? Math.sqrt(Math.max(0, 1 - ((t - 0.93) / 0.07) ** 2)) : 1);
      for (let side = 0; side <= sides; side += 1) {
        point.fromBufferAttribute(position, first + side).sub(centre).multiplyScalar(width).add(centre);
        position.setXYZ(first + side, point.x, point.y, point.z);
      }
    }
    tube.computeVertexNormals();
    return tube;
  }

  private disc(spec: CandleSpec): THREE.BufferGeometry {
    const rings = 14;
    // The liquid climbs a little on the wick and on its rim.
    return this.own(ringGeometry(rings, (ring, angle) => {
      const r = spec.poolRadius * 1.04 * (1 - ring / (rings - 1)) ** 1.4;
      return [Math.cos(angle) * r, spec.pool + 0.0007 * Math.exp(-r / 0.0011) + 0.0005 * Math.exp((r - spec.poolRadius) / 0.0008), Math.sin(angle) * r];
    }));
  }

  /** Light left after `depth` metres of wax. */
  private through(entering: Node, depth: Node): Node {
    return entering.mul(exp(vec3(...CANDLE_LOOK.extinction).mul(depth.max(0)).negate())).mul(CANDLE_LOOK.glow);
  }

  private wax(spec: CandleSpec, foot: Vec3, entering: Node, noise: THREE.Data3DTexture): THREE.Material {
    const material = this.own(new THREE.MeshPhysicalNodeMaterial({ roughness: 0.52, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.4 }));
    const local: Node = positionWorld.sub(vec3(...foot)).toVar();
    const cloud = (texture3D(noise, positionWorld.mul(9), 0) as Node).x, grain = (texture3D(noise, positionWorld.mul(46), 0) as Node).x;
    const albedo = vec3(...CANDLE_LOOK.wax).mul(cloud.mul(0.18).add(grain.mul(0.07)).add(0.87));
    material.colorNode = albedo;
    // From the middle of the pool to here: straight through the wax.
    const depth = local.sub(vec3(0, spec.pool, 0)).length().sub(spec.poolRadius * 0.86).toVar();
    // Thin edges, seen against the light, let more of it out.
    const facing = normalWorld.dot(cameraPosition.sub(positionWorld).normalize()).clamp(0, 1);
    material.emissiveNode = this.through(entering, depth.mul(cloud.mul(0.3).add(0.85))).mul(albedo).mul(facing.oneMinus().pow(2).mul(0.55).add(0.75));
    return material;
  }

  private pool(spec: CandleSpec, foot: Vec3, entering: Node, volume: FlameVolumeRenderer, noise: THREE.Data3DTexture): THREE.Material {
    const material = this.own(new THREE.MeshStandardNodeMaterial({ roughness: 0.12, metalness: 0 }));
    const local: Node = positionWorld.sub(vec3(...foot)).toVar(), r = local.xz.length().div(spec.poolRadius).toVar();
    // Clear liquid: the colder wax shows through it near the edge.
    material.colorNode = mix(vec3(...CANDLE_LOOK.liquid), vec3(...CANDLE_LOOK.wax), smoothstep(0.72, 1, r)).mul(smoothstep(0.6, 1.04, r).mul(0.5).add(0.07));
    const view: Node = positionWorld.sub(cameraPosition).normalize().toVar();
    const ripple: Node = (texture3D(noise, vec3(positionWorld.x.mul(38), volume.simulationClock.mul(0.05), positionWorld.z.mul(38)), 0) as Node).xy.sub(0.5);
    const normal: Node = normalWorld.add(vec3(ripple.x, 0, ripple.y).mul(0.05)).normalize().toVar();
    const { mirrorSteps, mirrorLength } = CANDLE_LOOK;
    const mirror = Fn(() => {
      const ray: Node = view.sub(normal.mul(view.dot(normal).mul(2))).toVar(), sum: Node = vec3(0).toVar(), stride = mirrorLength / mirrorSteps;
      Loop({ start: int(0), end: int(mirrorSteps), type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
        sum.addAssign(volume.fireRadiance(positionWorld.add(ray.mul(float(i).add(0.5).mul(stride)))).mul(stride));
      });
      return sum;
    })();
    const fresnel = float(1).sub(view.dot(normal).negate().clamp(0, 1)).pow(5).mul(0.965).add(0.035);
    const inner = this.through(entering, r.mul(0.004)).mul(vec3(...CANDLE_LOOK.liquid)).mul(smoothstep(0.3, 1.04, r).mul(0.6).add(0.36));
    material.emissiveNode = inner.add((mirror as Node).mul(fresnel));
    return material;
  }

  private wick(spec: CandleSpec): THREE.Material {
    const material = this.own(new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 }));
    material.colorNode = vec3(...CANDLE_LOOK.wickColor);
    // `uv.x` of the tube runs along the wick.
    const along: Node = (attribute('uv', 'vec2') as Node).x, soaked = smoothstep(0.3, 0, along);
    material.colorNode = mix(vec3(...CANDLE_LOOK.wickColor), vec3(...CANDLE_LOOK.liquid).mul(0.5), soaked.mul(0.6));
    const tip = smoothstep(0.86, 1, along).mul(this.ember);
    material.emissiveNode = vec3(1, 0.24, 0.035).mul(tip.mul(tip)).mul(1.5);
    void spec;
    return material;
  }

  private dish(spec: CandleSpec, foot: Vec3, entering: Node): THREE.Material {
    const material = this.own(new THREE.MeshPhysicalNodeMaterial({ roughness: 0.5, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.25, side: THREE.DoubleSide }));
    const local: Node = positionWorld.sub(vec3(...foot)).toVar(), albedo = vec3(...CANDLE_LOOK.dish);
    material.colorNode = albedo;
    // The flame itself is hidden by the candle: what lights the dish is the glowing wax.
    const away = local.xz.length().sub(spec.radius).max(0);
    material.emissiveNode = this.through(entering, float(0.012)).mul(albedo).mul(exp(away.div(-0.011))).mul(normalWorld.y.mul(0.5).add(0.5));
    return material;
  }

  /** Idempotent. */
  dispose(): void {
    this.group.removeFromParent();
    for (const item of this.owned.splice(0)) item.dispose();
  }
}

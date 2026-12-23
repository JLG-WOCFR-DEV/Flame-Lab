/**
 * C202, C207: drawing of the candle: wax that melts and lets the light through, pool that mirrors the
 * flame, charred wick, dish. Drawn by code from the state of the wax (candleMelt.ts), no model, no
 * texture. Look only: the solver keeps its capsule.
 *
 *   wax    subsurface scattering: the light of the fire enters at 48 places (bowl, pool, crest), each
 *          lit by the fire's own field, and leaves everywhere with the diffusion profile of Christensen
 *          and Burley, one mean free path per colour: red goes far, blue dies at the rim. Summed per
 *          vertex; the relief of the runs reads the direction the light comes from
 *   pool   a mirror at grazing angles: the reflected ray is marched through the simulated field,
 *          the reflection is therefore the flame of that very image, wind included
 *   wick   charred braid with an ember at the tip, that outlives the flame
 */
import * as THREE from 'three/webgpu';
import { Fn, Loop, attribute, cameraPosition, exp, float, int, mix, normalWorld, positionLocal, positionWorld, select, smoothstep, texture3D, uniform, uniformArray, vec3 } from 'three/tsl';
import type { CandleMelt } from '../candleMelt.ts';
import type { Vec3 } from '../sim/emitters.ts';
import { CandleShape, ENTRIES, type RingSurface } from './candleShape.ts';
import type { FlameVolumeRenderer } from './FlameVolumeRenderer.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

export const CANDLE_LOOK = {
  wax: [0.9, 0.81, 0.67], liquid: [0.8, 0.56, 0.28], wickColor: [0.014, 0.012, 0.011], dish: [0.075, 0.062, 0.055],
  /** Mean free path of red, green and blue light in the wax (m). */
  path: [0.0062, 0.0044, 0.0024],
  /** Light that comes back out of the wax. */
  glow: 0.85e-6,
  /** The flame is read this far above the pool (m). */
  over: 0.006,
  /** March of the reflected ray: steps and length (m). */
  mirrorSteps: 30, mirrorLength: 0.08,
} as const;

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
  private readonly level = uniform(0);
  private readonly liquid = uniform(1);
  private readonly shape: CandleShape;
  private readonly entries: THREE.Vector4[];
  private readonly geometries: Record<'wax' | 'pool' | 'wick', THREE.BufferGeometry>;
  private readonly wickMesh: THREE.Mesh;
  private readonly owned: { dispose(): void }[] = [];
  private seen = -1;
  private wickSeen = Number.NaN;

  private readonly melt: CandleMelt;

  constructor(melt: CandleMelt, foot: Vec3, volume: FlameVolumeRenderer, noise: THREE.Data3DTexture) {
    this.melt = melt;
    this.shape = new CandleShape(melt);
    this.entries = Array.from({ length: ENTRIES * 3 }, () => new THREE.Vector4());
    this.geometries = { wax: this.surface(this.shape.wax), pool: this.surface(this.shape.pool), wick: this.surface(this.shape.wick) };
    this.group.name = 'core/candle';
    this.group.position.set(...foot);
    const light = this.scatter(foot, volume);
    this.mesh('cire', this.geometries.wax, this.wax(light, noise));
    this.mesh('bassin', this.geometries.pool, this.pool(light, volume, noise));
    this.wickMesh = this.mesh('meche', this.geometries.wick, this.wick(noise));
    this.mesh('coupelle', this.dishGeometry(), this.dish(light));
    this.update();
  }

  /** Follows the wax; writes the surfaces again only when something moved. */
  update(): void {
    const { melt, shape } = this;
    this.level.value = melt.level; this.liquid.value = melt.liquid;
    this.wickMesh.position.y = melt.level;
    if (melt.revision === this.seen) return;
    this.seen = melt.revision;
    shape.update();
    this.entries.forEach((entry, i) => entry.fromArray(shape.entries, i * 4));
    this.refresh(this.geometries.wax); this.refresh(this.geometries.pool);
    if (Math.abs(melt.wick.length - this.wickSeen) > 2e-5 || Number.isNaN(this.wickSeen)) { this.wickSeen = melt.wick.length; shape.updateWick(); this.refresh(this.geometries.wick); }
  }

  private own<T extends { dispose(): void }>(item: T): T { this.owned.push(item); return item; }

  private refresh(geometry: THREE.BufferGeometry): void { for (const name of ['position', 'normal', 'wet']) (geometry.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true; }

  private surface({ position, normal, wet, index }: RingSurface): THREE.BufferGeometry {
    const geometry = this.own(new THREE.BufferGeometry());
    for (const [name, data, size] of [['position', position, 3], ['normal', normal, 3], ['wet', wet, 1]] as const) {
      const attribute = new THREE.BufferAttribute(data, size); attribute.setUsage(THREE.DynamicDrawUsage); geometry.setAttribute(name, attribute);
    }
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    // The wax only shrinks inside its first box.
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.03, 0), 0.07);
    return geometry;
  }

  private mesh(name: string, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `core/candle/${name}`;
    this.group.add(mesh);
    return mesh;
  }

  private dishGeometry(): THREE.BufferGeometry {
    const sides = 128, positions: number[] = [], index: number[] = [];
    DISH.forEach(([r, y], ring) => {
      for (let s = 0; s < sides; s += 1) {
        positions.push(Math.cos(s / sides * Math.PI * 2) * r, y, Math.sin(s / sides * Math.PI * 2) * r);
        if (ring === 0) continue;
        const a = (ring - 1) * sides + s, b = (ring - 1) * sides + (s + 1) % sides;
        index.push(a, a + sides, b, b, a + sides, b + sides);
      }
    });
    const geometry = this.own(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
  }

  /** Light that reaches a vertex through the wax, and the mean way it came (its length tells how one-sided it is). */
  private scatter(foot: Vec3, volume: FlameVolumeRenderer): { sum: Node; way: Node } {
    const entries: Node = uniformArray(this.entries, 'vec4');
    const run = (wanted: 'sum' | 'way') => (Fn(() => {
      const sum: Node = vec3(0).toVar(), way: Node = vec3(0).toVar(), path = vec3(...CANDLE_LOOK.path);
      Loop({ start: int(0), end: int(ENTRIES), type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
        const bowl: Node = entries.element(i.mul(3));
        // The flame seen by this side of the bowl: it leans, flickers and dies with the simulated one.
        const at = vec3(bowl.x.mul(0.6).add(foot[0]), this.level.add(foot[1] + CANDLE_LOOK.over), bowl.z.mul(0.6).add(foot[2]));
        const field = volume.decorLight.surfaceLight(at, vec3(0, 1, 0));
        const entering: Node = select(this.gain.greaterThan(0), field.direct.add(field.ambient).mul(this.gain), vec3(1, 0.5, 0.17).mul(3.2).mul(this.lit)).toVar();
        for (let k = 0; k < 3; k += 1) {
          const entry: Node = k === 0 ? bowl : entries.element(i.mul(3).add(k));
          const from: Node = positionLocal.sub(entry.xyz).toVar(), r: Node = from.dot(from).add(0.0032 ** 2).sqrt().toVar();
          const out: Node = entering.mul(exp(path.reciprocal().mul(r).negate()).add(exp(path.reciprocal().mul(r).div(-3)))).div(path.mul(r)).mul(entry.w).toVar();
          sum.addAssign(out); way.addAssign(from.div(r).mul(out.r.add(out.g)));
        }
      });
      return wanted === 'sum' ? sum.mul(CANDLE_LOOK.glow) : way.div(sum.r.add(sum.g).max(1e-9));
    }) as Node)().toVarying(`v_candle_${wanted}`);
    return { sum: run('sum'), way: run('way') };
  }

  private wax({ sum, way }: { sum: Node; way: Node }, noise: THREE.Data3DTexture): THREE.Material {
    const material = this.own(new THREE.MeshPhysicalNodeMaterial({ metalness: 0 }));
    const wet: Node = (attribute('wet', 'float') as Node).toVarying('v_candle_wet');
    const cloud = (texture3D(noise, positionWorld.mul(9), 0) as Node).x, grain = (texture3D(noise, positionWorld.mul(60), 0) as Node).x;
    const albedo = vec3(...CANDLE_LOOK.wax).mul(cloud.mul(0.14).add(grain.mul(0.08)).add(0.88)).mul(mix(vec3(1), vec3(0.93, 0.82, 0.62), wet));
    material.colorNode = albedo.mul(vec3(0.82, 0.72, 0.58));
    material.roughnessNode = mix(grain.mul(0.16).add(0.46), 0.12, wet);
    material.clearcoatNode = wet.mul(0.8).add(0.2);
    material.clearcoatRoughnessNode = mix(0.38, 0.06, wet);
    // What leaves the wax follows the flux: a face turned to the light that comes out glows, one turned back is dim.
    const flux = normalWorld.dot(way).mul(0.72).add(0.6).max(0.3);
    const facing = normalWorld.dot(cameraPosition.sub(positionWorld).normalize()).clamp(0, 1);
    material.emissiveNode = sum.mul(albedo).mul(flux).mul(facing.oneMinus().pow(3).mul(0.35).add(0.9)).mul(wet.mul(0.25).add(1));
    return material;
  }

  private pool({ sum }: { sum: Node }, volume: FlameVolumeRenderer, noise: THREE.Data3DTexture): THREE.Material {
    const material = this.own(new THREE.MeshStandardNodeMaterial({ metalness: 0 })), liquid = this.liquid;
    const local: Node = positionLocal, r = local.xz.length().div(this.melt.spec.radius * 0.88).toVar();
    // Clear liquid: the colder wax shows through it near the edge. A skin of wax closes it once the flame is gone.
    const clear = mix(vec3(...CANDLE_LOOK.liquid), vec3(...CANDLE_LOOK.wax), smoothstep(0.7, 1, r)).mul(smoothstep(0.55, 1.02, r).mul(0.5).add(0.05));
    const skin = (texture3D(noise, positionWorld.mul(70), 0) as Node).x;
    const closed = smoothstep(0, 1, float(1).sub(liquid).mul(1.7).add(r.sub(0.75)).add(skin.sub(0.5).mul(0.5)).sub(0.25)).mul(smoothstep(0, 0.12, float(1).sub(liquid))).toVar();
    material.colorNode = mix(clear, vec3(...CANDLE_LOOK.wax).mul(0.72), closed);
    material.roughnessNode = mix(0.1, 0.5, closed);
    const view: Node = positionWorld.sub(cameraPosition).normalize().toVar();
    const ripple: Node = (texture3D(noise, vec3(positionWorld.x.mul(38), volume.simulationClock.mul(0.05), positionWorld.z.mul(38)), 0) as Node).xy.sub(0.5);
    const normal: Node = normalWorld.add(vec3(ripple.x, 0, ripple.y).mul(0.05)).normalize().toVar();
    const { mirrorSteps, mirrorLength } = CANDLE_LOOK;
    const mirror = Fn(() => {
      const ray: Node = view.sub(normal.mul(view.dot(normal).mul(2))).toVar(), light: Node = vec3(0).toVar(), stride = mirrorLength / mirrorSteps;
      Loop({ start: int(0), end: int(mirrorSteps), type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
        light.addAssign(volume.fireRadiance(positionWorld.add(ray.mul(float(i).add(0.5).mul(stride)))).mul(stride));
      });
      return light;
    })();
    const fresnel = float(1).sub(view.dot(normal).negate().clamp(0, 1)).pow(5).mul(0.965).add(0.035);
    // The lit bottom of the bowl seen through the liquid, darker where it is deep.
    const inner = sum.mul(mix(vec3(...CANDLE_LOOK.liquid), vec3(...CANDLE_LOOK.wax), r.pow(3).clamp(0, 1))).mul(r.mul(r).mul(0.42).add(0.24));
    material.emissiveNode = mix(inner, sum.mul(vec3(...CANDLE_LOOK.wax)).mul(0.6), closed).add((mirror as Node).mul(fresnel).mul(closed.oneMinus()));
    return material;
  }

  private wick(noise: THREE.Data3DTexture): THREE.Material {
    const material = this.own(new THREE.MeshStandardNodeMaterial({ metalness: 0 }));
    const along: Node = (attribute('wet', 'float') as Node).toVarying('v_candle_along'), soaked = smoothstep(0.34, 0.02, along);
    const speck = (texture3D(noise, positionLocal.mul(420), 0) as Node).x;
    // Soaked and shiny at the root, charred above, ash at the very tip.
    material.colorNode = mix(vec3(...CANDLE_LOOK.wickColor).mul(speck.mul(1.6).add(0.3)), vec3(...CANDLE_LOOK.liquid).mul(0.32), soaked.mul(0.75));
    material.roughnessNode = mix(0.95, 0.2, soaked);
    const tip = smoothstep(0.8, 1, along.add(speck.sub(0.5).mul(0.22))).mul(this.ember);
    material.emissiveNode = vec3(1, 0.2, 0.025).mul(tip.mul(tip)).mul(speck.mul(2.2).add(0.5));
    return material;
  }

  private dish({ sum }: { sum: Node }): THREE.Material {
    const material = this.own(new THREE.MeshPhysicalNodeMaterial({ roughness: 0.5, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.25, side: THREE.DoubleSide }));
    const albedo = vec3(...CANDLE_LOOK.dish);
    material.colorNode = albedo;
    // The flame itself is hidden by the candle: what lights the dish is the glowing wax.
    material.emissiveNode = sum.mul(albedo).mul(normalWorld.y.mul(0.5).add(0.5)).mul(1.5);
    return material;
  }

  /** Idempotent. */
  dispose(): void {
    this.group.removeFromParent();
    for (const item of this.owned.splice(0)) item.dispose();
  }
}

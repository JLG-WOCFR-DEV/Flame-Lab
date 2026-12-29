/**
 * C241: « Clairière », a pine forest at night around the fire. Nothing is drawn any more: the far trees are a
 * photograph taken all round in the mist and graded into night, the soil, the ring of stones, the bark, the dead
 * wood, the ferns and the grass are scans (forestPack.ts). The code only lays them out, breaks the repeats of the
 * soil, and lets the fire light them. Drawing only: nothing here is an obstacle, a fuel or a light on the simulation.
 *
 * The fire opens first, over dark soil in a misty night; the forest comes out of it once its files are there, as
 * when the eye gets used to the dark. Without them the misty night stays.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cos, dot, float, length, max, mix, mx_noise_float, normalMap, normalWorldGeometry, normalize, positionGeometry, positionLocal,
  positionWorld, sin, smoothstep, texture, transformNormalToView, uniform, uv, varying, vec2, vec3,
} from 'three/tsl';
import type { ForestPack } from './forestPack.ts';
import { createPolarShadowTexture, samplePolarShadowNode, type PolarShadowOccluder } from './polarShadows.ts';
import {
  CLEARING, PIT_TOPS, SCAN_HEIGHT, forestLayout, groundHeight, hash, needlePlaces, pineTrunk, ringGround, smooth, treePlaces, type ScanPlace,
} from './clearingGeometry.ts';

export { CLEARING, forestLayout, groundHeight, hash, needlePlaces, pineTrunk, ringGround, smooth, treePlaces };

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

export interface ClearingInputs {
  /** Seconds of the scene, and the lean of the wind (Weather). */
  readonly time: Node;
  readonly slant: Node;
  /** Shadow of the smoke on the ground, as on the studio floor; null when there is none. */
  readonly shadow: Node | null;
  /** Colour and strength (0…1) of the fire, for what is too far to take its light. */
  readonly fire?: { readonly color: Node; readonly glow: Node };
  /** Centre of the hearth, on the recipes that have one: the scanned stones stand around it. */
  readonly hearthCenter?: readonly [number, number];
  /** Optional uniform modulating polar shadows (reduced when cube shadow map is active). */
  readonly polarShadowStrength?: Node;
  /** The scans; absent, the misty night stays bare. */
  readonly forest?: () => Promise<ForestPack>;
}

/** Night grade of the photograph: tint and gain of its mist, and what is left of its colours. */
const NIGHT = { tint: [0.42, 0.62, 1], gain: 0.078, curve: 1.6, colour: 0.2, turn: 0.757 } as const;
const PHOTO = { top: 59.24, bottom: -28.65 } as const;
/** Colour of the far haze (linear), shared by the fog and the background: the mist of the photograph at the foot of its trees. */
export const NIGHT_HAZE = new THREE.Color(...NIGHT.tint.map((c) => c * NIGHT.gain * 0.42) as [number, number, number]);
/** Seconds for the eye to get used to the dark. */
const REVEAL = 2.4;

const noise = (at: Node): Node => mx_noise_float(at) as Node;

/** Builds the décor in `group`; returns what the caller must dispose. */
export function buildClearing(group: THREE.Group, h: number, inputs: ClearingInputs): { dispose(): void }[] {
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(item: T): T => { owned.push(item); return item; };
  const add = <T extends THREE.Object3D>(object: T, name: string): T => { object.name = `core/clearing-${name}`; group.add(object); return object; };
  const place = positionWorld.xz.div(h) as Node, r = length(place) as Node;
  const unit = h / SCAN_HEIGHT;
  const center = inputs.hearthCenter ?? [0, 0];
  const haze = vec3(NIGHT_HAZE.r, NIGHT_HAZE.g, NIGHT_HAZE.b);

  // The sky through the mist: faint, blue, from above; a little more from the side the photograph is brightest.
  const skyLight = own(new THREE.HemisphereLight(0x5f86c8, 0x0b0d10, 0.55)), moonLight = own(new THREE.DirectionalLight(0x86a8e6, 0.4));
  moonLight.position.set(-0.5 * h * 20, 0.75 * h * 20, -0.62 * h * 20);
  add(skyLight, 'skylight'); add(moonLight, 'moonlight');

  // Shadows of the stones on the ground, baked once (C240).
  const ring = inputs.forest && inputs.hearthCenter ? PIT_TOPS.map((top, i): PolarShadowOccluder => {
    const a = (i + 0.5) * Math.PI / 12;
    return { x: center[0] + Math.cos(a) * 0.65 * unit, y: top * 0.4 * unit, z: center[1] + Math.sin(a) * 0.65 * unit, rx: 0.088 * unit, ry: top * 0.62 * unit, rz: 0.07 * unit, yaw: Math.PI / 2 - a };
  }) : [];
  const near = 0.23 * h, far = 6.5 * h;
  const polar = own(createPolarShadowTexture({ center, lampY: 0.17 * h, lampRadius: 0.11 * h, near, far, occluders: ring, heightAt: (x, z) => groundHeight(x / h, z / h) * h }));
  const polarShadow = samplePolarShadowNode(polar, positionWorld, center, near, far, inputs.polarShadowStrength ?? float(1)) as Node;
  const shade = (inputs.shadow ? polarShadow.mul(inputs.shadow) : polarShadow) as Node;

  // Bare dark soil, there from the first image.
  const ground = own(ringGround(h, groundHeight, CLEARING.photo * 1.02));
  const soil = own(new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 }));
  soil.colorNode = vec3(0.062, 0.042, 0.027).mul(shade);
  const bare = add(new THREE.Mesh(ground, soil), 'ground');
  bare.receiveShadow = true;

  // The caller holds this list by what it releases: the scans add theirs as they come.
  const all = [{ dispose: () => { for (const item of owned) item.dispose(); } }];
  if (!inputs.forest) return all;

  // The drawn stones of the hearth give way to the scanned ring; they come back with the other décors, or if the files never come.
  let gone = false;
  const drawnStones = (visible: boolean) => {
    if (inputs.hearthCenter) group.parent?.getObjectByName('core/ember-bed')?.children.forEach((child) => { if (child.name === 'core/stones') child.visible = visible; });
  };
  queueMicrotask(() => { if (!gone) drawnStones(false); });
  owned.push({ dispose: () => { gone = true; drawnStones(true); delete group.userData.forest; } });
  group.userData.forest = 'loading';
  void inputs.forest().then(async (pack) => {
    if (gone) return;
    // One part per turn: their shaders compile one after the other, the fire goes on between them.
    for (const part of scannedParts(pack)) {
      if (gone) return;
      part();
      await new Promise((resolve) => { setTimeout(resolve, 30); });
    }
    if (!gone) group.userData.forest = 'ready';
  }).catch((error: unknown) => {
    if (gone) return;
    drawnStones(true);
    group.userData.forest = 'absent';
    console.warn('Forêt scannée indisponible :', error);
  });
  return all;

  function scannedParts(pack: ForestPack): (() => void)[] {
    const metres = new THREE.Group();
    metres.scale.setScalar(unit);
    add(metres, 'scans');
    const layout = forestLayout(), pose = new THREE.Object3D();
    const height = (x: number, z: number) => groundHeight(x / SCAN_HEIGHT, z / SCAN_HEIGHT) * SCAN_HEIGHT;
    const put = (object: THREE.Object3D, name: string) => { object.name = `core/clearing-${name}`; metres.add(object); };

    // 0 → 1 from the first image that shows the forest, on the clock of the viewer.
    const reveal = uniform(0);
    let since = -1;
    const unveil = () => {
      if (reveal.value >= 1) return;
      const now = performance.now();
      if (since < 0) since = now;
      reveal.value = Math.min(1, (now - since) / 1000 / REVEAL);
    };

    /** The photograph from where it was taken, at a man's height above the fire. Its foot stands in the mist, where the soil goes too. */
    const eye = vec3(0, 1.6 * unit, 0);
    const photograph = (): Node => {
      const dir = normalize((positionWorld as Node).sub(eye)).toVar() as Node;
      const longitude = (dir.z.atan(dir.x) as Node).div(2 * Math.PI).add(NIGHT.turn);
      const latitude = dir.y.clamp(-1, 1).asin().mul(180 / Math.PI) as Node;
      const taken = (texture(pack.sky, vec2(longitude, float(PHOTO.top).sub(latitude).div(PHOTO.top - PHOTO.bottom).clamp(0.002, 0.998))) as Node).level(float(0)).rgb.toVar() as Node;
      const light = dot(taken, vec3(0.2126, 0.7152, 0.0722)).toVar() as Node;
      const night = mix(vec3(light), taken, NIGHT.colour).mul(light.max(0.001).pow(NIGHT.curve - 1)).mul(vec3(...NIGHT.tint)).mul(NIGHT.gain);
      // Under the trees the night is darker than the mist; high up the sky closes.
      const under = mix(float(0.3), float(1), smoothstep(-13, 1, latitude)), over = mix(float(1), float(0.45), smoothstep(12, 58, latitude));
      let seen = night.mul(under).mul(over) as Node;
      // What the fire sends that far, on the trunks and the ferns.
      if (inputs.fire) seen = seen.add(taken.mul(light.oneMinus().clamp(0, 1)).mul(inputs.fire.color).mul(inputs.fire.glow).mul(smoothstep(26, -8, latitude)).mul(0.03));
      return mix(haze, seen, smoothstep(-7, 3.5, latitude).mul(reveal));
    };

    const scan = (map: THREE.Texture, relief: THREE.Texture | null, roughness: number, depth = 1) => {
      const material = own(new THREE.MeshStandardNodeMaterial({ roughness, metalness: 0 }));
      const read = texture(map, uv()) as Node;
      material.colorNode = read.rgb;
      if (relief) material.normalNode = normalMap(texture(relief, uv()), vec2(depth, -depth));
      return { material, read };
    };
    const stand = (geometry: THREE.BufferGeometry | undefined, material: THREE.Material, spots: readonly ScanPlace[], name: string, sink: number, cast: boolean, tilt = 0) => {
      if (!geometry || spots.length === 0) return;
      const mesh = own(new THREE.InstancedMesh(geometry, material, spots.length));
      spots.forEach((spot, i) => {
        pose.position.set(spot.x, height(spot.x, spot.z) - sink * spot.scale, spot.z);
        pose.rotation.set((hash(i + 3) - 0.5) * tilt, spot.turn, (hash(i + 8) - 0.5) * tilt);
        pose.scale.setScalar(spot.scale);
        pose.updateMatrix();
        mesh.setMatrixAt(i, pose.matrix);
      });
      mesh.castShadow = cast; mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      put(mesh, name);
    };
    const shapes = (name: string, count: number) => Array.from({ length: count }, (_, k) => pack.shapes.get(`${name}-${k + 1}`));
    const each = (name: string, count: number, spots: readonly ScanPlace[], material: THREE.Material, label: string, sink: number, cast: boolean, tilt = 0) =>
      shapes(name, count).forEach((geometry, k) => stand(geometry, material, spots.filter((spot) => spot.shape === k), label, sink, cast, tilt));
    /** Leaves and blades: cut out of their scan, lit from both sides, moved by the wind from the root up. */
    const leaves = (map: THREE.Texture, give: number, gain: number) => {
      const { material, read } = scan(map, null, 0.78);
      material.side = THREE.DoubleSide;
      material.colorNode = read.rgb.mul(gain);
      material.opacityNode = read.a;
      material.alphaTest = 0.42;
      const local = positionLocal as Node, up = max((positionGeometry as Node).y, 0) as Node;
      const sway = sin(inputs.time.mul(1.25).add(local.x.add(local.z).mul(1.7))).mul(0.05).add(sin(inputs.time.mul(2.9).add(local.x.mul(5.3))).mul(0.018));
      material.positionNode = local.add(vec3(inputs.slant.x.mul(0.5).add(sway), 0, inputs.slant.y.mul(0.5).add(sway.mul(0.6))).mul(up.mul(up)).mul(give));
      // Thin: the light that falls behind a leaf comes through it.
      material.normalNode = transformNormalToView(varying(normalize(mix(normalize(vec3(place.x.negate(), 0.25, place.y.negate())), normalWorldGeometry as Node, 0.55))));
      return material;
    };

    return [
      () => {
        // Soil: pine litter, moss between the trees. Two sizes and two turns of each scan, mixed by zones: no tile shows.
        const material = own(new THREE.MeshStandardNodeMaterial({ metalness: 0 }));
        const at = positionWorld.xz.div(unit) as Node, zone = noise(place.mul(1.7)).toVar() as Node, spots = noise(place.mul(6.3).add(7)).toVar() as Node;
        const layer = (map: THREE.Texture, relief: THREE.Texture, size: number, turn: number) => {
          const c = Math.cos(turn), s = Math.sin(turn), p = at.div(size) as Node;
          const where = vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)));
          const n = (texture(relief, where) as Node).xyz.mul(2).sub(1) as Node;
          // The relief of a scan seen from above, back in the world: its « up » points to −v.
          const bump = vec2(n.x, n.y.negate());
          return { color: (texture(map, where) as Node).rgb, bump: vec2(bump.x.mul(c).add(bump.y.mul(s)), bump.y.mul(c).sub(bump.x.mul(s))) };
        };
        const a = layer(pack.color.sol, pack.relief.sol, 1.5, 0.4), b = layer(pack.color.sol, pack.relief.sol, 2.15, 2.3), m = layer(pack.color.mousse, pack.relief.mousse, 2, 1.1);
        const other = smoothstep(-0.12, 0.12, zone.add(spots.mul(0.35))), moss = smoothstep(0.02, 0.34, noise(place.mul(1.1).add(31)).add(spots.mul(0.3))).mul(smoothstep(1.1, 2.4, r)).toVar() as Node;
        const litter = mix(a.color, b.color, other).mul(vec3(0.98, 0.82, 0.68)), green = m.color.mul(vec3(0.6, 0.62, 0.46));
        const from = positionWorld.xz.sub(vec2(center[0], center[1])).length().div(unit) as Node;
        // Inside the ring the litter burnt long ago; outside, trodden and sooted up to a step from the stones.
        const burnt = (inputs.hearthCenter ? smoothstep(0.66, 0.5, from) : smoothstep(0.75, 0.35, from.add(spots.mul(0.15)))) as Node, trodden = smoothstep(1.5, 0.6, from.add(spots.mul(0.3))) as Node;
        const matter = mix(litter, green, moss).toVar() as Node, grey = dot(matter, vec3(0.3, 0.6, 0.1));
        const colour = mix(mix(matter, matter.mul(0.62), trodden), vec3(grey).mul(vec3(0.15, 0.145, 0.14)).mul(smoothstep(-0.35, 0.3, spots).mul(0.7).add(0.3)), burnt).mul(zone.mul(0.22).add(1));
        const [merge0, merge1] = CLEARING.merge, mist = smoothstep(merge0, merge1, r.add(zone.mul(0.4))).toVar() as Node;
        material.colorNode = colour.mul(shade).mul(mist.oneMinus());
        material.roughnessNode = float(0.93);
        const bump = mix(mix(a.bump, b.bump, other), m.bump, moss).mul(burnt.mul(0.5).oneMinus()).mul(1.15) as Node;
        material.normalNode = transformNormalToView(normalize((normalWorldGeometry as Node).add(vec3(bump.x, 0, bump.y))));
        material.emissiveNode = haze.mul(mist);
        material.fog = false;
        const mesh = add(new THREE.Mesh(ground, material), 'ground');
        mesh.receiveShadow = true;
        mesh.onBeforeRender = unveil;
        bare.removeFromParent();
      },
      () => {
        const sky = own(new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false }));
        sky.colorNode = photograph();
        const dome = add(new THREE.Mesh(own(new THREE.SphereGeometry(h * CLEARING.photo, 64, 32)), sky), 'sky');
        dome.renderOrder = -10;
        dome.frustumCulled = false;
      },
      () => {
        if (!inputs.hearthCenter) return;
        const { material } = scan(pack.color.pit, pack.relief.pit, 0.92);
        // Years of fires: the faces turned to the hearth are black, the more so near the ground.
        const out = positionWorld.xz.sub(vec2(center[0], center[1])) as Node, facing = dot(normalize(out), (normalWorldGeometry as Node).xz).negate();
        const soot = smoothstep(-0.05, 0.75, facing.add(noise(positionWorld.mul(9 / unit)).mul(0.35))).mul(0.62) as Node;
        material.colorNode = (texture(pack.color.pit, uv()) as Node).rgb.mul(vec3(0.5, 0.47, 0.45)).mul(soot.oneMinus());
        const stones = new THREE.Mesh(pack.shapes.get('pit'), material);
        stones.position.set(center[0] / unit, 0.012, center[1] / unit);
        stones.castShadow = true; stones.receiveShadow = true;
        put(stones, 'pit');
      },
      () => {
        const { material } = scan(pack.color.ecorce, pack.relief.ecorce, 0.95, 1.4);
        material.colorNode = (texture(pack.color.ecorce, uv()) as Node).rgb.mul(vec3(1.5, 1.3, 1.15)).mul(smoothstep(-0.05, 0.5, (positionGeometry as Node).y).mul(0.55).add(0.45));
        for (const spot of layout.trunks) {
          const trunk = new THREE.Mesh(own(pineTrunk(spot)), material);
          trunk.position.set(spot.x, height(spot.x, spot.z), spot.z);
          trunk.castShadow = true; trunk.receiveShadow = true;
          put(trunk, 'trunks');
        }
      },
      () => {
        stand(pack.shapes.get('tronc'), scan(pack.color.tronc, pack.relief.tronc, 0.93).material, [layout.log], 'log', 0.05, true);
        stand(pack.shapes.get('souche'), scan(pack.color.souche, pack.relief.souche, 0.95).material, [layout.stump], 'stump', 0.02, true);
      },
      () => {
        each('branche', 3, layout.branches, scan(pack.color.branche, pack.relief.branche, 0.93).material, 'branches', 0.012, true);
        each('ecorce', 4, layout.debris, scan(pack.color.debris, null, 0.95).material, 'bark', -0.004, false, 0.25);
      },
      () => each('fougere', 4, layout.ferns, leaves(pack.color.fougere, 1.6, 0.62), 'ferns', 0.01, false),
      () => each('herbe', 5, layout.tufts, leaves(pack.color.herbe, 5, 0.6), 'tufts', 0.004, false),
      () => needles(),
    ];
  }

  /** Loose pine needles over the scanned litter: a real thickness, that catches the fire at grazing angles (C240). */
  function needles(): void {
    const geometry = own(new THREE.InstancedBufferGeometry());
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, -0.5, 0.5, 0, -0.5, -0.42, 0.09, 0.5, 0.42, 0.09, 0.5], 3));
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    const inner = inputs.hearthCenter ? 0.4 : 0.29, spots = needlePlaces(CLEARING.needles, inner);
    const where = new Float32Array(spots.length * 4), looks = new Float32Array(spots.length * 4);
    spots.forEach((n, i) => {
      where.set([n.x * h, (groundHeight(n.x, n.z) + 0.0022) * h, n.z * h, n.len * h], i * 4);
      looks.set([n.yaw, n.pitch, n.seed, 0.72 + 0.56 * hash(i + 4099)], i * 4);
    });
    geometry.setAttribute('needlePos', new THREE.InstancedBufferAttribute(where, 4));
    geometry.setAttribute('needleRot', new THREE.InstancedBufferAttribute(looks, 4));
    geometry.instanceCount = spots.length;
    const material = own(new THREE.MeshStandardNodeMaterial({ metalness: 0, side: THREE.DoubleSide }));
    const at = attribute('needlePos', 'vec4') as unknown as Node, look = attribute('needleRot', 'vec4') as unknown as Node, g = positionGeometry as Node;
    const c = cos(look.x), s = sin(look.x), wide = g.x.mul(h * 0.0016).mul(look.w), along = g.z.mul(at.w);
    material.positionNode = vec3(at.x.add(wide.mul(c)).add(along.mul(s)), at.y.add(g.y.mul(at.w)).add(g.z.add(0.5).mul(at.w).mul(look.y)), at.z.sub(wide.mul(s)).add(along.mul(c)));
    const seed = varying(look.z) as Node;
    material.colorNode = mix(mix(vec3(0.05, 0.028, 0.013), vec3(0.125, 0.07, 0.03), seed), vec3(0.028, 0.019, 0.012), smoothstep(0.68, 0.95, seed)).mul(shade);
    material.normalNode = transformNormalToView(varying(normalize(vec3(s.mul(0.2), 0.96, c.mul(0.2)))));
    material.roughnessNode = mix(float(0.74), float(0.94), seed);
    const mesh = add(new THREE.Mesh(geometry, material), 'needles');
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
  }
}

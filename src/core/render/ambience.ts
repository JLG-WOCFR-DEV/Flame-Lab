/**
 * Ambiences around the fire (visual only): seven « écrins » (studio, night
 * clearing, storm plain, quarry, misty moonlight, dark forge, wet ground) and weather (rain, snow) animated on the
 * GPU from a per-drop id and the time uniform: no CPU work per frame beyond
 * a few uniforms. Drops lean with the solver wind (CPU value, no readback),
 * take the fire's colour near it and vanish in the hot column above it. The
 * floor gets mirror puddles when wet and rain rings while it rains; the forge
 * gets procedural stone blocks and a bed of embers.
 */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, clamp, float, floor as tslFloor, fract, hash, length, materialColor, materialMetalness, materialRoughness, max, mix, mx_noise_float,
  positionGeometry, positionWorld, select, sin, smoothstep, texture3D, uniform, vec2, vec3,
} from 'three/tsl';
import { buildClearing, NIGHT_HAZE } from './nightClearing.ts';
import type { ScanSource } from './forestPack.ts';
import { DUSK_HAZE, STORM_HAZE, buildPlain, buildQuarry } from './openGrounds.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

export type AmbienceId = 'studio' | 'clairiere' | 'plaine' | 'carriere' | 'lune' | 'forge' | 'mouille';
export type WeatherId = 'aucune' | 'pluie' | 'neige';

export const AMBIENCES: readonly { id: AmbienceId; label: string; hint: string }[] = [
  { id: 'studio', label: 'Studio', hint: 'Fond neutre du studio.' },
  { id: 'clairiere', label: 'Clairière', hint: 'Forêt de pins, la nuit, dans la brume.' },
  { id: 'plaine', label: 'Plaine', hint: 'Terre craquelée sous un ciel d’orage qui tourne.' },
  { id: 'carriere', label: 'Carrière', hint: 'Gravier et gradins de pierre qui renvoient les éclairs.' },
  { id: 'lune', label: 'Pleine lune', hint: 'Nuit bleutée, brume et lune froide.' },
  { id: 'forge', label: 'Forge', hint: 'Dalles et murs de pierre qui captent le feu.' },
  { id: 'mouille', label: 'Sol mouillé', hint: 'Sol brillant qui renvoie la lueur.' },
];

export const WEATHERS: readonly { id: WeatherId; label: string }[] = [
  { id: 'aucune', label: 'Aucune' }, { id: 'pluie', label: 'Pluie' }, { id: 'neige', label: 'Neige' },
];

interface FloorLook { color: number; roughness: number; metalness: number }
const FLOORS: Record<AmbienceId, FloorLook> = {
  studio: { color: 0x1d1a18, roughness: 0.92, metalness: 0 },
  // These have their own ground (PLACES); the studio floor is hidden.
  clairiere: { color: 0x1d1a18, roughness: 0.92, metalness: 0 },
  plaine: { color: 0x1d1a18, roughness: 0.92, metalness: 0 },
  carriere: { color: 0x1d1a18, roughness: 0.92, metalness: 0 },
  lune: { color: 0x1a1e25, roughness: 0.85, metalness: 0 },
  forge: { color: 0x231c18, roughness: 0.78, metalness: 0.05 },
  mouille: { color: 0x0b0d10, roughness: 0.1, metalness: 0.35 },
};
const BACKGROUNDS: Record<AmbienceId, number> = { studio: 0x0b0b0e, clairiere: 0x0b0b0e, plaine: 0x0b0b0e, carriere: 0x0b0b0e, lune: 0x0b1322, forge: 0x110b09, mouille: 0x07080a };

/** Places drawn whole, ground and sky: their haze, where it starts and ends (heights of the recipe), and who draws them. */
const PLACES: Partial<Record<AmbienceId, { haze: THREE.Color; near: number; far: number; build: typeof buildClearing }>> = {
  clairiere: { haze: NIGHT_HAZE, near: 2.3, far: 18.5, build: buildClearing },
  plaine: { haze: STORM_HAZE, near: 6, far: 40, build: buildPlain },
  carriere: { haze: DUSK_HAZE, near: 6, far: 44, build: buildQuarry },
};

export interface AmbienceApplyOptions {
  readonly hearthCenter?: readonly [number, number];
}

/**
 * Wire volumetric smoke shadow from the half-resolution light volume onto the
 * studio floor (and share it with the active clearing). Neutral at floorShadow = 0.
 * Extracted from FlameCore.ts (C240 / Rule 6).
 */
export function bindFloorSmokeShadow(
  floorMesh: THREE.Mesh,
  bounds: { readonly min: THREE.Vector3; readonly size: THREE.Vector3 },
  lightVolumeTexture: THREE.Texture,
  floorShadowUniform: Node,
  ambience: Ambience | null,
): void {
  const material = floorMesh.material as THREE.MeshStandardNodeMaterial;
  const { min, size } = bounds;
  const uvw = (positionWorld as Node).sub(vec3(min.x, min.y, min.z)).div(vec3(size.x, size.y, size.z));
  const inside = uvw.x.greaterThanEqual(0).and(uvw.x.lessThanEqual(1))
    .and(uvw.z.greaterThanEqual(0)).and(uvw.z.lessThanEqual(1));
  const sampleUvw = vec3(uvw.x.clamp(0, 1), float(0.02), uvw.z.clamp(0, 1));
  const lightT = texture3D(lightVolumeTexture, sampleUvw, 0).r.clamp(0, 1);
  const shadow = select(inside, float(1).sub(floorShadowUniform.clamp(0, 1).mul(float(1).sub(lightT))), float(1));
  material.colorNode = materialColor.mul(shadow);
  if (ambience) ambience.floorShadow = shadow;
  material.needsUpdate = true;
}

/** Builds and swaps the décor of an ambience; owns its meshes and lights. */
export class Ambience {
  readonly group = new THREE.Group();
  private owned: { dispose(): void }[] = [];
  id: AmbienceId = 'studio';

  private readonly scene: THREE.Scene;
  private readonly floor: THREE.Mesh;
  private readonly weather: Weather;
  /** The scans (C241), owned here. */
  readonly scans?: ScanSource;
  /** 1 on the wet ground, 0 elsewhere (rain still wets any floor a little). */
  private readonly wet = uniform(0);
  /** Size of the puddle pattern (world units per puddle). */
  private readonly puddleScale = uniform(1);
  /** Modulates baked polar shadows when cube shadow maps are active (C240). */
  private readonly polarShadowStrength = uniform(1);
  /** Shadow of the smoke on the studio floor (bindFloorSmokeShadow), for the décors with their own ground. */
  floorShadow: Node | null = null;

  /** `scans`: owned here; without them the clearing stays a misty night. */
  constructor(scene: THREE.Scene, floor: THREE.Mesh, weather: Weather, scans?: ScanSource) {
    this.scans = scans;
    this.scene = scene;
    this.floor = floor;
    this.weather = weather;
    this.group.name = 'core/ambience';
    scene.add(this.group);
    this.bindFloor();
  }

  /** Attenuate baked 2D polar shadows while cube shadow mapping is enabled to avoid double darkening. */
  setShadowMapActive(active: boolean): void {
    this.polarShadowStrength.value = active ? 0.42 : 1;
  }

  /**
   * Puddles (low roughness patches from a noise) where the floor is wet, and
   * expanding rain rings while it rains. The colour node stays the core's
   * (floor shadow); only roughness, metalness and emission are set here.
   */
  private bindFloor(): void {
    const material = this.floor.material as THREE.MeshStandardNodeMaterial;
    const w = this.weather;
    const xz = (positionWorld as Node).xz;
    const wetness = max(this.wet as unknown as Node, (w.rain as unknown as Node).mul(0.65));
    const puddle = smoothstep(0.02, 0.28, mx_noise_float(xz.div(this.puddleScale as unknown as Node).mul(1.3)) as Node).mul(wetness);
    material.roughnessNode = mix(materialRoughness, float(0.035), puddle);
    material.metalnessNode = mix(materialMetalness, float(0.55), puddle.mul(0.8));
    // One ring per cell, random phase and centre; only inside the rain area.
    const cellSize = (this.puddleScale as unknown as Node).mul(0.09);
    const q = xz.div(cellSize);
    const cell = tslFloor(q) as Node;
    const seed = cell.x.add(cell.y.mul(57.31));
    const centre = vec2(hash(seed), hash(seed.add(19.7))).mul(0.5).add(0.25);
    const phase = fract((w.time as unknown as Node).mul(1.4).add(hash(seed.add(3.1))));
    const ring = smoothstep(0.05, 0, abs(length(fract(q).sub(centre)).sub(phase.mul(0.4)))).mul(float(1).sub(phase).pow(2));
    const inside = smoothstep(w.reach.mul(0.5), w.reach.mul(0.36), length(xz.sub(w.origin.xz)));
    const ripples = ring.mul(w.rain).mul(inside).mul(puddle.mul(0.7).add(0.3));
    material.emissiveNode = vec3(0.32, 0.36, 0.45).mul(0.35).add((w.fireColor as unknown as Node).mul(w.fire.w).mul(0.5)).mul(ripples);
    material.needsUpdate = true;
  }

  apply(id: AmbienceId, h: number, options?: AmbienceApplyOptions): void {
    this.clear();
    this.id = id;
    const look = FLOORS[id];
    const floor = this.floor.material as THREE.MeshStandardNodeMaterial;
    floor.color.setHex(look.color); floor.roughness = look.roughness; floor.metalness = look.metalness;
    this.wet.value = id === 'mouille' ? 1 : 0;
    this.puddleScale.value = h * 0.55;
    (this.scene.background as THREE.Color).setHex(BACKGROUNDS[id]);
    this.scene.fog = null;
    const place = PLACES[id];
    this.floor.visible = !place;
    if (place) {
      (this.scene.background as THREE.Color).copy(place.haze);
      this.scene.fog = new THREE.Fog(place.haze, h * place.near, h * place.far);
      this.owned.push(...place.build(this.group, h, {
        time: this.weather.time,
        slant: this.weather.slant,
        shadow: this.floorShadow,
        hearthCenter: options?.hearthCenter,
        polarShadowStrength: this.polarShadowStrength,
        fire: { color: this.weather.fireColor, glow: (this.weather.fire as unknown as Node).w.clamp(0, 1) },
        forest: this.scans?.forest,
      }));
    } else if (id === 'lune') {
      this.scene.fog = new THREE.Fog(BACKGROUNDS.lune, h * 3, h * 16);
      const moon = this.mesh(new THREE.SphereGeometry(h * 0.7, 32, 16), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(1.6, 1.7, 1.9), fog: false, toneMapped: false }));
      moon.position.set(-h * 7, h * 6, -h * 14);
      const halo = this.mesh(new THREE.SphereGeometry(h * 1.6, 32, 16), new THREE.MeshBasicNodeMaterial({ color: 0x5a7099, transparent: true, opacity: 0.12, depthWrite: false, fog: false }));
      halo.position.copy(moon.position);
      const light = new THREE.DirectionalLight(0x9fb6ff, 0.45);
      light.position.copy(moon.position);
      this.group.add(light);
      this.owned.push(light);
    } else if (id === 'forge') {
      const stone = new THREE.MeshStandardNodeMaterial({ color: 0x3a2e27, roughness: 0.9 });
      // Stone blocks: offset courses, dark mortar joints and a per-block tint.
      const pw = positionWorld as Node;
      const course = h * 0.2, block = h * 0.42;
      const v = pw.y.div(course);
      const row = tslFloor(v) as Node;
      const u = pw.x.add(pw.z).div(block).add(row.mul(0.5));
      const id = (tslFloor(u) as Node).add(row.mul(31.7));
      const joint = smoothstep(0, 0.06, fract(u).min(float(1).sub(fract(u)))).mul(smoothstep(0, 0.1, fract(v).min(float(1).sub(fract(v)))));
      const grain = (mx_noise_float(pw.mul(9 / h)) as Node).mul(0.18).add(1);
      const tint = mix(vec3(0.2, 0.15, 0.12), vec3(0.3, 0.24, 0.19), hash(id));
      stone.colorNode = mix(vec3(0.05, 0.04, 0.035), tint.mul(grain), joint);
      stone.roughnessNode = mix(float(1), float(0.72), joint.mul(hash(id.add(7))));
      this.owned.push(stone);
      const wall = (w: number, x: number, z: number, rot: number) => {
        const mesh = this.mesh(new THREE.BoxGeometry(w, h * 1.6, h * 0.12), stone, false);
        mesh.position.set(x, h * 0.8, z); mesh.rotation.y = rot;
      };
      wall(h * 5, 0, -h * 1.9, 0);
      wall(h * 4, -h * 2.4, -h * 0.2, Math.PI / 2.6);
      wall(h * 4, h * 2.4, -h * 0.2, -Math.PI / 2.6);
      const ring = this.mesh(new THREE.TorusGeometry(h * 0.42, h * 0.05, 8, 24), stone, false);
      ring.rotation.x = Math.PI / 2; ring.position.y = h * 0.02;
      // Bed of embers inside the hearth ring: slow breathing hot spots.
      const embers = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
      const ew = positionWorld as Node;
      const glow = smoothstep(0.15, 0.75, mx_noise_float(vec3(ew.x.mul(14 / h), ew.z.mul(14 / h), (this.weather.time as unknown as Node).mul(0.25))) as Node);
      const edge = smoothstep(h * 0.4, h * 0.2, length(ew.xz));
      embers.colorNode = vec3(1.6, 0.42, 0.06).mul(glow.pow(2)).mul(edge);
      const bed = this.mesh(new THREE.CircleGeometry(h * 0.4, 40).rotateX(-Math.PI / 2), embers);
      bed.position.y = h * 0.003;
      bed.renderOrder = 1;
      const anvil = this.mesh(new THREE.BoxGeometry(h * 0.35, h * 0.16, h * 0.14), new THREE.MeshStandardNodeMaterial({ color: 0x2b2c30, roughness: 0.35, metalness: 0.8 }));
      anvil.position.set(h * 1.1, h * 0.25, -h * 0.6);
      const foot = this.mesh(new THREE.BoxGeometry(h * 0.12, h * 0.18, h * 0.1), new THREE.MeshStandardNodeMaterial({ color: 0x2b2c30, roughness: 0.4, metalness: 0.8 }));
      foot.position.set(h * 1.1, h * 0.09, -h * 0.6);
    }
  }

  private mesh(geometry: THREE.BufferGeometry, material: THREE.Material, ownMaterial = true): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    this.group.add(mesh);
    this.owned.push(geometry);
    if (ownMaterial) this.owned.push(material);
    return mesh;
  }

  clear(): void {
    this.group.clear();
    for (const item of this.owned) item.dispose();
    this.owned = [];
    this.scene.fog = null;
    this.floor.visible = true;
  }

  dispose(): void {
    this.clear();
    this.scans?.dispose();
    this.scene.remove(this.group);
  }
}

const DROPS = 1800;

/** Rain or snow over the scene; `fire` (xyz, w = glow) tints drops near the flame. */
export class Weather {
  readonly mesh: THREE.Mesh;
  readonly time = uniform(0);
  readonly fire = uniform(new THREE.Vector4(0, 0, 0, 0));
  readonly fireColor = uniform(new THREE.Color(1, 0.55, 0.2));
  /** 1 while it rains (the floor uses it for wetness and rings). */
  readonly rain = uniform(0);
  /** Centre of the weather on the floor (world) and its width. */
  readonly origin = uniform(new THREE.Vector3());
  readonly reach = uniform(4);
  /** Horizontal drift per unit of fall, from the solver wind (CPU value). */
  readonly slant = uniform(new THREE.Vector2());
  /** Hot column where drops evaporate: radius, height (world). */
  private readonly cone = uniform(new THREE.Vector2(0.3, 1.5));
  private readonly area = uniform(new THREE.Vector3(4, 4, 4));
  private readonly kind = uniform(0);
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicNodeMaterial;
  id: WeatherId = 'aucune';

  constructor() {
    // One thin streak per drop (a quad along Y), its id in an attribute.
    const positions = new Float32Array(DROPS * 4 * 3);
    const ids = new Float32Array(DROPS * 4);
    const index: number[] = [];
    for (let d = 0; d < DROPS; d += 1) {
      const corners = [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]];
      corners.forEach(([x, y], k) => { positions.set([x, y, 0], (d * 4 + k) * 3); ids[d * 4 + k] = d; });
      const o = d * 4;
      index.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('dropId', new THREE.BufferAttribute(ids, 1));
    this.geometry.setIndex(index);
    const id = attribute('dropId', 'float') as unknown as Node;
    const hash = (seed: number): Node => fract(sin(id.mul(12.9898).add(seed)).mul(43758.5453));
    const snow = this.kind.greaterThan(1.5);
    const fall = mix(float(1), float(0.12), snow as unknown as Node);
    const size = this.area as unknown as THREE.Vector3 & Node;
    const t = (this.time as unknown as Node).mul(fall);
    const x: Node = hash(1.1).sub(0.5).mul((size as unknown as Node).x).add(sin(t.mul(0.9).add(hash(4.4).mul(6.28))).mul(mix(float(0), float(0.08), snow as unknown as Node)).mul((size as unknown as Node).y));
    const z: Node = hash(2.2).sub(0.5).mul((size as unknown as Node).z);
    const y: Node = fract(hash(3.3).sub(t.mul(0.35).mul(hash(5.5).mul(0.4).add(0.8)))).mul((size as unknown as Node).y);
    // The wind pushes a drop downwind as it falls (more for snow).
    const slant = (this.slant as unknown as Node).mul(mix(float(1), float(3), snow as unknown as Node));
    const fallen = (size as unknown as Node).y.sub(y);
    // Wrapped in the area: a steady wind moves the curtain, never empties the scene.
    const wrap = (v: Node, span: Node): Node => (fract(v.div(span).add(0.5)) as Node).sub(0.5).mul(span);
    const centre: Node = vec3(wrap(x.add(slant.x.mul(fallen)), (size as unknown as Node).x), y, wrap(z.add(slant.y.mul(fallen)), (size as unknown as Node).z)).add(this.origin as unknown as Node);
    const g: Node = positionGeometry;
    const width = mix(float(0.0016), float(0.0045), snow as unknown as Node).mul((size as unknown as Node).y);
    const length_ = mix(float(0.034), float(0.0045), snow as unknown as Node).mul((size as unknown as Node).y);
    this.material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    // The streak leans upwind (where the drop came from).
    this.material.positionNode = centre.add(vec3(g.x.mul(width).sub(g.y.mul(length_).mul(slant.x)), g.y.mul(length_), g.x.mul(width).mul(0.7).sub(g.y.mul(length_).mul(slant.y))));
    const fire = this.fire as unknown as Node & { xyz: Node; w: Node };
    const near = fire.w.div(max(float(0.05) as Node, (length(centre.sub(fire.xyz)) as Node).div((size as unknown as Node).y).mul(6).pow(2).add(1)));
    const base = mix(vec3(0.55, 0.6, 0.7), vec3(0.9, 0.92, 1), snow as unknown as Node);
    this.material.colorNode = base.add((this.fireColor as unknown as Node).mul(near).mul(2.5));
    // Drops vanish in the hot column above the fire (they turn to the steam puffs).
    const cone = this.cone as unknown as Node;
    const across = length(centre.xz.sub(fire.xyz.xz)) as Node;
    const hot = clamp(fire.w, 0, 1).mul(smoothstep(cone.x, cone.x.mul(0.45), across)).mul(smoothstep(cone.y, cone.y.mul(0.65), centre.y));
    this.material.opacityNode = mix(float(0.35), float(0.8), snow as unknown as Node).mul(float(1).sub(hot.mul(0.97)));
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'core/weather';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 4;
  }

  set(id: WeatherId, box: { min: THREE.Vector3; size: THREE.Vector3 }, h: number): void {
    this.id = id;
    this.mesh.visible = id !== 'aucune';
    this.kind.value = id === 'neige' ? 2 : 1;
    this.rain.value = id === 'pluie' ? 1 : 0;
    this.cone.value.set(h * 0.22, h * 1.15);
    // A volume a bit wider than the domain, from the floor to well above it.
    const width = Math.max(box.size.x, box.size.z) * 2.2;
    this.area.value.set(width, Math.max(h * 1.8, box.size.y * 1.3), width);
    this.origin.value.set(box.min.x + box.size.x / 2, 0, box.min.z + box.size.z / 2);
    this.reach.value = width;
  }

  /** Lean of the drops from the wind acceleration (m/s²), rain basis; snow leans three times more. */
  setWind(wind: readonly [number, number, number]): void {
    const k = 0.09, cap = 0.9;
    const x = Number.isFinite(wind[0]) ? wind[0] * k : 0, z = Number.isFinite(wind[2]) ? wind[2] * k : 0;
    this.slant.value.set(Math.max(-cap, Math.min(cap, x)), Math.max(-cap, Math.min(cap, z)));
  }

  dispose(): void { this.geometry.dispose(); this.material.dispose(); }
}

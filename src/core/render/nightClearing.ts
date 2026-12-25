/**
 * C201: « Clairière », a night décor around the fire. Drawing only: bare earth
 * then grass, stones, trunks and firs that catch the light of the fire, a far
 * tree line, hills and stars. Nothing here is an obstacle, a fuel or a light.
 *
 * Everything is generated here from fixed seeds: no image, no model, no
 * download. Lengths are in heights of the recipe (`h`), like the other décors.
 * The ground stays flat where the fire, its stones and its tools are.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cos, dot, float, floor, fract, hash as hashNode, length, mix, mx_noise_float, normalize, positionGeometry, positionLocal,
  positionWorld, sin, smoothstep, transformNormalToView, varying, vec2, vec3,
} from 'three/tsl';
import { roughGeometry } from './emberBed.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

export const CLEARING = {
  /** Flat ground, bare earth, then grass up to `meadow`. */
  flat: 1.3, earth: 0.62, meadow: 6.5,
  blades: 30000, trunks: 15, firs: 46, stones: 16,
  /** Nearest tree: beyond the usual camera distance (at most 2.2 h). */
  trees: 3.5, forest: 15, sky: 46,
} as const;

/** Fixed draw 0…1 and smooth step, shared by the drawn places (openGrounds.ts). */
export const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
export const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Height of the ground at (x, z), all in units of h: flat around the fire, then gentle waves. */
export function groundHeight(x: number, z: number): number {
  const r = Math.hypot(x, z), rise = smooth(CLEARING.flat, 7, r);
  const waves = 0.1 * Math.sin(x * 0.83 + 1.7) * Math.cos(z * 0.71 - 0.4) + 0.045 * Math.sin(x * 2.1 - z * 1.6);
  return rise * (waves + 0.05) + 0.9 * smooth(8, 30, r);
}

export interface Blade { readonly x: number; readonly z: number; readonly tall: number; readonly seed: number }

/** Blades of grass: none on the bare earth, thinner in the distance, in tufts. */
export function bladePlaces(count: number = CLEARING.blades): Blade[] {
  return Array.from({ length: count }, (_, i) => {
    // Tufts of about nine blades around a common foot.
    const tuft = Math.floor(i / 9), share = (tuft + hash(tuft + 3)) / (count / 9);
    const r = CLEARING.earth + (CLEARING.meadow - CLEARING.earth) * share ** 1.1, angle = tuft * 2.39996 + hash(tuft) * 0.9;
    const spread = 0.035 + 0.03 * r / CLEARING.meadow, a = hash(i + 0.5) * 2 * Math.PI, d = spread * Math.sqrt(hash(i + 90.5));
    // Shorter and rarer along the trodden edge.
    const grown = smooth(CLEARING.earth, CLEARING.earth + 0.55, r + 0.3 * (hash(tuft + 41) - 0.5));
    return { x: Math.cos(angle) * r + Math.cos(a) * d, z: Math.sin(angle) * r + Math.sin(a) * d, tall: (0.028 + 0.062 * grown) * (0.65 + 0.7 * hash(i + 7)), seed: hash(i + 1234) };
  });
}

export interface TreePlace { readonly x: number; readonly z: number; readonly scale: number; readonly turn: number }

/** Trees of a ring, about evenly spread, none nearer than CLEARING.trees. */
export function treePlaces(count: number, near: number, far: number, seed: number): TreePlace[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = (i + 0.8 * hash(i + seed)) / count * 2 * Math.PI, r = near + (far - near) * hash(i * 3.1 + seed + 17) ** 1.2;
    return { x: Math.cos(angle) * r, z: Math.sin(angle) * r, scale: 0.75 + 0.5 * hash(i + seed + 57), turn: hash(i + seed + 91) * 2 * Math.PI };
  });
}

/** A fir of height 1: a thin trunk and drooping boughs, each a small fan of flat needles. */
export function firGeometry(seed: number): THREE.BufferGeometry {
  const positions: number[] = [], normals: number[] = [];
  const triangle = (a: number[], b: number[], c: number[], n: number[]) => { positions.push(...a, ...b, ...c); normals.push(...n, ...n, ...n); };
  for (let k = 0; k < 5; k += 1) {
    const a = k / 5 * 2 * Math.PI, b = (k + 1) / 5 * 2 * Math.PI, m = (a + b) / 2;
    triangle([Math.cos(a) * 0.016, 0, Math.sin(a) * 0.016], [0, 0.98, 0], [Math.cos(b) * 0.016, 0, Math.sin(b) * 0.016], [Math.cos(m), 0, Math.sin(m)]);
  }
  const boughs = 190;
  for (let i = 0; i < boughs; i += 1) {
    const t = i / boughs, y = 0.1 + 0.88 * t, reach = (0.2 * (1 - t) ** 0.85 + 0.012) * (0.72 + 0.5 * hash(i + seed));
    const angle = i * 2.39996 + hash(i + seed + 40), dx = Math.cos(angle), dz = Math.sin(angle), droop = 0.34 + 0.25 * hash(i + seed + 80) - 0.5 * t;
    const at = (along: number, side: number): number[] => [
      dx * along * reach - dz * side * reach, y - droop * reach * along ** 1.4 - 0.1 * reach * Math.abs(side), dz * along * reach + dx * side * reach];
    const up = [dx * 0.55, 0.8, dz * 0.55];
    for (let k = 0; k < 8; k += 1) {
      const from = 0.06 + k * 0.115, wide = 0.3 * (1 - from) + 0.03, tip = from + 0.2;
      triangle(at(from, 0), at(tip, wide), at(from + 0.055, 0), up);
      triangle(at(from, 0), at(from + 0.055, 0), at(tip, -wide), up);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
}

/** A tall bare trunk of height 1 and foot radius 1/45: flared roots, slight bend; its crown is above the frame. */
export function trunkGeometry(seed: number): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(1, 1, 1, 14, 20, true), p = geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i += 1) {
    const y = p.getY(i) + 0.5, angle = Math.atan2(p.getZ(i), p.getX(i));
    const flare = 1 + 0.9 * Math.exp(-y * 34) * (1 + 0.5 * Math.sin(angle * 4 + seed)), ridge = 1 + 0.05 * Math.sin(angle * 5 + y * 17 + seed);
    const radius = (1 - 0.72 * y) / 45 * flare * ridge;
    p.setXYZ(i, Math.cos(angle) * radius + 0.012 * Math.sin(y * 5 + seed), y, Math.sin(angle) * radius + 0.012 * Math.cos(y * 4 + seed * 2));
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Round ground of a place, its rings closer together near the fire; `heightOf` in units of h. */
export function ringGround(h: number, heightOf: (x: number, z: number) => number): THREE.BufferGeometry {
  const rings = 56, sides = 72, ground = new THREE.BufferGeometry(), points: number[] = [0, 0, 0], index: number[] = [];
  for (let i = 1; i <= rings; i += 1) for (let k = 0; k < sides; k += 1) {
    const r = CLEARING.sky * 0.9 * (i / rings) ** 2.6, a = k / sides * 2 * Math.PI, x = Math.cos(a) * r, z = Math.sin(a) * r;
    points.push(x * h, heightOf(x, z) * h, z * h);
    const here = 1 + (i - 1) * sides + k, next = 1 + (i - 1) * sides + (k + 1) % sides;
    if (i === 1) index.push(0, next, here);
    else index.push(here - sides, next, here, here - sides, next - sides, next);
  }
  ground.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  ground.setIndex(index); ground.computeVertexNormals();
  return ground;
}

export interface ClearingInputs {
  /** Seconds of the scene, and the lean of the wind (Weather). */
  readonly time: Node;
  readonly slant: Node;
  /** Shadow of the smoke on the ground, as on the studio floor; null when there is none. */
  readonly shadow: Node | null;
}

const NIGHT = { zenith: [0.0022, 0.0036, 0.0088], horizon: [0.0105, 0.0165, 0.03] } as const;
/** Colour of the far haze (linear), shared by the fog, the sky and the background. */
export const NIGHT_HAZE = new THREE.Color(...NIGHT.horizon);

/** Builds the décor in `group`; returns what the caller must dispose. */
export function buildClearing(group: THREE.Group, h: number, inputs: ClearingInputs): { dispose(): void }[] {
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(item: T): T => { owned.push(item); return item; };
  const add = <T extends THREE.Object3D>(object: T, name: string): T => { object.name = `core/clearing-${name}`; group.add(object); return object; };
  const place = positionWorld.xz.div(h) as Node;

  const ground = own(ringGround(h, groundHeight));
  const soil = own(new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 }));
  const broad = (mx_noise_float(place.mul(1.7)) as Node).toVar(), grain = (mx_noise_float(place.mul(23)) as Node).toVar(), fine = (mx_noise_float(place.mul(71)) as Node).toVar();
  const r: Node = length(place);
  // Trodden earth, then a floor of moss and dead leaves under the grass.
  const grown = smoothstep(CLEARING.earth * 0.8, CLEARING.earth * 1.9, r.add(broad.mul(0.28)).add(grain.mul(0.07)));
  const earth = mix(vec3(0.032, 0.023, 0.016), vec3(0.055, 0.04, 0.028), grain.mul(0.55).add(fine.mul(0.45)).add(0.5).clamp(0, 1));
  const moss = mix(vec3(0.022, 0.027, 0.011), vec3(0.062, 0.054, 0.024), broad.mul(0.5).add(grain.mul(0.5)).add(0.45).clamp(0, 1));
  const tint = mix(earth, moss, grown).mul(fine.mul(0.35).add(0.9));
  soil.colorNode = inputs.shadow ? tint.mul(inputs.shadow) : tint;
  // Relief of clods and leaves: the light of the fire comes in low.
  const bump = (scale: number) => vec3(mx_noise_float(place.mul(scale)) as Node, 0, mx_noise_float(place.mul(scale).add(17.3)) as Node);
  soil.normalNode = transformNormalToView(normalize(vec3(0, 1, 0).add(bump(11).mul(0.12)).add(bump(47).mul(0.2)).add(bump(120).mul(0.18))));
  add(new THREE.Mesh(ground, soil), 'ground');

  // Grass: one bent blade, instanced; swayed on the GPU.
  const blade = own(new THREE.InstancedBufferGeometry());
  blade.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -0.75, 0.4, 0, 0.75, 0.4, 0, -0.42, 0.75, 0, 0.42, 0.75, 0, 0, 1, 0], 3));
  blade.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6]);
  const places = bladePlaces(), feet = new Float32Array(places.length * 4), looks = new Float32Array(places.length * 2);
  places.forEach((b, i) => { feet.set([b.x * h, groundHeight(b.x, b.z) * h, b.z * h, b.tall * h], i * 4); looks.set([b.seed * 2 * Math.PI, hash(i + 321)], i * 2); });
  blade.setAttribute('foot', new THREE.InstancedBufferAttribute(feet, 4));
  blade.setAttribute('look', new THREE.InstancedBufferAttribute(looks, 2));
  blade.instanceCount = places.length;
  const grass = own(new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide }));
  const foot = attribute('foot', 'vec4') as unknown as Node, look = attribute('look', 'vec2') as unknown as Node, g = positionGeometry as Node;
  const facing = vec2(cos(look.x), sin(look.x)), bend = g.y.mul(g.y).mul(foot.w);
  const gust = sin(inputs.time.mul(1.3).add(foot.x.add(foot.z).mul(2.2 / h)).add(look.x)).mul(0.1).add(sin(inputs.time.mul(3.1).add(look.x.mul(3))).mul(0.035));
  const lean = vec2(facing.y.negate(), facing.x).mul(look.y.mul(0.75).add(0.15)).add(vec2(gust, gust.mul(0.6))).add(inputs.slant.mul(0.9));
  const wide = g.x.mul(h * 0.0027).mul(look.y.mul(0.6).add(0.7));
  grass.positionNode = vec3(foot.x.add(facing.x.mul(wide)).add(lean.x.mul(bend)), foot.y.add(g.y.mul(foot.w)).sub(length(lean).mul(bend).mul(0.35)), foot.z.add(facing.y.mul(wide)).add(lean.y.mul(bend)));
  // A blade is lit through: it catches the fire on both sides.
  const inward = normalize(vec3(foot.x.negate(), 0, foot.z.negate()));
  grass.normalNode = transformNormalToView(varying(normalize(inward.mul(0.75).add(vec3(facing.x.mul(0.35), 0.75, facing.y.mul(0.35))))));
  const young = varying(look.y) as Node, up = varying(g.y) as Node;
  grass.colorNode = mix(vec3(0.085, 0.125, 0.034), vec3(0.23, 0.19, 0.075), young.pow(3)).mul(up.mul(0.95).add(0.12));
  const meadow = add(new THREE.Mesh(blade, grass), 'grass');
  meadow.frustumCulled = false;

  // Stones, trunks and firs share one placing helper.
  const pose = new THREE.Object3D();
  const instances = (geometry: THREE.BufferGeometry, material: THREE.Material, spots: readonly TreePlace[], name: string, set: (spot: TreePlace, i: number) => void) => {
    const mesh = own(new THREE.InstancedMesh(own(geometry), material, spots.length));
    spots.forEach((spot, i) => {
      pose.position.set(spot.x * h, groundHeight(spot.x, spot.z) * h, spot.z * h); pose.rotation.set(0, spot.turn, 0);
      set(spot, i); pose.updateMatrix(); mesh.setMatrixAt(i, pose.matrix);
    });
    mesh.computeBoundingSphere();
    return add(mesh, name);
  };
  const p = positionWorld.div(h) as Node;
  const rock = own(new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 }));
  rock.colorNode = mix(vec3(0.05, 0.047, 0.043), vec3(0.016, 0.022, 0.009), smoothstep(-0.1, 0.35, (mx_noise_float(p.mul(9)) as Node).add((positionLocal as Node).y.mul(0.2)))).mul((mx_noise_float(p.mul(40)) as Node).mul(0.4).add(0.9));
  instances(roughGeometry(5, 71, 0.3, 0.05, 7), rock, treePlaces(CLEARING.stones, 1.35, 4.2, 5), 'stones', (spot, i) => {
    const size = (0.035 + 0.085 * hash(i + 11) ** 2) * h; pose.scale.set(size * 1.25, size * 0.75, size * spot.scale);
  });

  const bark = own(new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 }));
  const plates = (mx_noise_float(p.mul(vec3(34, 6, 34))) as Node).add((mx_noise_float(p.mul(vec3(90, 22, 90))) as Node).mul(0.5));
  bark.colorNode = mix(vec3(0.045, 0.03, 0.021), vec3(0.42, 0.27, 0.18), smoothstep(-0.35, 0.55, plates));
  for (let shape = 0; shape < 2; shape += 1) {
    const spots = treePlaces(CLEARING.trunks, CLEARING.trees, 8, 23).filter((_, i) => i % 2 === shape);
    instances(trunkGeometry(shape * 2.7), bark, spots, 'trunks', (spot) => { const size = h * 7.5 * spot.scale; pose.scale.set(size * 0.9, size, size * 0.9); });
  }

  const needles = own(new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide }));
  needles.colorNode = mix(vec3(0.05, 0.054, 0.026), vec3(0.17, 0.155, 0.075), smoothstep(-0.3, 0.5, mx_noise_float(p.mul(11)) as Node));
  // Lit on both faces: a bough is a cloud of needles, not a sheet.
  needles.normalNode = transformNormalToView(normalize(vec3(p.x.negate(), 0, p.z.negate()).normalize().add(vec3(0, 0.6, 0))));
  for (let shape = 0; shape < 2; shape += 1) {
    const spots = treePlaces(CLEARING.firs, 4.6, CLEARING.forest, 131).filter((_, i) => i % 2 === shape);
    instances(firGeometry(shape * 19 + 3), needles, spots, 'firs', (spot, i) => { const size = h * (2.6 + 2.6 * hash(i + shape * 40 + 9)); pose.scale.set(size * 1.15, size, size * 1.15 * spot.scale ** 0.3); });
  }

  // Sky, hills and far tree line: one sphere, no light, behind everything.
  const sky = own(new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false }));
  const dir = (normalize(positionGeometry as Node) as Node).toVar() as Node, flat = (normalize(vec2(dir.x, dir.z)) as Node).toVar() as Node;
  const air = mix(vec3(...NIGHT.horizon), vec3(...NIGHT.zenith), smoothstep(0, 0.55, dir.y));
  // Stars: at most one per cell, faint for most, none near the haze.
  const cell = dir.mul(75), id = floor(cell) as Node, seed: Node = dot(id, vec3(1, 157, 113)).add(20000);
  const star = vec3(hashNode(seed), hashNode(seed.add(71)), hashNode(seed.add(137))).mul(0.6).add(0.2);
  const lit = hashNode(seed.add(211)), shine = lit.pow(14).mul(0.9).add(0.06);
  const twinkle = sin(inputs.time.mul(lit.mul(2).add(0.6)).add(lit.mul(400))).mul(0.18).add(0.82);
  const stars = smoothstep(0.17, 0.02, length(fract(cell).sub(star))).mul(shine).mul(twinkle).mul(smoothstep(0.1, 0.4, dir.y)).mul(float(hashNode(seed.add(307)).greaterThan(0.45)));
  const line = (base: number, waves: number, rate: number, jag: number, teeth: number) => (mx_noise_float(flat.mul(rate)) as Node).mul(waves).add(base)
    .add((mx_noise_float(flat.mul(teeth)) as Node).abs().mul(jag));
  const hills = smoothstep(0.004, -0.004, dir.y.sub(line(0.115, 0.07, 1.6, 0.012, 9)));
  const woods = smoothstep(0.003, -0.003, dir.y.sub(line(0.062, 0.02, 4, 0.03, 85)));
  const above: Node = air.add(vec3(0.85, 0.92, 1).mul(stars));
  // Mist lies at the foot of the woods.
  const mist = smoothstep(0.075, 0.03, dir.y).mul(0.76).add(0.24);
  sky.colorNode = mix(mix(above, vec3(...NIGHT.horizon).mul(0.62), hills), vec3(...NIGHT.horizon).mul(mist), woods);
  const dome = add(new THREE.Mesh(own(new THREE.SphereGeometry(h * CLEARING.sky, 48, 24)), sky), 'sky');
  dome.renderOrder = -10; dome.frustumCulled = false;
  return owned;
}

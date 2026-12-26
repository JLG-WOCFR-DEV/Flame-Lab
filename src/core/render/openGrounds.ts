/**
 * C217: a place of its own for the two large scenes. Drawing only, like the clearing (nightClearing.ts):
 * nothing here is an obstacle, a fuel or a light, and everything comes from fixed seeds.
 *
 *   plain   « Plaine », for the whirl: cracked earth to the horizon, dust drawn round the foot of the fire,
 *           a ceiling of storm clouds that turns with it, far mesas;
 *   quarry  « Carrière », for the blast: a gravel floor with the marks of the shots before, benches of cut
 *           stone all round that send the flash back, painted blocks, the last light of the day.
 *
 * Lengths are in heights of the recipe (`h`). The ground is flat where the fire and its debris are, and
 * nothing tall stands nearer than the trees of the clearing: the camera turns inside.
 */
import * as THREE from 'three/webgpu';
import {
  abs, cos, dot, float, floor, fract, hash as hashNode, length, log, max, mix, mx_noise_float, mx_noise_vec3, mx_worley_noise_vec2, normalWorldGeometry, normalize,
  positionGeometry, positionLocal, positionWorld, sin, smoothstep, transformNormalToView, vec2, vec3,
} from 'three/tsl';
import { roughGeometry } from './emberBed.ts';
import { CLEARING, hash, ringGround, smooth, treePlaces, type ClearingInputs } from './nightClearing.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

export const PLAIN = { flat: 2, stones: 26, /** Turns per second of the clouds. */ turn: 0.006 } as const;
/** Old shots: place, radius, darkness. */
const SCORCHES = [[-1.25, -0.75, 0.5, 0.55], [1.05, -1.2, 0.42, 0.5], [1.35, 0.7, 0.55, 0.45], [-0.8, 1.35, 0.4, 0.5]] as const;
export const QUARRY = { floor: 3.1, sides: 220, rubble: 90, blocks: 5 } as const;

const STORM = { low: [0.03, 0.034, 0.033], cloud: [0.0045, 0.0058, 0.0078], rift: [0.03, 0.035, 0.037] } as const;
const DUSK = { low: [0.088, 0.046, 0.03], high: [0.0036, 0.006, 0.0135] } as const;
/** Colours of the far haze (linear), shared by the fog, the sky and the background. */
export const STORM_HAZE = new THREE.Color(...STORM.low).multiplyScalar(0.55);
export const DUSK_HAZE = new THREE.Color(...DUSK.low).multiplyScalar(0.3);

/** The plain: flat, then long low swells. */
export function plainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  return smooth(PLAIN.flat, 12, r) * (0.1 * Math.sin(x * 0.31 + 0.9) * Math.cos(z * 0.27) + 0.05 * Math.sin(x * 0.7 - z * 0.5));
}

/** Points of the quarry from the middle outwards: distance, height, and how much the cut is uneven there. */
const PROFILE: readonly (readonly [number, number, number])[] = [
  [0.4, 0, 0], [0.9, 0, 0], [1.4, 0, 0], [2, 0, 0], [2.6, 0, 0], [QUARRY.floor, 0, 0.2], [3.42, 0.05, 0.6], [3.62, 0.16, 1],
  [3.68, 0.34, 1], [3.73, 0.5, 1], [3.78, 0.66, 0.8], [4.05, 0.68, 0.5], [4.4, 0.7, 0.8],
  [4.46, 0.86, 1], [4.51, 1.02, 1], [4.57, 1.2, 0.8], [4.9, 1.22, 0.5], [5.35, 1.25, 0.8],
  [5.42, 1.42, 1], [5.5, 1.62, 1], [5.7, 1.7, 0.8], [7, 1.78, 1], [12, 1.95, 1], [24, 2.2, 1], [41, 2.4, 0],
];

/** Floor and benches in one faceted mesh (units of h). A ramp leaves the pit on one side. */
export function quarryGeometry(): THREE.BufferGeometry {
  const { sides } = QUARRY, rows = PROFILE.map(([r, y, rough], level) => Array.from({ length: sides }, (_, k) => {
    const a = k / sides * 2 * Math.PI, wall = smooth(QUARRY.floor - 0.4, 3.7, r);
    // Long curves of the pit, then blocks cut at slightly different depths.
    const wide = 1 + wall * (0.05 * Math.sin(a * 3 + 0.8) + 0.04 * Math.sin(a * 5 + 2.1)), cut = Math.floor(k / 5), bench = Math.floor((level - 6) / 5);
    const jag = wall * (rough > 0 ? 0.24 * (hash(cut * 7.3 + bench * 31) - 0.4) + 0.022 * hash(k * 3.7 + bench * 11) : 0);
    // The ramp is at 2.5 rad, away from the first view.
    const off = Math.atan2(Math.sin(a - 2.5), Math.cos(a - 2.5)), ramp = 1 - 0.94 * Math.exp(-((off / 0.13) ** 4));
    const tall = ramp * (1 + 0.16 * Math.sin(a * 2 + 1.1) + 0.06 * Math.sin(a * 7) + 0.1 * (hash(cut * 2.9 + bench * 13) - 0.5)), bump = rough * wall * 0.03 * (hash(cut * 5.1 + level * 17) - 0.5);
    const d = r * wide + jag;
    return [Math.cos(a) * d, y === 0 ? 0 : Math.max(0, y * tall + bump), Math.sin(a) * d] as const;
  }));
  const points: number[] = [], put = (...corners: (readonly number[])[]) => corners.forEach((c) => points.push(...c));
  for (let k = 0; k < sides; k += 1) {
    const next = (k + 1) % sides; put([0, 0, 0], rows[0][next], rows[0][k]);
    for (let i = 1; i < rows.length; i += 1) put(rows[i - 1][k], rows[i][next], rows[i][k], rows[i - 1][k], rows[i - 1][next], rows[i][next]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Blocks of the firing range: in a loose arc behind the crate as it is first seen (units of h, turn in rad). */
export function blockPlaces(): { readonly x: number; readonly z: number; readonly turn: number; readonly tip: number; readonly roll: number; readonly sink: number }[] {
  return Array.from({ length: QUARRY.blocks }, (_, i) => {
    // Two together, a gap, then the others pushed about by the shots before.
    const a = -2.3 + [-0.66, -0.5, 0.2, 0.52, 0.98][i], r = [2.32, 2.56, 2.62, 2.25, 2.6][i];
    return {
      x: Math.cos(a) * r, z: Math.sin(a) * r, turn: -a + Math.PI / 2 + [0.1, -0.42, 0.7, -0.35, 1.1][i],
      tip: [0.05, -0.1, 0.34, 0.03, -0.07][i], roll: [-0.05, 0.07, -0.09, 0.12, 0.03][i], sink: [0.018, 0.03, 0.022, 0.034, 0.02][i],
    };
  });
}

/** A block with worn edges: a box cut fine enough to be dented, softest at its corners. */
function chippedBlock(): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(1, 1, 1, 14, 6, 5), at = box.getAttribute('position');
  for (let i = 0; i < at.count; i += 1) {
    const x = at.getX(i), y = at.getY(i), z = at.getZ(i), near = (v: number) => Math.max(0, Math.abs(v) - 0.38) / 0.12;
    const edges = near(x) * near(y) + near(y) * near(z) + near(x) * near(z), bite = Math.sin(x * 23 + z * 11) * Math.sin(y * 17 + x * 7) * 0.5 + 0.5;
    const pull = 1 - edges * (0.025 + 0.05 * bite);
    at.setXYZ(i, x * (1 - (1 - pull) * 0.45), y * pull, z * pull);
  }
  box.computeVertexNormals();
  return box;
}

/** What both places share: owned items, named meshes, instanced stones, the dome of the sky. */
function builder(group: THREE.Group, h: number, name: string) {
  const owned: { dispose(): void }[] = [], pose = new THREE.Object3D();
  const own = <T extends { dispose(): void }>(item: T): T => { owned.push(item); return item; };
  const add = <T extends THREE.Object3D>(object: T, part: string): T => { object.name = `core/${name}-${part}`; group.add(object); return object; };
  const instances = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number, part: string, set: (i: number, pose: THREE.Object3D) => void) => {
    const mesh = own(new THREE.InstancedMesh(own(geometry), material, count));
    for (let i = 0; i < count; i += 1) { pose.position.set(0, 0, 0); pose.rotation.set(0, 0, 0); pose.scale.setScalar(1); set(i, pose); pose.updateMatrix(); mesh.setMatrixAt(i, pose.matrix); }
    mesh.computeBoundingSphere();
    return add(mesh, part);
  };
  const dome = (colour: (dir: Node, flat: Node) => Node) => {
    const sky = own(new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false }));
    const dir = (normalize(positionGeometry as Node) as Node).toVar() as Node;
    sky.colorNode = colour(dir, (normalize(vec2(dir.x, dir.z)) as Node).toVar());
    const mesh = add(new THREE.Mesh(own(new THREE.SphereGeometry(h * CLEARING.sky, 48, 24)), sky), 'sky');
    mesh.renderOrder = -10; mesh.frustumCulled = false;
  };
  return { owned, own, add, instances, dome };
}
const noise = (at: Node): Node => mx_noise_float(at) as Node;
/** Relief: one draw of three values, a third of the cost of three draws. */
const relief = (at: Node): Node => mx_noise_vec3(at) as Node;
const rgb = (c: readonly [number, number, number]): Node => vec3(...c);
const turned = (at: Node, angle: Node): Node => vec2(at.x.mul(cos(angle)).sub(at.y.mul(sin(angle))), at.x.mul(sin(angle)).add(at.y.mul(cos(angle))));

export function buildPlain(group: THREE.Group, h: number, inputs: ClearingInputs): { dispose(): void }[] {
  const { owned, own, add, instances, dome } = builder(group, h, 'plain');
  const place = positionWorld.xz.div(h) as Node, r = (length(place) as Node).toVar() as Node;
  const soil = own(new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 }));
  const broad = noise(place.mul(1.3)).toVar() as Node, grain = noise(place.mul(26)).toVar() as Node;
  // Plates of dry mud: the crack runs where two centres are equally far. They fade before they shimmer.
  const plates = mx_worley_noise_vec2(place.mul(5.2).add(vec2(broad, grain).mul(0.14)), 1) as Node, gap = plates.y.sub(plates.x).toVar() as Node;
  const near = smoothstep(7, 1.5, r).toVar() as Node, crack = smoothstep(0.015, 0.075, gap).oneMinus().mul(near).toVar() as Node;
  const plate = mix(vec3(0.05, 0.036, 0.026), vec3(0.094, 0.068, 0.048), broad.mul(0.55).add(grain.mul(0.35)).add(0.5).clamp(0, 1));
  // Burnt under the whirl, then arms of dust that turn with it: a fixed spiral, turned as a whole.
  const burnt = smoothstep(0.95, 0.12, r.add(broad.mul(0.16)).add(grain.mul(0.05))).mul(0.8);
  // C219: loose, torn by a second noise that does not turn, so that no arm reads as a drawn line.
  const arm = turned(place, (log(r.max(0.05)) as Node).mul(1.45).sub((inputs.time as Node).mul(1.1)));
  const puffs = noise(arm.mul(2.6)).add(noise(arm.mul(6.5)).mul(0.6)).add(noise(arm.mul(17)).mul(0.42)).add(grain.mul(0.35));
  const dust = smoothstep(-0.15, 0.95, puffs.add(noise(place.mul(3.1).add(7.3)).mul(0.45))).mul(smoothstep(0.12, 0.5, r)).mul(smoothstep(2.1, 0.45, r));
  const dry = plate.mul(burnt.oneMinus()).mul(crack.mul(0.82).oneMinus());
  const tint = mix(dry, vec3(0.2, 0.15, 0.108), dust.mul(0.58));
  soil.colorNode = inputs.shadow ? tint.mul(inputs.shadow) : tint;
  const bumps = relief(place.mul(5.2)).mul(0.16).add(relief(place.mul(60)).mul(0.17)).add(relief(place.mul(130)).mul(0.12)) as Node;
  soil.normalNode = transformNormalToView(normalize(vec3(0, 1, 0).add(vec3(bumps.x, 0, bumps.y).mul(near.mul(0.8).add(0.2)))));
  const groundMesh = add(new THREE.Mesh(own(ringGround(h, plainHeight)), soil), 'ground');
  groundMesh.receiveShadow = true;

  const rock = own(new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 }));
  rock.colorNode = mix(vec3(0.04, 0.03, 0.024), vec3(0.085, 0.062, 0.046), noise((positionWorld as Node).div(h).mul(14)).add(0.5).clamp(0, 1));
  const spots = treePlaces(PLAIN.stones, 1.5, 9, 77);
  const plainStones = instances(roughGeometry(5, 37, 0.32, 0.06, 7), rock, spots.length, 'stones', (i, pose) => {
    const { x, z, turn, scale } = spots[i], size = (0.018 + 0.075 * hash(i + 11) ** 3) * h;
    pose.position.set(x * h, plainHeight(x, z) * h, z * h); pose.rotation.y = turn; pose.scale.set(size * 1.4, size * 0.7, size * scale);
  });
  plainStones.castShadow = true;
  plainStones.receiveShadow = true;

  dome((dir, flat) => {
    // A ceiling seen in perspective, turning about the axis of the whirl; it closes towards the horizon.
    const lift = dir.y.max(0.02).add(0.06), deck = turned(vec2(dir.x, dir.z).div(lift), (inputs.time as Node).mul(PLAIN.turn * 2 * Math.PI).add((log(length(vec2(dir.x, dir.z)).div(lift).max(0.05)) as Node).mul(0.7)));
    const mass = noise(deck.mul(0.55)).add(noise(deck.mul(1.3).add(4.7)).mul(0.5)).add(noise(deck.mul(3.1).add(2.2)).mul(0.24));
    const clouds = mix(rgb(STORM.cloud), rgb(STORM.rift), smoothstep(-0.25, 0.6, mass));
    const air = mix(rgb(STORM.low), clouds, smoothstep(0.015, 0.2, dir.y.add(mass.mul(0.035))));
    // Mesas: a noise cut flat at the top.
    const mesa = smoothstep(-0.05, 0.03, noise(flat.mul(2.3).add(5.1))).mul(0.034).add(smoothstep(0.12, 0.16, noise(flat.mul(4.1))).mul(0.022)).add(noise(flat.mul(40)).mul(0.0015)).add(0.006);
    return mix(air, rgb(STORM.low).mul(0.24), smoothstep(0.0022, -0.0022, dir.y.sub(mesa)));
  });
  return owned;
}

export function buildQuarry(group: THREE.Group, h: number, inputs: ClearingInputs): { dispose(): void }[] {
  const { owned, own, add, instances, dome } = builder(group, h, 'quarry');
  const p = positionWorld.div(h) as Node, place = p.xz as Node, r = (length(place) as Node).toVar() as Node;
  const up = (normalWorldGeometry as Node).y, bench = smoothstep(0.55, 0.85, up).toVar() as Node;
  const pit = own(new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 }));
  const broad = noise(place.mul(1.6)).toVar() as Node, grain = noise(p.mul(31)).toVar() as Node, fine = noise(p.mul(88)).toVar() as Node;
  // Cut stone: beds that dip slightly, and the vertical marks of the drills.
  const bed = p.y.add(place.x.mul(0.06)).add(broad.mul(0.09)).mul(7.5), row = floor(bed) as Node;
  const joint = smoothstep(0, 0.16, fract(bed)), drill = noise(vec3(p.x.mul(30), p.y.mul(1.2), p.z.mul(30)));
  const stone = mix(vec3(0.082, 0.066, 0.054), vec3(0.23, 0.19, 0.155), hashNode(row.add(40)).mul(0.6).add(grain.mul(0.3)).add(0.2).clamp(0, 1)).mul(joint.mul(0.6).add(0.4)).mul(drill.mul(0.45).add(0.95));
  // Gravel, and the soot of the shots before: blots with torn edges, one in the middle and older ones around (C219: no rays).
  const gravel = mix(vec3(0.042, 0.038, 0.035), vec3(0.115, 0.102, 0.09), grain.mul(0.5).add(fine.mul(0.6)).add(broad.mul(0.3)).add(0.42).clamp(0, 1));
  const torn = noise(place.mul(3.7)).mul(0.34).add(noise(place.mul(11)).mul(0.17)).add(grain.mul(0.1)).toVar() as Node;
  let soot = smoothstep(1.15, 0.2, r.add(torn)).mul(0.84) as Node;
  for (const [x, z, size, depth] of SCORCHES) soot = max(soot, smoothstep(size, size * 0.25, (length(place.sub(vec2(x, z))) as Node).add(torn.mul(0.6))).mul(depth)) as Node;
  const tint = mix(stone, gravel.mul(soot.oneMinus()), bench);
  pit.colorNode = inputs.shadow ? tint.mul(mix(float(1), inputs.shadow, bench)) : tint;
  pit.normalNode = transformNormalToView(normalize((normalWorldGeometry as Node).add(relief(p.mul(34)).mul(0.26)).add(relief(p.mul(120)).mul(0.24))));
  const mesh = add(new THREE.Mesh(own(quarryGeometry()), pit), 'ground');
  mesh.scale.setScalar(h);
  mesh.receiveShadow = true;

  const rock = own(new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 }));
  rock.colorNode = mix(vec3(0.075, 0.064, 0.055), vec3(0.2, 0.172, 0.146), noise(p.mul(13)).add(fine.mul(0.3)).add(0.5).clamp(0, 1));
  // Rubble at the foot of the first bench, a few pieces rolled further in.
  const rubbleMesh = instances(roughGeometry(4, 53, 0.42, 0.05, 6), rock, QUARRY.rubble, 'rubble', (i, pose) => {
    const a = hash(i + 5) * 2 * Math.PI, d = i % 6 === 0 ? 1.7 + 1.3 * hash(i + 71) : 2.95 + 0.5 * hash(i + 71), size = (0.022 + 0.11 * hash(i + 130) ** 3) * h;
    pose.position.set(Math.cos(a) * d * h, size * 0.15, Math.sin(a) * d * h); pose.rotation.set(hash(i + 9), hash(i + 8) * 6.3, hash(i + 7)); pose.scale.set(size * 1.2, size * 0.85, size);
  });
  rubbleMesh.castShadow = true;
  rubbleMesh.receiveShadow = true;
  // Concrete blocks, sunk and tipped by the shots before; the bands are nearly gone, gravel climbs their foot (C219).
  const paint = own(new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 })), on = positionLocal as Node;
  const band = smoothstep(0.47, 0.53, (abs(fract(on.x.add(on.y.mul(0.5)).mul(2.5)).sub(0.5) as Node) as Node).mul(2)), worn = smoothstep(0.02, 0.4, noise(p.mul(17)).add(noise(p.mul(6)).mul(0.5)).add(fine.mul(0.4))).mul(0.6);
  const foot = smoothstep(0.075, 0.012, p.y.add(grain.mul(0.03)));
  paint.colorNode = mix(mix(vec3(0.15, 0.138, 0.122), mix(vec3(0.16, 0.034, 0.024), vec3(0.235, 0.218, 0.19), band), worn.mul(smoothstep(0.04, 0.12, abs(on.y).oneMinus()))).mul(grain.mul(0.35).add(broad.mul(0.2)).add(0.85)), gravel, foot);
  const blocks = blockPlaces();
  const blocksMesh = instances(chippedBlock(), paint, blocks.length, 'blocks', (i, pose) => {
    const { x, z, turn, tip, roll, sink } = blocks[i]; pose.position.set(x * h, (0.075 - sink) * h, z * h); pose.rotation.set(tip, turn, roll, 'YXZ'); pose.scale.set(0.38 * h, 0.15 * h, 0.11 * h);
  });
  blocksMesh.castShadow = true;
  blocksMesh.receiveShadow = true;

  dome((dir, flat) => {
    // The last light lies low on one side: the black smoke stands out against it.
    const side = dot(flat, vec2(-0.68, -0.73)).mul(0.35).add(0.65);
    const air = mix(rgb(DUSK.low).mul(side), rgb(DUSK.high), smoothstep(0.02, 0.42, dir.y).pow(0.8));
    const streak = smoothstep(0.1, 0.55, noise(vec3(flat.x.mul(2.2), dir.y.mul(15), flat.y.mul(2.2)))).mul(smoothstep(0.42, 0.12, dir.y));
    const cell = dir.mul(75), seed: Node = dot(floor(cell) as Node, vec3(1, 157, 113)).add(20000);
    const star = vec3(hashNode(seed), hashNode(seed.add(71)), hashNode(seed.add(137))).mul(0.6).add(0.2);
    const stars = smoothstep(0.17, 0.02, length(fract(cell).sub(star))).mul((hashNode(seed.add(211)) as Node).pow(16)).mul(smoothstep(0.3, 0.6, dir.y));
    return air.mul(streak.mul(0.45).oneMinus()).add(vec3(0.85, 0.92, 1).mul(stars));
  });
  return owned;
}

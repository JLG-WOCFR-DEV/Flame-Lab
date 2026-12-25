/**
 * C213: the small wood laid under the logs of a cold hearth, and the match that lights it (lighting.ts).
 * Drawing only: no obstacle, no fuel, no readback. The twigs blacken from the contact outwards with a
 * glowing edge, then thin out and sink into the coals while the logs take over.
 */
import * as THREE from 'three/webgpu';
import { attribute, float, length, mix, mx_noise_float, positionLocal, positionWorld, smoothstep, uniform, uv, varying, vec2, vec3 } from 'three/tsl';
import { LIGHTING, ease, matchPose, type HearthLighting } from '../lighting.ts';
import type { Vec3 } from '../sim/emitters.ts';
import { emptySweep, smoothLine, sweep } from './sweep.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

export interface Twig {
  readonly from: Vec3; readonly to: Vec3; readonly radius: number;
  /** 0: twig with its bark; 1: split wood; 2: curled shaving. */ readonly pale: number;
  /** How far it strays from a straight line (m), and its side shoots. */ readonly bent: number; readonly shoots: number;
}

const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const spread = (n: number, width: number) => (hash(n) - 0.5) * width;

/**
 * C215: gathered by hand, not planed. Thin crooked branches thrown on the ground, others leaning on the logs
 * at their own heights, a few splinters of split wood and some shavings where the match goes.
 */
export function kindlingTwigs(): Twig[] {
  const [cx, , cz] = LIGHTING.contact, out: Twig[] = [];
  for (let i = 0; i < 13; i += 1) {
    const layer = i % 3, turn = layer * 1.15 - 0.7 + spread(i, 1), half = 0.05 + 0.075 * hash(i + 20) ** 1.5, r = 0.0018 + 0.0036 * hash(i + 40) ** 2;
    const x = cx - 0.035 + spread(i + 60, 0.17), z = cz - 0.02 + spread(i + 80, 0.12), y = 0.028 + layer * 0.009 + 0.005 * hash(i + 90);
    out.push({ from: [x - Math.cos(turn) * half, y, z - Math.sin(turn) * half], to: [x + Math.cos(turn) * half, y + 0.016 * hash(i + 95), z + Math.sin(turn) * half], radius: r, pale: i % 5 === 2 ? 1 : 0, bent: 0.009, shoots: i % 2 });
  }
  for (let i = 0; i < 15; i += 1) {
    // Neither evenly spaced nor all the way up: some stop short, some reach past the others.
    const a = -0.9 + (i / 14) * 3.1 + spread(i + 200, 0.55), reach = 0.05 + 0.085 * hash(i + 220), tall = 0.45 + 0.55 * hash(i + 280) ** 0.7, r = 0.0017 + 0.0046 * hash(i + 240) ** 2.2;
    const foot: Vec3 = [cx - 0.02 + Math.cos(a) * reach, 0.022, cz - 0.03 + Math.sin(a) * reach];
    const top: Vec3 = [cx - 0.075 + spread(i + 260, 0.13), 0.172, cz - 0.095 + spread(i + 300, 0.09)];
    const pale = i % 4 === 1 ? 1 : 0;
    out.push({ from: foot, to: [foot[0] + (top[0] - foot[0]) * tall, foot[1] + (top[1] - foot[1]) * tall, foot[2] + (top[2] - foot[2]) * tall], radius: pale ? r * 0.75 : r, pale, bent: 0.012 * tall, shoots: Math.floor(hash(i + 320) * 2.6) });
  }
  for (let i = 0; i < 6; i += 1) {
    const turn = hash(i + 600) * 6.28, x = cx - 0.01 + spread(i + 610, 0.09), z = cz + spread(i + 620, 0.05), long = 0.018 + 0.016 * hash(i + 630);
    out.push({ from: [x - Math.cos(turn) * long, 0.044, z - Math.sin(turn) * long], to: [x + Math.cos(turn) * long, 0.05 + 0.012 * hash(i + 640), z + Math.sin(turn) * long], radius: 0.0042, pale: 2, bent: 0, shoots: 0 });
  }
  return out;
}

const mixed = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** The line of a twig: a few knees, never through the ground. A shaving is a curl. */
export function twigLine({ from, to, radius, pale, bent }: Twig, seed: number): Vec3[] {
  if (pale === 2) return Array.from({ length: 22 }, (_, i) => { const u = i / 21, a = u * (9 + 5 * hash(seed + 3)), c = 0.0075 * (1.15 - 0.45 * u), [x, y, z] = mixed(from, to, u); return [x, y + c * Math.sin(a), z + c * Math.cos(a)]; });
  const knees = pale ? 2 : 5, points: Vec3[] = [from];
  for (let i = 1; i < knees; i += 1) {
    const [x, y, z] = mixed(from, to, (i + spread(seed + i, 0.5)) / knees), b = bent * (pale ? 0.25 : 1);
    points.push([x + spread(seed + i + 10, 2 * b), Math.max(radius * 1.3 + 0.004, y + spread(seed + i + 20, 1.2 * b)), z + spread(seed + i + 30, 2 * b)]);
  }
  return smoothLine([...points, to], pale ? 3 : 2);
}

/** Every twig in one geometry: a point on its line, an offset, and what the material needs. */
function kindlingGeometry(twigs: readonly Twig[]): THREE.BufferGeometry {
  const all = emptySweep(), skin: number[] = [];
  twigs.forEach((twig, k) => {
    const before = all.along.length, seed = k * 41 + 700, line = twigLine(twig, seed), { radius: r, pale } = twig;
    if (pale === 2) sweep(all, line, () => r, 6, 0.09);
    // Split wood keeps its corners; a branch thins out and swells at its knots.
    else if (pale) sweep(all, line, (u, turn) => r * (0.95 + 0.3 * hash(Math.round(turn * 10) + seed) - 0.25 * u), 5, 0.62);
    else {
      sweep(all, line, (u) => r * (1.12 - 0.5 * u + 0.3 * Math.max(0, Math.sin(u * 17 + seed)) ** 6), 7);
      for (let i = 0; i < twig.shoots; i += 1) {
        const at = line[Math.min(line.length - 2, 3 + i * 3 + Math.floor(3 * hash(seed + i + 40)))], next = line[line.length - 1], away = 0.02 + 0.03 * hash(seed + i + 50), a = hash(seed + i + 60) * 6.28;
        const tip: Vec3 = [at[0] + (next[0] - at[0]) * 0.35 + Math.cos(a) * away, Math.max(0.012, at[1] + (next[1] - at[1]) * 0.35 + 0.01), at[2] + (next[2] - at[2]) * 0.35 + Math.sin(a) * away];
        const knee: Vec3 = [(at[0] + tip[0]) / 2, (at[1] + tip[1]) / 2 + 0.004, (at[2] + tip[2]) / 2];
        sweep(all, smoothLine([at, knee, tip], 2), (u) => r * 0.55 * (1 - 0.5 * u), 5);
      }
    }
    for (let i = before; i < all.along.length; i += 1) skin.push(hash(k + 400), pale, all.along[i], hash(k + 500));
  });
  const geometry = new THREE.BufferGeometry(), put = (name: string, data: number[], size: number) => geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(data), size));
  put('position', all.spine.map((v, i) => v + all.offset[i]), 3); put('normal', all.normal, 3); put('twigSpine', all.spine, 3); put('twigOffset', all.offset, 3); put('twigSkin', skin, 4);
  geometry.setIndex(all.index);
  return geometry;
}

const UP = new THREE.Vector3(0, 1, 0), A = new THREE.Vector3();
/** Length and thickness of the match (m): a kitchen one, a little long to stay readable from the opening view. */
const MATCH = { length: 0.13, radius: 0.0018 } as const;

export class KindlingLook {
  readonly group = new THREE.Group();
  private readonly mesh: THREE.Mesh;
  private readonly match = new THREE.Group();
  private readonly flame: THREE.Mesh;
  /** Distance reached by the fire from the contact (m). */
  private readonly front = uniform(-1);
  private readonly damp = uniform(0);
  private readonly embers = uniform(1);
  private readonly strength = uniform(0);
  private readonly clock = uniform(0);
  private readonly charred = uniform(0);
  private readonly owned: { dispose(): void }[] = [];
  /** 0: as laid; 1: burnt down to nothing. */
  private readonly sunk = uniform(0);
  /** Light of the match for the scene, 0…1, and where it is. */
  light = 0;
  readonly at = new THREE.Vector3();

  constructor() {
    this.group.name = 'core/petit-bois';
    const geometry = kindlingGeometry(kindlingTwigs());
    const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
    const skin = attribute('twigSkin', 'vec4') as Node, spine = attribute('twigSpine', 'vec3') as Node, p = positionWorld as Node;
    // Each twig thins out and sinks in its own time.
    const own = smoothstep((skin.w as Node).mul(0.35), (skin.w as Node).mul(0.35).add(0.65), this.sunk as Node), low = own.mul(-0.75).add(1);
    material.positionNode = vec3(spine.x, spine.y.mul(low), spine.z).add((attribute('twigOffset', 'vec3') as Node).mul(own.oneMinus().max(0).sqrt()));
    // Fibres run along the twig: what varies fast is the direction around it.
    const seed = varying(skin) as Node, turn = varying(attribute('normal', 'vec3')) as Node;
    const grain = (mx_noise_float(vec3(turn.x.mul(2.4), seed.z.mul(26), turn.z.mul(2.4)).add(turn.y).add(seed.x.mul(60))) as Node).mul(0.5).add(0.5).toVar();
    const knots = smoothstep(0.62, 0.8, (mx_noise_float(vec3(seed.z.mul(70), seed.x.mul(90), 0.5)) as Node).mul(0.5).add(0.5));
    const bark = mix(mix(vec3(0.05, 0.032, 0.022), vec3(0.15, 0.105, 0.072), grain), vec3(0.13, 0.12, 0.1), seed.x.mul(0.7)).mul(knots.mul(0.5).oneMinus());
    const split = mix(vec3(0.21, 0.125, 0.06), vec3(0.4, 0.265, 0.145), grain).mul(seed.x.mul(0.45).add(0.65));
    const fresh = mix(bark, split, seed.y.min(1));
    const c = LIGHTING.contact, away = length(p.sub(vec3(c[0], c[1], c[2]))).add((mx_noise_float(p.mul(38)) as Node).mul(0.02));
    const past = (this.front as Node).sub(away).toVar();
    const black = smoothstep(-0.012, 0.02, past);
    material.colorNode = mix(fresh.mul(float(1).sub((this.damp as Node).mul(0.55))), vec3(0.012, 0.0105, 0.01), black);
    material.roughnessNode = mix(float(0.9), float(0.45), (this.damp as Node).mul(black.oneMinus()));
    // A bright edge where the fire advances, red cracks behind it.
    const edge = smoothstep(-0.006, 0.01, past).mul(smoothstep(0.06, 0.012, past));
    const zone = (mx_noise_float(vec3(turn.x.mul(0.9), seed.z.mul(38), turn.z.mul(0.9)).add(seed.x.mul(37))) as Node).mul(0.5).add(0.5);
    const crack = smoothstep(0.4, 0.8, zone).mul(black).mul(smoothstep(0.3, 0.06, past).mul(0.7).add(0.3));
    material.emissiveNode = mix(vec3(1, 0.1, 0.01), vec3(1, 0.34, 0.055), edge).mul(edge.mul(1.1).add(crack.mul(0.42))).mul(this.embers as Node);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false; this.mesh.castShadow = true;
    this.group.add(this.mesh);

    // The match hangs from its head: the origin of the group is the flame.
    const stick = new THREE.CylinderGeometry(MATCH.radius, MATCH.radius, MATCH.length, 6), head = new THREE.SphereGeometry(MATCH.radius * 1.9, 10, 8);
    stick.translate(0, MATCH.length / 2, 0); head.scale(1, 1.5, 1);
    const wood = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0 }), tip = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
    const burnt = smoothstep(0.007, -0.002, (positionLocal as Node).y.sub((this.charred as Node).mul(0.035)));
    wood.colorNode = mix(vec3(0.72, 0.54, 0.32), vec3(0.015, 0.013, 0.012), burnt);
    // Its own flame lights the stick from its end, too low for the shading to show it.
    wood.emissiveNode = (wood.colorNode as Node).mul(vec3(1, 0.62, 0.3)).mul(this.strength as Node).mul(smoothstep(0.13, 0.01, (positionLocal as Node).y)).mul(0.5);
    tip.colorNode = mix(vec3(0.35, 0.03, 0.02), vec3(0.015, 0.012, 0.011), smoothstep(0, 0.15, this.charred as Node));
    this.match.add(new THREE.Mesh(stick, wood), new THREE.Mesh(head, tip));

    const plane = new THREE.PlaneGeometry(0.046, 0.074);
    plane.translate(0, 0.0245, 0);
    const glow = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const q = uv() as Node, t = this.clock as Node, high = q.y.sub(0.14).div(0.8);
    const sway = (mx_noise_float(vec2(q.y.mul(1.6).sub(t.mul(2.6)), t.mul(0.7))) as Node).mul(high.max(0)).mul(0.16);
    const x = q.x.sub(0.5).add(sway).abs(), wide = high.max(0).pow(0.5).mul(high.oneMinus().max(0).pow(0.8)).mul(0.36);
    const body = smoothstep(wide, wide.mul(0.35), x).mul(smoothstep(0, 0.06, wide)), heart = smoothstep(wide.mul(0.7), 0, x).mul(smoothstep(0.95, 0.3, high));
    const blue = smoothstep(0.3, 0.02, high).mul(body);
    const halo = smoothstep(0.5, 0, length(q.sub(vec2(0.5, 0.42)).mul(vec2(1, 1.1)))).pow(3);
    glow.colorNode = mix(vec3(1, 0.34, 0.05), vec3(1, 0.72, 0.3), heart).mul(body).mul(blue.mul(0.7).oneMinus()).mul(2.6)
      .add(vec3(0.08, 0.2, 0.9).mul(blue).mul(0.5)).add(vec3(1, 0.36, 0.08).mul(halo).mul(0.12)).mul(this.strength as Node);
    this.flame = new THREE.Mesh(plane, glow);
    this.flame.renderOrder = 3;
    this.group.add(this.match, this.flame);
    this.owned.push(geometry, material, stick, head, wood, tip, plane, glow);
  }

  /** Once per image, at simulated `time`. Hidden on a hearth that was not laid cold. */
  update(lighting: HearthLighting, time: number, camera: THREE.Camera): void {
    const { phase, growth, match, laid } = lighting, fire = lighting.fireTime(time);
    // Burnt down between 1 and 13 s after the kindling was ablaze, when the priming dies.
    const sunk = !laid ? 1 : phase === 'feu' ? ease(1, 13, fire) : 0;
    this.mesh.visible = laid && sunk < 1;
    this.sunk.value = sunk;
    if (this.mesh.visible) {
      this.front.value = phase === 'feu' ? 1 : phase === 'prend' ? 0.015 + 0.36 * growth ** 0.8 : -1;
      this.damp.value = lighting.damp;
      this.embers.value = 0.75 + 0.25 * Math.sin(time * 3.1) * Math.sin(time * 1.7);
    }
    const pose = match === null ? null : matchPose(match, lighting.refused);
    this.match.visible = Boolean(pose?.visible);
    this.flame.visible = Boolean(pose && pose.visible && pose.flame > 0.01);
    this.light = this.flame.visible ? pose!.flame : 0;
    if (!pose?.visible) return;
    this.at.set(...pose.at);
    this.match.position.copy(this.at);
    // Held from the right and above, head down; it leans more as it reaches the wood.
    this.match.quaternion.setFromUnitVectors(UP, A.set(0.62, 0.42, 0.5).normalize());
    this.charred.value = Math.min(1, Math.max(0, match!) / 3);
    this.flame.position.copy(this.at);
    A.copy(camera.position).sub(this.at);
    this.flame.rotation.set(0, Math.atan2(A.x, A.z), 0);
    this.flame.scale.setScalar(0.35 + 0.65 * Math.min(1.5, pose.flame));
    this.strength.value = Math.min(1.4, pose.flame);
    this.clock.value = time;
  }

  dispose(): void { this.group.removeFromParent(); for (const item of this.owned) item.dispose(); this.owned.length = 0; }
}

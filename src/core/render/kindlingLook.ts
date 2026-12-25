/**
 * C213: the small wood laid under the logs of a cold hearth, and the match that lights it (lighting.ts).
 * Drawing only: no obstacle, no fuel, no readback. The twigs blacken from the contact outwards with a
 * glowing edge, then thin out and sink into the coals while the logs take over.
 */
import * as THREE from 'three/webgpu';
import { attribute, float, length, mix, mx_noise_float, positionLocal, positionWorld, smoothstep, uniform, uv, vec2, vec3 } from 'three/tsl';
import { LIGHTING, ease, matchPose, type HearthLighting } from '../lighting.ts';
import type { Vec3 } from '../sim/emitters.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

export interface Twig { readonly from: Vec3; readonly to: Vec3; readonly radius: number; /** 0: twig with its bark; 1: split wood. */ readonly pale: number }

const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

/** Two loose layers on the ground, then sticks that lean on the logs and meet above the contact. */
export function kindlingTwigs(): Twig[] {
  const [cx, , cz] = LIGHTING.contact, out: Twig[] = [];
  for (let i = 0; i < 12; i += 1) {
    const layer = i % 2, turn = (layer ? 0.95 : -0.55) + (hash(i) - 0.5) * 0.7, half = 0.075 + 0.05 * hash(i + 20), r = 0.0035 + 0.0035 * hash(i + 40);
    const x = cx - 0.03 + (hash(i + 60) - 0.5) * 0.13, z = cz - 0.02 + (hash(i + 80) - 0.5) * 0.11, y = 0.03 + layer * 0.011 + 0.004 * hash(i + 90);
    out.push({ from: [x - Math.cos(turn) * half, y, z - Math.sin(turn) * half], to: [x + Math.cos(turn) * half, y + 0.012 * (hash(i + 95) - 0.3), z + Math.sin(turn) * half], radius: r, pale: hash(i + 7) < 0.45 ? 1 : 0 });
  }
  for (let i = 0; i < 16; i += 1) {
    const a = -0.75 + (i / 15) * 2.9 + (hash(i + 200) - 0.5) * 0.2, reach = 0.09 + 0.045 * hash(i + 220), r = 0.0032 + 0.0042 * hash(i + 240);
    const top: Vec3 = [cx - 0.075 + (hash(i + 260) - 0.5) * 0.05, 0.135 + 0.035 * hash(i + 280), cz - 0.095 + (hash(i + 300) - 0.5) * 0.05];
    out.push({ from: [cx - 0.02 + Math.cos(a) * reach, 0.022, cz - 0.03 + Math.sin(a) * reach], to: top, radius: r, pale: hash(i + 17) < 0.5 ? 1 : 0 });
  }
  return out;
}

const UP = new THREE.Vector3(0, 1, 0), A = new THREE.Vector3(), B = new THREE.Vector3(), Q = new THREE.Quaternion(), M = new THREE.Matrix4(), S = new THREE.Vector3();
/** Length of the match (m), a long one for a fireplace. */
const MATCH = { length: 0.26, radius: 0.0034 } as const;

export class KindlingLook {
  readonly group = new THREE.Group();
  private readonly twigs = kindlingTwigs();
  private readonly mesh: THREE.InstancedMesh;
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
  private sunk = Number.NaN;
  /** Light of the match for the scene, 0…1, and where it is. */
  light = 0;
  readonly at = new THREE.Vector3();

  constructor() {
    this.group.name = 'core/petit-bois';
    const count = this.twigs.length, geometry = new THREE.CylinderGeometry(0.72, 1, 1, 7, 6), seeds = new Float32Array(count * 2);
    this.twigs.forEach((twig, k) => seeds.set([hash(k + 400), twig.pale], k * 2));
    geometry.setAttribute('twigSeed', new THREE.InstancedBufferAttribute(seeds, 2));
    const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
    const seed = attribute('twigSeed', 'vec2') as Node, p = positionWorld as Node;
    const grain = (mx_noise_float(vec3(positionLocal.x.mul(3), (positionLocal as Node).y.mul(5), positionLocal.z.mul(3)).add(seed.x.mul(60))) as Node).mul(0.5).add(0.5);
    const bark = mix(vec3(0.075, 0.045, 0.028), vec3(0.17, 0.115, 0.075), grain), split = mix(vec3(0.34, 0.21, 0.1), vec3(0.52, 0.36, 0.2), grain);
    const c = LIGHTING.contact, away = length(p.sub(vec3(c[0], c[1], c[2]))).add((mx_noise_float(p.mul(38)) as Node).mul(0.02));
    const past = (this.front as Node).sub(away).toVar();
    const black = smoothstep(-0.012, 0.02, past);
    material.colorNode = mix(mix(bark, split, seed.y).mul(float(1).sub((this.damp as Node).mul(0.55))), vec3(0.012, 0.0105, 0.01), black);
    material.roughnessNode = mix(float(0.9), float(0.45), (this.damp as Node).mul(black.oneMinus()));
    // A bright edge where the fire advances, red cracks behind it.
    const edge = smoothstep(-0.006, 0.01, past).mul(smoothstep(0.06, 0.012, past));
    const zone = (mx_noise_float(vec3(positionLocal.x.mul(0.9), (positionLocal as Node).y.mul(4.5), positionLocal.z.mul(0.9)).add(seed.x.mul(37))) as Node).mul(0.5).add(0.5);
    const crack = smoothstep(0.4, 0.8, zone).mul(black).mul(smoothstep(0.3, 0.06, past).mul(0.7).add(0.3));
    material.emissiveNode = mix(vec3(1, 0.1, 0.01), vec3(1, 0.34, 0.055), edge).mul(edge.mul(1.1).add(crack.mul(0.42))).mul(this.embers as Node);
    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.frustumCulled = false; this.mesh.castShadow = true;
    this.group.add(this.mesh);

    // The match hangs from its head: the origin of the group is the flame.
    const stick = new THREE.CylinderGeometry(MATCH.radius, MATCH.radius, MATCH.length, 6), head = new THREE.SphereGeometry(MATCH.radius * 1.9, 10, 8);
    stick.translate(0, MATCH.length / 2, 0); head.scale(1, 1.5, 1);
    const wood = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0 }), tip = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
    const burnt = smoothstep(0.014, -0.004, (positionLocal as Node).y.sub((this.charred as Node).mul(0.07)));
    wood.colorNode = mix(vec3(0.72, 0.54, 0.32), vec3(0.015, 0.013, 0.012), burnt);
    // Its own flame lights the stick from its end, too low for the shading to show it.
    wood.emissiveNode = (wood.colorNode as Node).mul(vec3(1, 0.62, 0.3)).mul(this.strength as Node).mul(smoothstep(0.3, 0.02, (positionLocal as Node).y)).mul(0.5);
    tip.colorNode = mix(vec3(0.35, 0.03, 0.02), vec3(0.015, 0.012, 0.011), smoothstep(0, 0.15, this.charred as Node));
    this.match.add(new THREE.Mesh(stick, wood), new THREE.Mesh(head, tip));

    const plane = new THREE.PlaneGeometry(0.075, 0.12);
    plane.translate(0, 0.04, 0);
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
    this.owned.push(geometry, material, stick, head, wood, tip, plane, glow, this.mesh);
    this.place(0);
  }

  /** Once per image, at simulated `time`. Hidden on a hearth that was not laid cold. */
  update(lighting: HearthLighting, time: number, camera: THREE.Camera): void {
    const { phase, growth, match, laid } = lighting, fire = lighting.fireTime(time);
    // Burnt down between 1 and 13 s after the kindling was ablaze, when the priming dies.
    const sunk = !laid ? 1 : phase === 'feu' ? ease(1, 13, fire) : 0;
    this.mesh.visible = laid && sunk < 1;
    if (this.mesh.visible) {
      this.front.value = phase === 'feu' ? 1 : phase === 'prend' ? 0.015 + 0.36 * growth ** 0.8 : -1;
      this.damp.value = lighting.damp;
      this.embers.value = 0.75 + 0.25 * Math.sin(time * 3.1) * Math.sin(time * 1.7);
      this.place(sunk);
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

  /** The twigs, thinner and lower as they burn (`sunk` 0…1). */
  private place(sunk: number): void {
    if (sunk === this.sunk) return;
    this.sunk = sunk;
    this.twigs.forEach((twig, k) => {
      const own = ease(0.35 * hash(k + 500), 0.65 + 0.35 * hash(k + 500), sunk), low = 1 - 0.75 * own;
      A.set(twig.from[0], twig.from[1] * low, twig.from[2]); B.set(twig.to[0], twig.to[1] * low, twig.to[2]);
      const long = A.distanceTo(B), thin = twig.radius * Math.sqrt(Math.max(0, 1 - own));
      Q.setFromUnitVectors(UP, S.copy(B).sub(A).normalize());
      M.compose(A.add(B).multiplyScalar(0.5), Q, S.set(thin, long, thin));
      this.mesh.setMatrixAt(k, M);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void { this.group.removeFromParent(); for (const item of this.owned) item.dispose(); this.owned.length = 0; }
}

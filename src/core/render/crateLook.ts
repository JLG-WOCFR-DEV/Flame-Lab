/**
 * C212: the crate of « Explosion », boards and battens that fly off at the blow and stay where they land.
 * Drawing only: closed-form paths on the simulated clock, no obstacle, no fuel, no readback.
 */
import * as THREE from 'three/webgpu';
import { abs, attribute, mix, mx_noise_float, positionLocal, smoothstep, uniform, vec3 } from 'three/tsl';
import { chance } from '../fx/stage.ts';
import type { Vec3 } from '../sim/emitters.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

export interface CrateSpec { /** Side of the cube (m), standing on the ground at the origin. */ readonly side: number }
export interface Board { readonly centre: Vec3; /** Full extents (m). */ readonly size: Vec3 }

/** Four boards on each of five faces, then the twelve battens of the edges. */
export function crateBoards({ side }: CrateSpec): Board[] {
  const h = side / 2, t = side * 0.05, w = side / 4, out: Board[] = [];
  for (let k = 0; k < 4; k += 1) {
    const at = -h + w * (k + 0.5), long = side * 0.98, wide = w * 0.93;
    for (const s of [-1, 1]) out.push({ centre: [0, h + at, s * (h - t)], size: [long, wide, t] }, { centre: [s * (h - t), h + at, 0], size: [t, wide, long] });
    out.push({ centre: [at, side - t / 2, 0], size: [wide, t, long] });
  }
  const b = side * 0.12;
  for (const x of [-1, 1]) for (const z of [-1, 1]) out.push({ centre: [x * h, h, z * h], size: [b, side * 1.02, b] });
  for (const y of [b / 2, side - b / 2]) for (const s of [-1, 1]) out.push({ centre: [0, y, s * h], size: [side, b, b * 0.9] }, { centre: [s * h, y, 0], size: [b * 0.9, b, side] });
  return out;
}

export interface BoardPose { readonly at: Vec3; /** Turn about `axis` (rad). */ readonly angle: number; readonly axis: Vec3; readonly landed: boolean }

const GRAVITY = 9.81;

/** Where a board is `t` seconds after the blow: a parabola to the ground, a short slide, then rest. */
export function boardPose(board: Board, k: number, side: number, seed: number, t: number): BoardPose {
  const [x, y, z] = board.centre, spin = (4 + 10 * chance(seed, k + 60)) * (chance(seed, k + 90) < 0.5 ? -1 : 1);
  // Lies flat at the end: the turn stops on a whole number of half turns about a level axis.
  const yaw = chance(seed, k + 120) * 2 * Math.PI, axis: Vec3 = [Math.cos(yaw), 0, Math.sin(yaw)];
  if (!(t > 0)) return { at: board.centre, angle: 0, axis, landed: false };
  const out = Math.hypot(x, z) + side * 0.05, turn = Math.atan2(z, x) + (chance(seed, k) - 0.5) * 1.1;
  const speed = (2.2 + 4.2 * chance(seed, k + 30)) * Math.min(1, 0.45 + out / side), rise = 2.5 + 5.5 * chance(seed, k + 45);
  const rest = Math.min(...board.size) / 2;
  const lands = (rise + Math.sqrt(rise * rise + 2 * GRAVITY * Math.max(0, y - rest))) / GRAVITY;
  const flown = Math.min(t, lands), slide = Math.max(0, t - lands), slid = 0.16 * speed * (1 - Math.exp(-slide / 0.16));
  const away = speed * flown + slid * 0.7, turns = Math.max(1, Math.round(Math.abs(spin) * lands / Math.PI)) * Math.PI * Math.sign(spin);
  return { at: [x + Math.cos(turn) * away, t < lands ? y + rise * flown - GRAVITY * flown * flown / 2 : rest, z + Math.sin(turn) * away], angle: turns * flown / lands, axis, landed: t >= lands };
}

/** The boards, one instanced mesh. */
export class CrateLook {
  readonly mesh: THREE.InstancedMesh;
  /** 0: fresh wood; 1: charred by the blow. Glow of the edges, 1 at the blow then gone. */
  private readonly burnt = uniform(0);
  private readonly glow = uniform(0);
  private readonly boards: readonly Board[];
  private readonly side: number;
  private drawn = Number.NaN;

  constructor(spec: CrateSpec) {
    this.boards = crateBoards(spec); this.side = spec.side;
    const geometry = new THREE.BoxGeometry(1, 1, 1), count = this.boards.length;
    const seeds = new Float32Array(count * 4), long = new Float32Array(count * 3);
    this.boards.forEach((b, k) => { seeds.set([chance(3, k), chance(5, k), chance(7, k), 0], k * 4); long.set(b.size, k * 3); });
    geometry.setAttribute('boardSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    geometry.setAttribute('boardSize', new THREE.InstancedBufferAttribute(long, 3));
    const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.86, metalness: 0 });
    const seed = attribute('boardSeed', 'vec4') as Node, size = attribute('boardSize', 'vec3') as Node;
    // Grain along the longest side of each board.
    const p = (positionLocal as Node).mul(size).div(spec.side), along = size.x.greaterThan(size.y.max(size.z)).select(vec3(1.1, 14, 14), size.y.greaterThan(size.z).select(vec3(14, 1.1, 14), vec3(14, 14, 1.1)));
    const grain = (mx_noise_float(p.mul(along).add(seed.xyz.mul(40))) as Node).mul(0.5).add(0.5);
    const fresh = mix(vec3(0.2, 0.115, 0.055), vec3(0.42, 0.27, 0.14), grain.mul(0.75).add(seed.x.mul(0.25)));
    // C215: charred through at once, under the smoke; only some splintered spots keep brown wood.
    const bare = smoothstep(0.25, 0.75, mx_noise_float(p.mul(2.6).add(seed.yzx.mul(30))) as Node).mul(seed.z).mul(0.42);
    const black = bare.oneMinus().mul(this.burnt).toVar();
    const coal = mix(vec3(0.007, 0.006, 0.0055), vec3(0.026, 0.022, 0.02), grain);
    material.colorNode = mix(fresh, mix(coal, vec3(0.1, 0.052, 0.024), bare), this.burnt);
    // Thin glowing cracks along the zero line of a noise.
    const crack = smoothstep(0.07, 0, abs(mx_noise_float(p.mul(9).add(seed.zxy.mul(20))) as Node)).mul(smoothstep(0, 0.35, mx_noise_float(p.mul(3).add(seed.xzy.mul(11))) as Node));
    // The long edges keep burning in the air: the boards stay readable against the night.
    const near = abs(positionLocal as Node).sub(0.5).abs().mul(size).toVar(), two = near.x.add(near.y).min(near.y.add(near.z)).min(near.x.add(near.z));
    const rim = smoothstep(0.016, 0.002, two.add((mx_noise_float(p.mul(16).add(seed.xyz.mul(9))) as Node).mul(0.012).add(0.004)));
    material.emissiveNode = mix(vec3(1, 0.09, 0.012), vec3(1, 0.24, 0.035), this.glow).mul(crack.mul(1.3).add(rim.mul(1.1))).mul(black).mul(this.glow);
    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.name = 'core/caisse'; this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.update(-1, 0);
  }

  /** `t`: seconds since the first blow, negative before it. Once every board has landed only the glow moves. */
  update(t: number, seed: number): void {
    const time = Math.max(-1, t);
    if (time === this.drawn) return;
    const still = this.drawn > 4 && time > this.drawn;
    this.drawn = time;
    this.burnt.value = time < 0 ? 0 : Math.min(1, time / 0.14);
    this.glow.value = time < 0 ? 0 : Math.exp(-time / 3.2);
    if (still) return;
    this.boards.forEach((board, k) => {
      const pose = boardPose(board, k, this.side, seed, time);
      MATRIX.makeRotationAxis(AXIS.set(...pose.axis), pose.angle);
      // At rest the thinnest side faces up: boards stood on edge before the blow lie down as they turn.
      if (time > 0) { const flat = layFlat(board); FLAT.identity().slerp(flat, Math.min(1, time / 0.5)); MATRIX.multiply(TURN.makeRotationFromQuaternion(FLAT)); }
      MATRIX.setPosition(...pose.at).multiply(TURN.makeScale(...board.size));
      this.mesh.setMatrixAt(k, MATRIX);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose(); }
}

const MATRIX = new THREE.Matrix4(), TURN = new THREE.Matrix4(), AXIS = new THREE.Vector3(), FLAT = new THREE.Quaternion();
const LEVEL = new THREE.Quaternion(), ON_X = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2), ON_Z = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const layFlat = ({ size: [x, y, z] }: Board): THREE.Quaternion => (y <= x && y <= z ? LEVEL : z <= x ? ON_X : ON_Z);

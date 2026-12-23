/**
 * C209: the pieces of the fallen logs, drawn as one mesh. Before the fall they fit together and nothing
 * tells them from whole logs; then the vertex shader plays the poses of rubble.ts at « time since the
 * fall of this group », read where the GPU wrote it. No CPU work per frame.
 */
import * as THREE from 'three/webgpu';
import { attribute, cross, exp, float, int, ivec2, ivec3, mix, normalGeometry, positionGeometry, select, texture, texture3D, varying } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CollapseView } from '../sim/FlameSolver.ts';
import { RUBBLE, type Rubble, type RubblePiece } from '../sim/rubble.ts';
import { logFrame } from '../sim/woodWetness.ts';
import { setLogAttributes } from './logSurface.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

/** Seconds for a fresh break, then for the wood itself, to lose its glow; what stays in the wood at the end. */
const COOLING = { fresh: 2.6, wood: 26, left: 0.12 } as const;
const SIDES = 18, RINGS = 3, hash = (n: number) => { const s = Math.sin(n * 91.7 + 17.3) * 43758.5453; return s - Math.floor(s); };

/** Splinters of the break at `cut` of a log: the same on its two sides, so that the pieces fit (share of the radius). */
const splinter = (cut: number, side: number, seed: number) => (hash(Math.round(cut * 1e4) + side * 3.1 + seed * 57) - 0.5) * 0.9 + 0.35 * Math.sin(side / SIDES * 2 * Math.PI + seed + cut * 9);

/** One piece in world space, before the fall: the uneven trunk of cabinLook.ts between two breaks. */
export function pieceGeometry(piece: RubblePiece, seed: number, index: number): THREE.BufferGeometry {
  const frame = logFrame(piece.log), position: number[] = [], normal: number[] = [], fresh: number[] = [], indices: number[] = [];
  const point = (y: number, angle: number, out: number, shift: number) => {
    const x = Math.cos(angle) * out, z = Math.sin(angle) * out, swell = frame.radius * (1.02 + 0.035 * Math.sin(y * 4.1 + seed * 2.3) + 0.02 * Math.sin(angle * 3 + y * 6 + seed));
    for (let k = 0; k < 3; k += 1) position.push(frame.mid[k] + frame.axis[k] * (y * frame.half + shift) + frame.e1[k] * x * swell - frame.e2[k] * z * swell);
  };
  const jag = (y: number, side: number, broken: boolean) => (broken ? splinter(y, side % SIDES, seed) * frame.radius * 0.5 : 0);
  for (let ring = 0; ring <= RINGS; ring += 1) for (let side = 0; side <= SIDES; side += 1) {
    const y = piece.from + (piece.to - piece.from) * ring / RINGS, angle = side / SIDES * 2 * Math.PI;
    point(y, angle, 1, ring === 0 ? jag(y, side, piece.broken[0]) : ring === RINGS ? jag(y, side, piece.broken[1]) : 0);
    for (let k = 0; k < 3; k += 1) normal.push(frame.e1[k] * Math.cos(angle) - frame.e2[k] * Math.sin(angle));
    fresh.push(0);
    if (ring < RINGS && side < SIDES) { const a = ring * (SIDES + 1) + side, b = a + SIDES + 1; indices.push(a, b, a + 1, b, b + 1, a + 1); }
  }
  for (const end of [0, 1] as const) {
    // The end: its centre, a ring half way with its own splinters, then the rim.
    const y = end ? piece.to : piece.from, broken = piece.broken[end], first = position.length / 3, sign = end ? 1 : -1;
    for (const [out, count] of [[0, 1], [0.55, SIDES + 1], [1, SIDES + 1]] as const) for (let side = 0; side < count; side += 1) {
      const angle = side / SIDES * 2 * Math.PI;
      point(y, angle, out, out === 1 ? jag(y, side, broken) : broken ? splinter(y, out ? side % SIDES + 40 : 99, seed) * frame.radius * 0.8 : 0);
      for (let k = 0; k < 3; k += 1) normal.push(frame.axis[k] * sign);
      fresh.push(Number(broken));
    }
    for (let side = 0; side < SIDES; side += 1) {
      const a = first + 1 + side, b = a + SIDES + 1, tri = (i: number, j: number, k: number) => (end ? indices.push(i, k, j) : indices.push(i, j, k));
      tri(first, a, a + 1); tri(a, b, a + 1); tri(b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry(), count = position.length / 3;
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setIndex(indices);
  setLogAttributes(geometry, frame, seed);
  const place = new Float32Array(count * 3), rest = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) { place.set([index, piece.group, fresh[i]], i * 3); rest.set(piece.rest, i * 3); }
  geometry.setAttribute('rubblePiece', new THREE.BufferAttribute(place, 3));
  geometry.setAttribute('rubbleRest', new THREE.BufferAttribute(rest, 3));
  return geometry;
}

export class RubbleLook {
  readonly geometry: THREE.BufferGeometry;
  /** Position of the vertices, and what the surface has to know of the move (logSurface.ts `moved`). */
  readonly position: Node;
  readonly moved: { readonly normal: Node; readonly heat: Node; readonly fresh: Node };
  private readonly poses: THREE.DataTexture;

  constructor(rubble: Rubble, view: CollapseView, seedOf: (piece: RubblePiece) => number) {
    const parts = rubble.pieces.map((piece, i) => pieceGeometry(piece, seedOf(piece), i));
    this.geometry = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    // The pieces leave the box of the house.
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 6);
    this.poses = new THREE.DataTexture(rubble.poses as Float32Array<ArrayBuffer>, rubble.frames, rubble.pieces.length * 2, THREE.RGBAFormat, THREE.FloatType);
    this.poses.name = 'core/rubble-poses';
    this.poses.minFilter = this.poses.magFilter = THREE.NearestFilter;
    this.poses.generateMipmaps = false;
    this.poses.needsUpdate = true;

    const place: Node = attribute('rubblePiece', 'vec3'), rest: Node = attribute('rubbleRest', 'vec3');
    const state: Node = (texture3D(view.state) as Node).load(ivec3(int(place.y.add(0.5)), 0, 0)).level(float(0));
    const since: Node = select(state.x.greaterThan(0.5), view.time.sub(state.y).max(0), float(-1)).toVar();
    const at: Node = since.max(0).mul(RUBBLE.rate).min(rubble.frames - 1.001).toVar(), frame: Node = int(at.floor()), row: Node = int(place.x.add(0.5)).mul(2);
    const pose = (line: Node): Node => mix((texture(this.poses) as Node).load(ivec2(frame, line)).level(float(0)), (texture(this.poses) as Node).load(ivec2(frame.add(1), line)).level(float(0)), at.fract());
    const middle: Node = pose(row).xyz.toVar(), q: Node = pose(row.add(1)).normalize().toVar();
    const turn = (v: Node): Node => { const t: Node = cross(q.xyz, v).mul(2); return v.add(t.mul(q.w)).add(cross(q.xyz, t)); };
    this.position = turn((positionGeometry as Node).sub(rest)).add(middle);
    this.moved = {
      normal: varying(turn(normalGeometry)),
      heat: varying(select(since.lessThan(0), float(1), mix(float(COOLING.left), float(1), exp(since.div(-COOLING.wood))))),
      fresh: varying(select(since.lessThan(0), float(0), place.z.mul(exp(since.div(-COOLING.fresh))))),
    };
  }

  dispose(): void { this.geometry.dispose(); this.poses.dispose(); }
}

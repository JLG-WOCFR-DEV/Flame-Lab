/**
 * C187: what lies under the logs: a low mound of ash, broken coals on it and a
 * ring of field stones around. Drawing only: nothing here is an obstacle, a
 * fuel or a light. The coals glow from the heat of their place on the ground
 * (sim/emberBed.ts), read in one small texture by both the ash and the coals.
 *
 * Layout and shapes are deterministic; the pattern is the baked tile of the
 * logs (barkTexture.ts, borrowed).
 */
import * as THREE from 'three/webgpu';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { float, floor, mix, normalWorld, positionGeometry, positionWorld, smoothstep, texture, texture3D, varying, vec2, vec3 } from 'three/tsl';
import { EMBER_BED, EmberBedHeat } from '../sim/emberBed.ts';
import type { FlameBrush } from '../sim/emitters.ts';
import { LOG_LOOK } from './logSurface.ts';

// @types/three types TSL chains loosely; the solver uses the same alias.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

export const BED_LOOK = { coals: 1100, stones: 14, ring: 0.52, mound: 0.024, reach: 0.4 } as const;

const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
/** Value noise in space, −1…1, for the shapes. */
function noise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
  const s = (t: number) => t * t * (3 - 2 * t), at = (i: number, j: number, k: number) => hash((ix + i) * 1.31 + (iy + j) * 57.7 + (iz + k) * 113.9);
  const mix1 = (p: number, q: number, t: number) => p + (q - p) * t;
  const plane = (k: number) => mix1(mix1(at(0, 0, k), at(1, 0, k), s(fx)), mix1(at(0, 1, k), at(1, 1, k), s(fx)), s(fy));
  return mix1(plane(0), plane(1), s(fz)) * 2 - 1;
}

/** A rough stone or coal: a subdivided icosahedron cut by a few planes, then pitted; radius about 1. */
export function roughGeometry(detail: number, seed: number, lumps: number, pits: number, cuts: number): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, detail);
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const planes = Array.from({ length: cuts }, (_, k) => {
    const y = hash(seed * 13 + k) * 2 - 1, a = hash(seed * 29 + k) * 2 * Math.PI, r = Math.sqrt(1 - y * y);
    return [Math.cos(a) * r, y, Math.sin(a) * r, 0.62 + 0.26 * hash(seed * 41 + k)] as const;
  });
  for (let i = 0; i < position.count; i += 1) {
    let x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const at = (f: number) => noise3(x * f + seed * 7.3, y * f + seed * 3.1, z * f - seed * 5.7);
    const grow = 1 + lumps * at(1.4), fine = pits * (at(4.3) + 0.55 * at(9.1) + 0.3 * at(19));
    x *= grow; y *= grow; z *= grow;
    for (const [nx, ny, nz, d] of planes) {
      const over = x * nx + y * ny + z * nz - d;
      if (over > 0) { x -= nx * over * 0.9; y -= ny * over * 0.9; z -= nz * over * 0.9; }
    }
    position.setXYZ(i, x * (1 + fine), y * (1 + fine), z * (1 + fine));
  }
  // Fine shapes are smooth: their vertices are shared, three to six times fewer to transform.
  if (detail <= 6) return smoothNormals(geometry, 0.5);
  geometry.deleteAttribute('uv'); geometry.deleteAttribute('normal');
  const smooth = mergeVertices(geometry, 1e-5);
  geometry.dispose();
  smooth.computeVertexNormals();
  return smooth;
}

/**
 * C242: a shard of charcoal. Wood that chars splits along and across the grain: blocks with flat faces, sharp edges,
 * one side longer. A box cut by a few planes; the faces stay flat.
 */
export function charcoalGeometry(seed: number): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(2, 1.5, 1.7, 3, 3, 3).toNonIndexed();
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const planes = Array.from({ length: 9 }, (_, k) => {
    const y = hash(seed * 13 + k) * 2 - 1, a = hash(seed * 29 + k) * 2 * Math.PI, r = Math.sqrt(1 - y * y);
    return [Math.cos(a) * r, y, Math.sin(a) * r, 0.62 + 0.3 * hash(seed * 41 + k)] as const;
  });
  for (let i = 0; i < position.count; i += 1) {
    let x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    for (const [nx, ny, nz, d] of planes) {
      const over = x * nx + y * ny + z * nz - d;
      if (over > 0) { x -= nx * over; y -= ny * over; z -= nz * over; }
    }
    const chip = 1 + 0.07 * noise3(x * 3.1 + seed * 7.3, y * 3.1, z * 3.1 - seed);
    position.setXYZ(i, x * chip, y * chip, z * chip);
  }
  geometry.deleteAttribute('uv');
  geometry.computeVertexNormals();
  return geometry;
}

/** Normals shared by the vertices at one place, partly: soft bodies that keep their facets. */
function smoothNormals(geometry: THREE.BufferGeometry, facets: number): THREE.BufferGeometry {
  geometry.computeVertexNormals();
  const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal') as THREE.BufferAttribute;
  const sums = new Map<string, [number, number, number]>();
  const key = (i: number) => `${position.getX(i).toFixed(4)},${position.getY(i).toFixed(4)},${position.getZ(i).toFixed(4)}`;
  for (let i = 0; i < position.count; i += 1) {
    const sum = sums.get(key(i)) ?? [0, 0, 0];
    sum[0] += normal.getX(i); sum[1] += normal.getY(i); sum[2] += normal.getZ(i);
    sums.set(key(i), sum);
  }
  const v = new THREE.Vector3(), flat = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    v.set(...sums.get(key(i))!).normalize(); flat.fromBufferAttribute(normal, i);
    v.lerp(flat, facets).normalize(); normal.setXYZ(i, v.x, v.y, v.z);
  }
  return geometry;
}

export interface CoalPlace { readonly x: number; readonly y: number; readonly z: number; readonly size: number; readonly seed: number }

export interface HearthStonePlace {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
  readonly rotX: number;
  readonly rotY: number;
  readonly rotZ: number;
  readonly index: number;
}

/** Deterministic ring of field stones around the hearth, shared by EmberBed and polar shadows (C240). */
export function hearthStonePlaces(center: readonly [number, number]): HearthStonePlace[] {
  return Array.from({ length: BED_LOOK.stones }, (_, i) => {
    const h = (n: number) => hash(i * 17 + n);
    const angle = (i + 0.35 * (h(1) - 0.5)) / BED_LOOK.stones * 2 * Math.PI;
    const r = BED_LOOK.ring * (0.97 + 0.08 * h(2));
    const wide = 0.105 + 0.035 * h(3);
    const tall = 0.052 + 0.026 * h(4);
    const deep = 0.07 + 0.022 * h(5);
    return {
      x: center[0] + Math.cos(angle) * r,
      y: tall * 0.5,
      z: center[1] + Math.sin(angle) * r,
      rx: wide,
      ry: tall,
      rz: deep,
      rotX: (h(6) - 0.5) * 0.25,
      rotY: Math.PI / 2 - angle + (h(7) - 0.5) * 0.5,
      rotZ: (h(8) - 0.5) * 0.3,
      index: i,
    };
  });
}

/** Height of the ash at (x, z) from the centre: a mound that thins out to the floor. */
export function ashHeight(x: number, z: number): number {
  const r = Math.hypot(x, z) / BED_LOOK.reach;
  return Math.max(0, 1 - r ** 2.2) * BED_LOOK.mound + 0.006 * noise3(x * 13, 0.5, z * 13) + 0.0025 * noise3(x * 37, 3.5, z * 37);
}

/** Coals on the ash: packed near the crossing, smaller and scattered towards the edge. */
export function coalPlaces(center: readonly [number, number]): CoalPlace[] {
  return Array.from({ length: BED_LOOK.coals }, (_, i) => {
    const share = (i + 0.5) / BED_LOOK.coals, r = BED_LOOK.reach * share ** 0.62 * (0.94 + 0.14 * hash(i + 500));
    const angle = i * 2.39996 + hash(i) * 0.8, x = Math.cos(angle) * r, z = Math.sin(angle) * r;
    // A few lumps, many crumbs.
    const size = (0.0035 + 0.0225 * hash(i + 900) ** 3.2) * (1.25 - 0.55 * share);
    return { x: center[0] + x, z: center[1] + z, y: Math.max(0, ashHeight(x, z)) + size * (0.15 + 0.5 * hash(i + 77)), size, seed: i };
  });
}

export class EmberBed {
  readonly group = new THREE.Group();
  readonly heat: EmberBedHeat;
  private readonly map: THREE.DataTexture;
  private readonly owned: { dispose(): void }[] = [];
  private disposed = false;

  constructor(bark: THREE.Texture, noise: THREE.Data3DTexture, center: readonly [number, number]) {
    this.heat = new EmberBedHeat(center);
    this.group.name = 'core/ember-bed';
    const { size, half } = EMBER_BED;
    this.map = new THREE.DataTexture(this.heat.bytes, size, size, THREE.RedFormat, THREE.UnsignedByteType);
    this.map.minFilter = this.map.magFilter = THREE.LinearFilter;
    this.map.unpackAlignment = 1;
    this.map.name = 'core/ember-heat';
    this.map.needsUpdate = true;
    this.owned.push(this.map);
    const heatAt = this.heatAt;

    // Ash: a disc raised in a mound, its foot below the floor.
    const mound = new THREE.PlaneGeometry(2.3 * half, 2.3 * half, 72, 72);
    mound.rotateX(-Math.PI / 2);
    const p = mound.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 1) p.setY(i, 0.003 + Math.max(0, ashHeight(p.getX(i), p.getZ(i))));
    mound.computeVertexNormals();
    const moundMesh = new THREE.Mesh(mound, this.ashMaterial(bark, noise, heatAt, center));
    moundMesh.position.set(center[0], 0, center[1]);
    moundMesh.name = 'core/ash';
    moundMesh.renderOrder = -1;
    moundMesh.receiveShadow = true;

    // Coals: three shapes, turned and flattened; one draw each.
    const places = coalPlaces(center), coal = this.coalMaterial(bark, noise, heatAt);
    const pose = new THREE.Object3D();
    for (let shape = 0; shape < 3; shape += 1) {
      const mine = places.filter((place) => place.seed % 3 === shape);
      const geometry = charcoalGeometry(5 + shape * 3);
      const mesh = new THREE.InstancedMesh(geometry, coal, mine.length);
      mine.forEach((place, i) => {
        const h = (k: number) => hash(place.seed * 7 + k);
        pose.position.set(place.x, place.y, place.z);
        pose.rotation.set((h(1) - 0.5) * 1.6, h(2) * 2 * Math.PI, (h(3) - 0.5) * 1.6);
        pose.scale.set(place.size * (0.9 + 0.9 * h(4) ** 2), place.size * (0.6 + 0.45 * h(5)), place.size * (0.65 + 0.45 * h(6)));
        pose.updateMatrix();
        mesh.setMatrixAt(i, pose.matrix);
      });
      mesh.name = 'core/coals';
      mesh.receiveShadow = true;
      this.owned.push(geometry, mesh);
      this.group.add(mesh);
    }

    // Stones: a ring with gaps, each its own turn and size.
    const stone = this.stoneMaterial(noise, heatAt, center);
    const stonePlaces = hearthStonePlaces(center);
    for (let shape = 0; shape < 3; shape += 1) {
      const geometry = roughGeometry(11, 31 + shape * 7, 0.3, 0.022, 8);
      const mine = stonePlaces.filter((place) => place.index % 3 === shape);
      const mesh = new THREE.InstancedMesh(geometry, stone, mine.length);
      mine.forEach((place, k) => {
        pose.position.set(place.x, place.y, place.z);
        pose.rotation.set(place.rotX, place.rotY, place.rotZ);
        pose.scale.set(place.rx, place.ry, place.rz);
        pose.updateMatrix();
        mesh.setMatrixAt(k, pose.matrix);
      });
      mesh.name = 'core/stones';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.owned.push(geometry, mesh);
      this.group.add(mesh);
    }
    this.owned.push(mound);
    this.group.add(moundMesh);
  }

  /** One simulated step (sim/emberBed.ts); uploads the small heat texture only when it changed. */
  step(dt: number, level: number, tools: readonly FlameBrush[]): void {
    if (this.heat.step(dt, level, tools)) this.map.needsUpdate = true;
  }

  reset(): void {
    this.heat.reset();
    this.map.needsUpdate = true;
  }

  private own<T extends { dispose(): void }>(item: T): T { this.owned.push(item); return item; }

  /** Heat 0…1 of the coals at a world position; readable by any surface near them. */
  readonly heatAt = (p: Node): Node => (texture(this.map, p.xz.div(2 * EMBER_BED.half).add(0.5)) as Node).level(float(0)).r;

  /** Fine ash and dust, red where it lies on hot coals; it fades into the floor. */
  private ashMaterial(bark: THREE.Texture, noise: THREE.Data3DTexture, heatAt: (p: Node) => Node, center: readonly [number, number]): THREE.MeshStandardNodeMaterial {
    const material = this.own(new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0, transparent: true, depthWrite: false }));
    const heat = heatAt(positionWorld).pow(0.6).toVar(), tile = (texture(bark, positionWorld.xz.mul(3.1)) as Node).toVar();
    const cloud = noiseAt(noise, positionWorld, 4.5).mul(0.6).add(noiseAt(noise, positionWorld, 17).mul(0.4)).toVar();
    const pale = smoothstep(0.32, 0.68, cloud);
    material.colorNode = mix(vec3(...LOG_LOOK.charcoal).mul(1.2), vec3(...LOG_LOOK.ash).mul(0.42), pale).mul(tile.a.mul(0.6).add(0.7));
    const r = positionWorld.xz.sub(vec2(center[0], center[1])).length().div(BED_LOOK.reach);
    material.opacityNode = smoothstep(1.12, 0.72, r.add(cloud.sub(0.5).mul(0.7)));
    // The heart of the bed shows between the coals.
    const grain = noiseAt(noise, positionWorld, 41).mul(0.6).add(tile.a.mul(0.4));
    const lit = heat.mul(smoothstep(0.42, 0.85, cloud.mul(0.75).add(grain.mul(0.5)).add(heat.mul(0.22)).sub(pale.mul(0.08)))).toVar();
    material.emissiveNode = emberTint(lit.mul(1.15)).mul(lit.mul(lit)).mul(1.9);
    return material;
  }

  /** Broken charcoal: black sides and cracks, a skin of ash on top, red underneath. */
  private coalMaterial(bark: THREE.Texture, noise: THREE.Data3DTexture, heatAt: (p: Node) => Node): THREE.MeshStandardNodeMaterial {
    const material = this.own(new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 }));
    const heat = heatAt(positionWorld).pow(0.6).toVar(), local = varying(positionGeometry) as Node;
    const uv = vec2(local.x.add(local.z.mul(0.6)), local.y.add(local.z.mul(0.8))).mul(0.11).add(floor(positionWorld.xz.mul(37)).mul(0.173));
    const tile = (texture(bark, uv) as Node).level(float(1.5)).toVar();
    const own = noiseAt(noise, positionWorld, 9).toVar(), zone = noiseAt(noise, positionWorld, 3.1);
    const up = smoothstep(-0.25, 0.85, normalWorld.y), depth = tile.g.oneMinus();
    const dust = smoothstep(0.72, 1.15, up.mul(0.62).add(own.mul(0.5)).add(tile.a.mul(0.18)).sub(heat.mul(0.12)).sub(depth.mul(0.3)));
    material.colorNode = mix(vec3(...LOG_LOOK.charcoal).mul(tile.b.mul(0.7).add(0.35)), vec3(...LOG_LOOK.ash).mul(tile.a.mul(0.4).add(0.25)), dust.mul(0.7)).mul(depth.mul(0.6).oneMinus());
    const open = up.oneMinus().mul(0.75).add(depth.mul(0.6)).add(own.sub(0.5).mul(0.9)).add(zone.sub(0.5).mul(1.1));
    const lit = smoothstep(mix(float(0.95), float(0.1), heat), mix(float(1.5), float(0.95), heat), open).mul(heat).mul(dust.mul(0.75).oneMinus()).toVar();
    material.emissiveNode = emberTint(lit).mul(lit).mul(1.7);
    return material;
  }

  private stoneMaterial(noise: THREE.Data3DTexture, heatAt: (p: Node) => Node, center: readonly [number, number]): THREE.MeshStandardNodeMaterial {
    const material = this.own(new THREE.MeshStandardNodeMaterial({ roughness: 0.94, metalness: 0 }));
    const wide = noiseAt(noise, positionWorld, 2.7).toVar(), fine = noiseAt(noise, positionWorld, 13).mul(0.6).add(noiseAt(noise, positionWorld, 31).mul(0.4)).toVar();
    const grey = mix(vec3(0.052, 0.046, 0.042), vec3(0.135, 0.122, 0.108), smoothstep(0.3, 0.7, wide.mul(0.6).add(fine.mul(0.4)))).mul(fine.mul(0.9).add(0.55));
    // Soot on the side that faces the fire.
    const away = positionWorld.xz.sub(vec2(center[0], center[1])).normalize().toVar(), facing = away.dot(normalWorld.xz).negate().toVar();
    const soot = smoothstep(0, 0.8, facing.add(wide.sub(0.5).mul(0.9)));
    const base = grey.mul(soot.mul(0.6).oneMinus()).mul(smoothstep(-0.01, 0.035, positionWorld.y).mul(0.65).add(0.35)).toVar();
    material.colorNode = base;
    material.emissiveNode = base.mul(vec3(1, 0.2, 0.05)).mul(heatAt(vec3(center[0], 0, center[1]).add(vec3(away.x, 0, away.y).mul(0.14)))).mul(smoothstep(-0.2, 1, facing)).mul(1.1);
    return material;
  }

  /** Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.removeFromParent();
    for (const item of this.owned) item.dispose();
    this.owned.length = 0;
  }
}

const noiseAt = (noise: THREE.Data3DTexture, p: Node, scale: number): Node => (texture3D(noise, p.mul(scale), 0) as Node).x;

/** Colour of an ember by its strength: deep red, red, orange. */
const emberTint = (lit: Node): Node => mix(mix(vec3(1, 0.04, 0.005), vec3(1, 0.14, 0.016), smoothstep(0.08, 0.5, lit)), vec3(1, 0.34, 0.065), smoothstep(0.5, 0.95, lit));

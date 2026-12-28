/**
 * Guide meshes (no simulation effect): the Lance flamethrower, the wind fan,
 * the jet trajectory dots and the flow arrows of the « Vent et courants » view.
 * Lit by the scene lights plus a fresnel rim tinted by the fire (CPU uniform).
 */
import * as THREE from 'three/webgpu';
import {
  Fn, abs, attribute, clamp, cross, dot, float, floor, length, max, mix, normalView, normalize, positionGeometry,
  positionViewDirection, pow, select, smoothstep, texture3D, uniform, vec3,
} from 'three/tsl';
import type { FlameSolver } from '../sim/FlameSolver.ts';
import type { ToolAim } from '../engine/FlameEngine.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

/** Fire tint of the rims, set each frame from the fire light (colour × intensity). */
export const guideRim = uniform(new THREE.Color(0, 0, 0));

export function rimmed(options: ConstructorParameters<typeof THREE.MeshStandardNodeMaterial>[0]): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial(options);
  const facing = abs(dot(normalView, positionViewDirection));
  material.emissiveNode = (guideRim as unknown as Node).mul(pow(float(1).sub(facing), 2.5)).add(material.emissive ? vec3(material.emissive.r, material.emissive.g, material.emissive.b).mul(material.emissiveIntensity) : vec3(0));
  return material;
}

/** Flamethrower, 1 unit = scale; nozzle tip at the origin, body toward -Z. */
export function createLanceProp(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'core/lance-prop';
  const metal = rimmed({ color: 0xa9adb3, roughness: 0.35, metalness: 0.6 });
  const dark = rimmed({ color: 0x2a2c31, roughness: 0.6, metalness: 0.3 });
  const tank = rimmed({ color: 0xb2362a, roughness: 0.42, metalness: 0.35 });
  const along = (geometry: THREE.BufferGeometry, z: number, y = 0) => geometry.rotateX(Math.PI / 2).translate(0, y, z);
  const pilot = new THREE.MeshStandardNodeMaterial({ color: 0x6d7177, roughness: 0.4, metalness: 0.7, emissive: 0xff7a2a, emissiveIntensity: 1.5 });
  const parts: [THREE.BufferGeometry, THREE.Material, string?][] = [
    [along(new THREE.CylinderGeometry(0.009, 0.013, 0.2, 16), -0.1), metal],
    [along(new THREE.CylinderGeometry(0.016, 0.012, 0.03, 16), -0.012), dark],
    [along(new THREE.CylinderGeometry(0.02, 0.02, 0.08, 18), -0.24), dark],
    [along(new THREE.CylinderGeometry(0.004, 0.004, 0.17, 8), -0.12, -0.022), metal],
    [new THREE.BoxGeometry(0.018, 0.065, 0.025).rotateX(-0.3).translate(0, -0.042, -0.23), dark],
    [new THREE.BoxGeometry(0.016, 0.05, 0.022).rotateX(-0.3).translate(0, -0.035, -0.13), dark],
    [along(new THREE.CylinderGeometry(0.032, 0.032, 0.15, 20), -0.27, -0.068), tank],
    [new THREE.SphereGeometry(0.032, 16, 10).translate(0, -0.068, -0.195), tank],
    [new THREE.SphereGeometry(0.032, 16, 10).translate(0, -0.068, -0.345), tank],
    [new THREE.TorusGeometry(0.011, 0.003, 8, 18), pilot, 'core/lance-pilot'],
  ];
  for (const [geometry, material, name] of parts) {
    const mesh = new THREE.Mesh(geometry, material);
    if (name) mesh.name = name;
    group.add(mesh);
  }
  return group;
}

/** Floor fan, 1 unit = scale; faces +Z (the wind), rotor spins about Z. */
export function createFanProp(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'core/fan-prop';
  const frame = rimmed({ color: 0xcfcac2, roughness: 0.45, metalness: 0.35 });
  const blade = rimmed({ color: 0x4f86ad, roughness: 0.4, metalness: 0.1, side: THREE.DoubleSide });
  const hubY = 0.62;
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D = group) => {
    const mesh = new THREE.Mesh(geometry, material);
    parent.add(mesh);
    return mesh;
  };
  add(new THREE.CylinderGeometry(0.2, 0.24, 0.04, 28).translate(0, 0.02, 0), frame);
  add(new THREE.CylinderGeometry(0.025, 0.03, hubY - 0.04, 12).translate(0, 0.04 + (hubY - 0.04) / 2, -0.06), frame);
  add(new THREE.TorusGeometry(0.33, 0.012, 8, 48).translate(0, hubY, 0), frame);
  add(new THREE.TorusGeometry(0.2, 0.006, 6, 40).translate(0, hubY, 0.03), frame);
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2;
    add(new THREE.BoxGeometry(0.005, 0.33, 0.005).translate(0, 0.165, 0.035).rotateZ(angle).translate(0, hubY, 0), frame);
  }
  add(new THREE.CylinderGeometry(0.06, 0.075, 0.14, 20).rotateX(Math.PI / 2).translate(0, hubY, -0.08), frame);
  const rotor = new THREE.Group();
  rotor.name = 'core/fan-rotor';
  rotor.position.set(0, hubY, 0);
  group.add(rotor);
  add(new THREE.SphereGeometry(0.05, 16, 10), frame, rotor);
  for (let i = 0; i < 4; i += 1) {
    const mesh = add(new THREE.BoxGeometry(0.11, 0.28, 0.008).translate(0, 0.17, 0), blade, rotor);
    mesh.rotation.set(0, 0.45, (i / 4) * Math.PI * 2, 'ZYX');
  }
  return group;
}

export const JET_DOTS = 16;

/** Glowing dots along the predicted jet: straight out of the nozzle, then rising (buoyancy). */
export function createJetTrail(): THREE.InstancedMesh {
  const material = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(5, 2.2, 0.6), transparent: true, opacity: 0.85, depthWrite: false, depthTest: false, toneMapped: false });
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6), material, JET_DOTS);
  mesh.name = 'core/jet-trail';
  mesh.renderOrder = 10;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return mesh;
}

/**
 * Write the jet trail: from `start` along `dir` (unit) for `length`, bending up
 * by `rise` × length at the end (quadratic). Dots shrink and thin out along it.
 */
export function placeJetTrail(mesh: THREE.InstancedMesh, start: THREE.Vector3, dir: THREE.Vector3, length: number, rise: number, radius: number, phase: number): void {
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  for (let i = 0; i < JET_DOTS; i += 1) {
    const s = ((i + phase) % JET_DOTS) / JET_DOTS;
    p.copy(start).addScaledVector(dir, s * length);
    p.y += rise * length * s * s;
    const r = radius * (1 - 0.6 * s);
    m.makeScale(r, r, r).setPosition(p);
    mesh.setMatrixAt(i, m);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

/**
 * Flow arrows sampled on the GPU from the velocity field (no readback): a
 * lattice of merged arrows, each turned along the local velocity and scaled
 * by its speed against `refSpeed`. Hidden arrows (slow air) collapse to a point.
 */
export function createFlowArrows(solver: FlameSolver, refSpeed: { value: number }): { mesh: THREE.Mesh; dispose(): void } {
  const [dx, dy, dz] = solver.grid.dims;
  const base = 7;
  const n = [base, Math.max(4, Math.round(base * dy / dx)), Math.max(3, Math.round(base * dz / dx))] as const;
  const count = n[0] * n[1] * n[2];
  const shaft = new THREE.CylinderGeometry(0.035, 0.035, 0.65, 6).translate(0, 0.325, 0);
  const head = new THREE.ConeGeometry(0.11, 0.35, 8).translate(0, 0.825, 0);
  const one = mergeTwo(shaft, head);
  const vertices = one.getAttribute('position').count;
  const positions = new Float32Array(vertices * 3 * count);
  const ids = new Float32Array(vertices * count);
  const index: number[] = [];
  const source = one.getAttribute('position').array as Float32Array;
  const sourceIndex = one.getIndex()!.array;
  for (let a = 0; a < count; a += 1) {
    positions.set(source, a * vertices * 3);
    ids.fill(a, a * vertices, (a + 1) * vertices);
    for (let k = 0; k < sourceIndex.length; k += 1) index.push(sourceIndex[k] + a * vertices);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('arrowId', new THREE.BufferAttribute(ids, 1));
  geometry.setIndex(index);
  shaft.dispose(); head.dispose(); one.dispose();

  const { min, size } = solver.bounds;
  const boxMin = vec3(min.x, min.y, min.z), boxSize = vec3(size.x, size.y, size.z);
  const counts = vec3(...n);
  const cell = Math.min(size.x / n[0], size.y / n[1], size.z / n[2]);
  const ref = uniform(refSpeed.value);
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, toneMapped: false });
  const id = attribute('arrowId', 'float') as unknown as Node;
  const cellOf = vec3(id.mod(n[0]), floor(id.div(n[0])).mod(n[1]), floor(id.div(n[0] * n[1])));
  const uvw = cellOf.add(0.5).div(counts);
  const velocity = texture3D(solver.velocity, uvw, 0).xyz;
  const speed = length(velocity);
  const along = select(speed.greaterThan(1e-4), velocity.div(max(speed, 1e-4)), vec3(0, 1, 0));
  const helper = select(abs(along.y).greaterThan(0.95), vec3(1, 0, 0), vec3(0, 1, 0));
  const side = normalize(cross(helper, along));
  const other = cross(along, side);
  const relative = speed.div(ref);
  const scale = smoothstep(0.08, 0.2, relative).mul(clamp(relative, 0.35, 1.4)).mul(cell * 0.95);
  material.positionNode = Fn(() => {
    const local = positionGeometry;
    const centre = boxMin.add(uvw.mul(boxSize));
    return centre.add(side.mul(local.x).add(along.mul(local.y)).add(other.mul(local.z)).mul(scale));
  })();
  const t = clamp(relative, 0, 1);
  material.colorNode = mix(mix(vec3(0.3, 0.55, 1), vec3(0.4, 1, 0.6), smoothstep(0, 0.5, t)), vec3(1, 0.45, 0.15), smoothstep(0.5, 1, t)).mul(1.6);
  material.opacity = 0.9;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'core/flow-arrows';
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.onBeforeRender = () => { ref.value = refSpeed.value; };
  return { mesh, dispose() { geometry.dispose(); material.dispose(); } };
}

function mergeTwo(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const pa = a.getAttribute('position').array as Float32Array, pb = b.getAttribute('position').array as Float32Array;
  const ia = a.getIndex()!.array, ib = b.getIndex()!.array;
  const merged = new THREE.BufferGeometry();
  const positions = new Float32Array(pa.length + pb.length);
  positions.set(pa); positions.set(pb, pa.length);
  const offset = pa.length / 3;
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setIndex([...ia, ...Array.from(ib, v => v + offset)]);
  return merged;
}

/** Expanding translucent shell of a detonation; scaled and faded by the core. */
export function createShockRing(): THREE.Mesh {
  const material = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(1.2, 0.85, 0.55), transparent: true, opacity: 0, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const facing = abs(dot(normalView, positionViewDirection));
  material.opacityNode = pow(float(1).sub(facing), 5).mul(uniformOpacity(material));
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), material);
  mesh.name = 'core/shock-ring';
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 9;
  return mesh;
}

function uniformOpacity(material: THREE.Material): Node {
  const u = uniform(0);
  u.onObjectUpdate(() => material.opacity);
  return u as unknown as Node;
}

export interface GuideMeshUpdate {
  readonly lance: THREE.Group;
  readonly fan: THREE.Group;
  readonly jetTrail: THREE.InstancedMesh;
  readonly viewActive: boolean;
  readonly aim: ToolAim | null;
  readonly camera: THREE.PerspectiveCamera;
  readonly worldHeight: number;
  readonly bounds: { readonly min: THREE.Vector3; readonly size: THREE.Vector3 };
  readonly effectiveWind: readonly [number, number, number];
  readonly dressed: boolean;
  readonly now: number;
  readonly dt: number;
  readonly scratchRight: THREE.Vector3;
  readonly scratchUp: THREE.Vector3;
  readonly scratchToward: THREE.Vector3;
  readonly scratchJetStart: THREE.Vector3;
}

/** C239 (Rule 6 extraction from FlameCore.ts): place the guide lance, jet trail and wind fan. */
export function updateGuideMeshes(u: GuideMeshUpdate): void {
  const { lance, fan, jetTrail, viewActive, aim, camera, worldHeight: h, bounds, effectiveWind, dressed, now, dt } = u;
  lance.visible = !viewActive && aim?.tool === 'lance';
  jetTrail.visible = lance.visible;
  if (lance.visible && aim) {
    const [px, py, pz] = aim.point;
    const [fx, fy, fz] = aim.cameraForward;
    const dir = u.scratchToward.set(fx, Math.max(fy, 0) + 0.1, fz).normalize();
    const cam = camera.position;
    const distance = Math.max(1e-3, Math.hypot(px - cam.x, py - cam.y, pz - cam.z));
    const size = Math.min(distance * 0.42, h * 0.5);
    const right = u.scratchRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    const up = u.scratchUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
    const side = size * 0.3, drop = size * 0.22, back = size * 0.12;
    lance.position.set(
      px + right.x * side - up.x * drop - dir.x * back,
      py + right.y * side - up.y * drop - dir.y * back,
      pz + right.z * side - up.z * drop - dir.z * back,
    );
    lance.scale.setScalar(size);
    lance.lookAt(lance.position.x + dir.x, lance.position.y + dir.y, lance.position.z + dir.z);
    u.scratchJetStart.set(px, py, pz);
    placeJetTrail(jetTrail, u.scratchJetStart, dir, h * 0.4, 0.35, Math.max(h * 0.008, size * 0.02), (now * 6) % 16);
    const tip = lance.getObjectByName('core/lance-pilot') as THREE.Mesh | undefined;
    const glow = tip?.material as THREE.MeshStandardNodeMaterial | undefined;
    if (glow) glow.emissiveIntensity = aim.active ? 6 : 1.5;
  }
  const [wx, , wz] = effectiveWind;
  const speed = Math.hypot(wx, wz);
  fan.visible = !viewActive && speed > 0.02 && !dressed;
  if (fan.visible) {
    const { min, size } = bounds;
    const ux = wx / speed, uz = wz / speed;
    const centerX = min.x + size.x / 2, centerZ = min.z + size.z / 2;
    const reach = Math.abs(ux) * size.x / 2 + Math.abs(uz) * size.z / 2 + h * 0.18;
    const scale = h * 0.55;
    fan.position.set(centerX - ux * reach, min.y, centerZ - uz * reach);
    fan.scale.setScalar(scale);
    fan.lookAt(centerX, min.y, centerZ);
    const rotor = fan.getObjectByName('core/fan-rotor');
    if (rotor) rotor.rotation.z += dt * Math.min(40, 4 + speed * 12);
  }
}

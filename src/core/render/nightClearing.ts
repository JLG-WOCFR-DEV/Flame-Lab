/**
 * C201/C220: « Clairière », a night forest décor around the fire. Drawing only:
 * damp earth and moss transitioning to needles and grass, varied mossy stones,
 * rooted pine/oak trunks with low branches, silver birches, layered firs,
 * broadleaf silhouettes, ferns, stumps, a mossy fallen log, low drifting mist,
 * moonlit hills, thin clouds, moon and stars. Nothing here is an obstacle, a
 * fuel or a light on the simulation.
 *
 * Everything is generated here from fixed seeds: no image, no model, no
 * download. Lengths are in heights of the recipe (`h`), like the other décors.
 * The ground stays flat where the fire, its stones and its tools are.
 */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, cos, dot, float, floor, fract, hash as hashNode, length, mix, mx_noise_float, mx_noise_vec3,
  normalWorldGeometry, normalize, positionGeometry, positionLocal, positionWorld, sin, smoothstep, transformNormalToView, uv, varying, vec2, vec3,
} from 'three/tsl';
import { roughGeometry } from './emberBed.ts';
import { createPolarShadowTexture, samplePolarShadowNode, type PolarShadowOccluder } from './polarShadows.ts';
import { windBendMainNode, windDetailFlutterNode } from './windBend.ts';
import {
  CLEARING,
  MOON_AZIMUTH,
  MOON_DIR,
  birchGeometry,
  bladePlaces,
  broadleafGeometry,
  clearingForestLayout,
  fallenLogGeometry,
  fernGeometry,
  firGeometry,
  groundHeight,
  hash,
  needlePlaces,
  ringGround,
  smooth,
  stumpGeometry,
  treePlaces,
  trunkGeometry,
  type Blade,
  type ClearingForestLayout,
  type FallenLogPlace,
  type FernPlace,
  type NeedlePlace,
  type StonePlace,
  type TreePlace,
} from './clearingGeometry.ts';

export {
  CLEARING,
  MOON_AZIMUTH,
  MOON_DIR,
  birchGeometry,
  bladePlaces,
  broadleafGeometry,
  clearingForestLayout,
  fallenLogGeometry,
  fernGeometry,
  firGeometry,
  groundHeight,
  hash,
  needlePlaces,
  ringGround,
  smooth,
  stumpGeometry,
  treePlaces,
  trunkGeometry,
  type Blade,
  type ClearingForestLayout,
  type FallenLogPlace,
  type FernPlace,
  type NeedlePlace,
  type StonePlace,
  type TreePlace,
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

export interface ClearingInputs {
  /** Seconds of the scene, and the lean of the wind (Weather). */
  readonly time: Node;
  readonly slant: Node;
  /** Shadow of the smoke on the ground, as on the studio floor; null when there is none. */
  readonly shadow: Node | null;
  /** Optional hearth centre & ring stone occluders for baked 2D polar shadows (C240). */
  readonly hearthCenter?: readonly [number, number];
  readonly hearthStones?: readonly PolarShadowOccluder[];
  /** Optional uniform modulating polar shadows (reduced when cube shadow map is active). */
  readonly polarShadowStrength?: Node;
}

const NIGHT = { zenith: [0.0014, 0.0028, 0.0082], horizon: [0.008, 0.014, 0.029] } as const;
/** Colour of the far haze (linear), shared by the fog, the sky and the background. */
export const NIGHT_HAZE = new THREE.Color(...NIGHT.horizon);

const noise = (at: Node): Node => mx_noise_float(at) as Node;
const relief = (at: Node): Node => mx_noise_vec3(at) as Node;

/** Precomputed moon tangent basis (constant JS unit vectors). */
const MR_LEN = Math.hypot(-MOON_DIR[2], MOON_DIR[0]);
const MOON_RIGHT: readonly [number, number, number] = [-MOON_DIR[2] / MR_LEN, 0, MOON_DIR[0] / MR_LEN];
const MOON_UP: readonly [number, number, number] = [
  MOON_DIR[1] * MOON_RIGHT[2] - MOON_DIR[2] * MOON_RIGHT[1],
  MOON_DIR[2] * MOON_RIGHT[0] - MOON_DIR[0] * MOON_RIGHT[2],
  MOON_DIR[0] * MOON_RIGHT[1] - MOON_DIR[1] * MOON_RIGHT[0],
];

/** Builds the décor in `group`; returns what the caller must dispose. */
export function buildClearing(group: THREE.Group, h: number, inputs: ClearingInputs): { dispose(): void }[] {
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(item: T): T => { owned.push(item); return item; };
  const add = <T extends THREE.Object3D>(object: T, name: string): T => { object.name = `core/clearing-${name}`; group.add(object); return object; };
  const p = positionWorld.div(h) as Node;
  const place = p.xz as Node;
  const moonVec = vec3(MOON_DIR[0], MOON_DIR[1], MOON_DIR[2]);
  const moonFlat = normalize(vec2(MOON_DIR[0], MOON_DIR[2]));

  // Subtle moonlight fill & rim away from the hot hearth core: warm amber -> deep cool night blue.
  const moonFill = (albedo: Node, worldN: Node, rimStrength: number): Node => {
    const far = smoothstep(1.35, 4.4, length(place));
    const skyUp = worldN.y.mul(0.5).add(0.5);
    const moonFace = dot(worldN, moonVec).mul(0.5).add(0.5);
    const viewDir = normalize((cameraPosition as Node).sub(positionWorld as Node)) as Node;
    const fresnel = float(1).sub(abs(dot(viewDir, worldN))).clamp(0, 1).pow(2.8);
    const skyGlow = vec3(0.005, 0.009, 0.021).mul(skyUp.mul(0.55).add(0.45));
    const wrap = vec3(0.008, 0.014, 0.032).mul(moonFace.pow(1.6));
    const rim = vec3(0.013, 0.024, 0.054).mul(fresnel.mul(moonFace).mul(rimStrength));
    return albedo.mul(skyGlow.add(wrap)).add(rim).mul(far);
  };

  // Directional moonlight illuminating normal-mapped bark, stones, soil and grass.
  const moonLight = own(new THREE.DirectionalLight(0x8cb4ff, 0.22));
  moonLight.position.set(MOON_DIR[0] * h * 24, MOON_DIR[1] * h * 24, MOON_DIR[2] * h * 24);
  add(moonLight, 'moonlight');

  // --- Layout + baked 2D polar shadow map (C240, 0 compute passes per frame) ---
  const layout = clearingForestLayout();
  const polarCenter: readonly [number, number] = inputs.hearthCenter ?? [0, 0];
  const polarNear = 0.23 * h;
  const polarFar = 6.5 * h;
  const polarOccluders: PolarShadowOccluder[] = [
    ...(inputs.hearthStones ?? []),
    ...layout.stones
      .filter((s) => Math.hypot(s.x, s.z) < 4.5)
      .map((s) => ({
        x: s.x * h,
        y: (groundHeight(s.x, s.z) + s.size * 0.14) * h,
        z: s.z * h,
        rx: s.size * 1.28 * h,
        ry: s.size * 0.72 * h,
        rz: s.size * s.scale * h,
        yaw: s.turn,
      })),
    ...layout.trunks
      .filter((t) => Math.hypot(t.x, t.z) < 5.2)
      .map((t) => ({
        x: t.x * h,
        y: (groundHeight(t.x, t.z) + 1.5 * t.scale) * h,
        z: t.z * h,
        rx: 0.22 * h * t.scale,
        ry: 3.0 * h * t.scale,
        rz: 0.22 * h * t.scale,
      })),
  ];
  const polarTex = own(createPolarShadowTexture({
    center: polarCenter,
    lampY: 0.15 * h,
    lampRadius: 0.11 * h,
    near: polarNear,
    far: polarFar,
    occluders: polarOccluders,
    heightAt: (wx, wz) => groundHeight(wx / h, wz / h) * h,
  }));
  const polarStrength = inputs.polarShadowStrength ?? float(1);
  const polarShadow = samplePolarShadowNode(polarTex, positionWorld, polarCenter, polarNear, polarFar, polarStrength) as Node;
  const groundShade = (inputs.shadow ? polarShadow.mul(inputs.shadow) : polarShadow) as Node;

  // --- Ground: ash ring, damp earth, pine needles, dead leaves and moss ---
  const ground = own(ringGround(h, groundHeight));
  const soil = own(new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 }));
  const broad = noise(place.mul(1.45)).toVar() as Node;
  const med = relief(place.mul(16)).toVar() as Node;
  const fine = relief(place.mul(68)).toVar() as Node;
  const r = length(place).toVar() as Node;
  const ashEdge = smoothstep(0.62, 0.34, r.add(broad.mul(0.06)).add(med.x.mul(0.03)));
  const grown = smoothstep(0.36, 1.15, r.add(broad.mul(0.22)).add(med.x.mul(0.08)));
  const dampEarth = mix(vec3(0.026, 0.019, 0.014), vec3(0.056, 0.04, 0.027), med.x.mul(0.55).add(fine.x.mul(0.45)).add(0.5).clamp(0, 1));
  const ashed = mix(dampEarth, vec3(0.034, 0.031, 0.029), ashEdge.mul(0.55));
  const needleLitter = mix(vec3(0.056, 0.035, 0.017), vec3(0.096, 0.059, 0.027), med.x.mul(0.5).add(fine.x.mul(0.5)).add(0.48).clamp(0, 1));
  const mossPatch = mix(vec3(0.018, 0.03, 0.012), vec3(0.044, 0.06, 0.022), broad.mul(0.5).add(fine.x.mul(0.4)).add(0.52).clamp(0, 1));
  const litter = mix(needleLitter, mossPatch, smoothstep(-0.18, 0.42, broad.add(med.x.mul(0.3))));
  const tint = mix(ashed, litter, grown).mul(fine.x.mul(0.34).add(0.9)).toVar() as Node;
  const nearSoil = smoothstep(6.0, 0.6, r).toVar() as Node;
  const soilN = normalize((normalWorldGeometry as Node).add(vec3(med.y, 0, med.z).mul(0.22).mul(nearSoil)).add(vec3(fine.y, 0, fine.z).mul(0.16).mul(nearSoil))).toVar() as Node;
  soil.colorNode = tint.mul(groundShade);
  soil.normalNode = transformNormalToView(soilN);
  soil.roughnessNode = mix(float(0.8), float(0.98), fine.x.mul(0.5).add(0.5).clamp(0, 1));
  soil.emissiveNode = moonFill(tint, soilN, 0.06);
  const groundMesh = add(new THREE.Mesh(ground, soil), 'ground');
  groundMesh.receiveShadow = true;

  // --- Pine needles: 32 000 instanced ribbons catching grazing firelight (C240) ---
  const needleGeo = own(new THREE.InstancedBufferGeometry());
  needleGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.5, 0, -0.5,
    0.5, 0, -0.5,
    -0.42, 0.09, 0.5,
    0.42, 0.09, 0.5,
  ], 3));
  needleGeo.setIndex([0, 1, 2, 2, 1, 3]);
  const needleSpots = needlePlaces();
  const needlePosArr = new Float32Array(needleSpots.length * 4);
  const needleRotArr = new Float32Array(needleSpots.length * 4);
  needleSpots.forEach((n, i) => {
    needlePosArr.set([n.x * h, (groundHeight(n.x, n.z) + 0.0022) * h, n.z * h, n.len * h], i * 4);
    needleRotArr.set([n.yaw, n.pitch, n.seed, 0.72 + 0.56 * hash(i + 4099)], i * 4);
  });
  needleGeo.setAttribute('needlePos', new THREE.InstancedBufferAttribute(needlePosArr, 4));
  needleGeo.setAttribute('needleRot', new THREE.InstancedBufferAttribute(needleRotArr, 4));
  needleGeo.instanceCount = needleSpots.length;
  const needleMat = own(new THREE.MeshStandardNodeMaterial({ roughness: 0.86, metalness: 0, side: THREE.DoubleSide }));
  const nPos = attribute('needlePos', 'vec4') as unknown as Node;
  const nRot = attribute('needleRot', 'vec4') as unknown as Node;
  const ng = positionGeometry as Node;
  const nc = cos(nRot.x);
  const ns = sin(nRot.x);
  const nWidth = ng.x.mul(h * 0.0024).mul(nRot.w);
  const nAlong = ng.z.mul(nPos.w);
  const nLift = ng.y.mul(nPos.w).add(ng.z.add(0.5).mul(nPos.w).mul(nRot.y));
  needleMat.positionNode = vec3(
    nPos.x.add(nWidth.mul(nc)).add(nAlong.mul(ns)),
    nPos.y.add(nLift),
    nPos.z.sub(nWidth.mul(ns)).add(nAlong.mul(nc)),
  );
  const nSeed = varying(nRot.z) as Node;
  const nNormal = varying(normalize(vec3(ns.mul(0.2), 0.96, nc.mul(0.2))));
  const nBase = mix(vec3(0.054, 0.031, 0.013), vec3(0.102, 0.058, 0.023), nSeed);
  const nDark = mix(nBase, vec3(0.028, 0.018, 0.009), smoothstep(0.68, 0.95, nSeed));
  needleMat.colorNode = nDark.mul(groundShade);
  needleMat.normalNode = transformNormalToView(nNormal);
  needleMat.roughnessNode = mix(float(0.78), float(0.94), nSeed);
  needleMat.emissiveNode = moonFill(nDark, nNormal, 0.03);
  const needleMesh = add(new THREE.Mesh(needleGeo, needleMat), 'needles');
  needleMesh.frustumCulled = false;
  needleMesh.receiveShadow = true;

  // --- Grass: instanced bent blades with length-preserving wind bend (C240) ---
  const blade = own(new THREE.InstancedBufferGeometry());
  blade.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -0.75, 0.4, 0, 0.75, 0.4, 0, -0.42, 0.75, 0, 0.42, 0.75, 0, 0, 1, 0], 3));
  blade.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6]);
  const places = bladePlaces();
  const feet = new Float32Array(places.length * 4);
  const looks = new Float32Array(places.length * 2);
  places.forEach((b, i) => {
    feet.set([b.x * h, groundHeight(b.x, b.z) * h, b.z * h, b.tall * h], i * 4);
    looks.set([b.seed * 2 * Math.PI, hash(i + 321)], i * 2);
  });
  blade.setAttribute('foot', new THREE.InstancedBufferAttribute(feet, 4));
  blade.setAttribute('look', new THREE.InstancedBufferAttribute(looks, 2));
  blade.instanceCount = places.length;
  const grass = own(new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide }));
  const foot = attribute('foot', 'vec4') as unknown as Node;
  const look = attribute('look', 'vec2') as unknown as Node;
  const g = positionGeometry as Node;
  const facing: Node = vec2(cos(look.x), sin(look.x));
  const gust = sin(inputs.time.mul(1.3).add(foot.x.add(foot.z).mul(2.2 / h)).add(look.x)).mul(0.1).add(sin(inputs.time.mul(3.1).add(look.x.mul(3))).mul(0.035));
  const windVec = vec2(facing.y.negate(), facing.x).mul(look.y.mul(0.75).add(0.15)).add(vec2(gust, gust.mul(0.6))).add(inputs.slant.mul(0.9));
  const wide = g.x.mul(h * 0.0027).mul(look.y.mul(0.6).add(0.7));
  const rootLocal = vec3(facing.x.mul(wide), g.y.mul(foot.w), facing.y.mul(wide));
  const bentBlade = windBendMainNode(rootLocal, windVec.mul(0.28), float(1.15 / h));
  const flutterNormal = vec3(facing.y.negate(), 0.35, facing.x);
  const flutterBlade = windDetailFlutterNode(flutterNormal, inputs.time, vec2(look.x, look.y.mul(2.3)), vec2(g.y.mul(0.008 * h), g.y.mul(0.004 * h)));
  grass.positionNode = vec3(foot.x, foot.y, foot.z).add(bentBlade).add(flutterBlade);
  const inward = normalize(vec3(foot.x.negate(), 0, foot.z.negate()));
  grass.normalNode = transformNormalToView(varying(normalize(inward.mul(0.72).add(vec3(facing.x.mul(0.32), 0.78, facing.y.mul(0.32))))));
  const young = varying(look.y) as Node;
  const up = varying(g.y) as Node;
  const green = mix(vec3(0.045, 0.088, 0.024), vec3(0.095, 0.128, 0.034), young);
  grass.colorNode = mix(green, vec3(0.22, 0.155, 0.055), young.pow(3.4)).mul(up.mul(0.92).add(0.06)).mul(polarShadow);
  grass.roughnessNode = mix(float(0.92), float(0.58), up);
  grass.emissiveNode = vec3(0.008, 0.016, 0.036).mul(smoothstep(1.35, 4.2, length(place))).mul(up.mul(up)).mul(0.55);
  const meadow = add(new THREE.Mesh(blade, grass), 'grass');
  meadow.frustumCulled = false;
  meadow.receiveShadow = true;

  // --- Layout helper ---
  const pose = new THREE.Object3D();
  const instances = <T>(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    spots: readonly T[],
    name: string,
    set: (spot: T, i: number) => void,
    castShadow = true,
  ) => {
    if (spots.length === 0) { geometry.dispose(); return null; }
    const mesh = own(new THREE.InstancedMesh(own(geometry), material, spots.length));
    spots.forEach((spot, i) => {
      pose.position.set(0, 0, 0);
      pose.rotation.set(0, 0, 0);
      pose.scale.setScalar(1);
      set(spot, i);
      pose.updateMatrix();
      mesh.setMatrixAt(i, pose.matrix);
    });
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    return add(mesh, name);
  };

  // --- Shared woodland materials ---
  // Stones: three varied shapes, dark stratified granite with velvety moss on top.
  const rock = own(new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 }));
  const rockMacro = relief(p.mul(7.5)).toVar() as Node;
  const rockGrain = relief(p.mul(36)).toVar() as Node;
  const rockLayer = noise(vec3(p.x.mul(5), p.y.mul(24).add(rockMacro.x.mul(2)), p.z.mul(5)));
  const granite = mix(vec3(0.036, 0.034, 0.032), vec3(0.088, 0.082, 0.075), rockLayer.mul(0.45).add(rockGrain.x.mul(0.4)).add(0.45).clamp(0, 1));
  const rockMossMask = smoothstep(0.28, 0.72, (normalWorldGeometry as Node).y.add(rockMacro.x.mul(0.32)));
  const rockBase = mix(granite, vec3(0.022, 0.038, 0.015), rockMossMask.mul(0.75)).mul(rockGrain.x.mul(0.26).add(0.92)).mul(smoothstep(-0.01, 0.035, p.y).mul(0.55).add(0.45)).toVar() as Node;
  const rockN = normalize((normalWorldGeometry as Node).add(rockMacro.mul(0.18)).add(rockGrain.mul(0.22))).toVar() as Node;
  rock.colorNode = rockBase;
  rock.normalNode = transformNormalToView(rockN);
  rock.roughnessNode = mix(float(0.74), float(0.96), rockMossMask.mul(0.6).add(rockGrain.x.mul(0.25)).clamp(0, 1));
  rock.emissiveNode = moonFill(rockBase, rockN, 0.52);

  // Dark deeply furrowed pine/oak bark (no zebra stripes!).
  const makeBarkMaterial = (topMoss: boolean) => {
    const mat = own(new THREE.MeshStandardNodeMaterial({ roughness: 0.94, metalness: 0 }));
    const furrow = relief(p.mul(vec3(26, 4.8, 26))).toVar() as Node;
    const plate = relief(p.mul(vec3(68, 15, 68))).toVar() as Node;
    const ridge = smoothstep(-0.35, 0.48, furrow.x.add(plate.x.mul(0.42)));
    const barkBase = mix(vec3(0.016, 0.011, 0.008), vec3(0.088, 0.058, 0.038), ridge).mul(plate.x.mul(0.22).add(0.92));
    const mossMask = topMoss
      ? smoothstep(0.22, 0.68, (normalWorldGeometry as Node).y.add(furrow.x.mul(0.32)))
      : smoothstep(0.16, 0.01, (positionLocal as Node).y.add(furrow.x.mul(0.05)));
    const barkCol = mix(barkBase, vec3(0.02, 0.036, 0.013), mossMask.mul(topMoss ? 0.72 : 0.45)).toVar() as Node;
    const barkN = normalize((normalWorldGeometry as Node).add(vec3(furrow.y, furrow.z.mul(0.15), furrow.z).mul(0.34)).add(vec3(plate.y, plate.z.mul(0.25), plate.z).mul(0.22))).toVar() as Node;
    mat.colorNode = barkCol;
    mat.normalNode = transformNormalToView(barkN);
    mat.emissiveNode = moonFill(barkCol, barkN, 0.48);
    return mat;
  };
  const bark = makeBarkMaterial(false);
  const mossyBark = makeBarkMaterial(true);

  // Silver birch bark: chalky papery white, dark fissured base, horizontal lenticels and knots.
  const birchBark = own(new THREE.MeshStandardNodeMaterial({ roughness: 0.88, metalness: 0 }));
  const paper = relief(p.mul(vec3(9, 26, 9))).toVar() as Node;
  const lenticel = noise(p.mul(vec3(6, 78, 6)));
  const knot = noise(p.mul(vec3(11, 15, 11)));
  const darkBand = smoothstep(0.38, 0.58, lenticel).mul(0.78).max(smoothstep(0.52, 0.7, knot));
  const collar = smoothstep(0.2, 0.03, (positionLocal as Node).y.add(paper.x.mul(0.045)));
  const papery = mix(vec3(0.11, 0.115, 0.125), vec3(0.20, 0.205, 0.215), paper.x.mul(0.5).add(0.5).clamp(0, 1));
  const birchCol = mix(mix(papery, vec3(0.038, 0.033, 0.029), darkBand), vec3(0.024, 0.02, 0.018), collar.mul(0.88)).toVar() as Node;
  const birchN = normalize((normalWorldGeometry as Node).add(vec3(paper.y.mul(0.14), paper.z.mul(0.28), paper.x.mul(0.14)))).toVar() as Node;
  birchBark.colorNode = birchCol;
  birchBark.normalNode = transformNormalToView(birchN);
  birchBark.emissiveNode = moonFill(birchCol, birchN, 0.52);

  // Layered fir needles: deep spruce to cool blue-pine.
  const needles = own(new THREE.MeshStandardNodeMaterial({ roughness: 0.96, metalness: 0, side: THREE.DoubleSide }));
  const needleVar = noise(p.mul(8.5));
  const needleHeight = smoothstep(0.1, 0.85, (positionLocal as Node).y);
  const needleCol = mix(vec3(0.026, 0.044, 0.024), vec3(0.062, 0.088, 0.052), needleVar.mul(0.55).add(needleHeight.mul(0.45)).clamp(0, 1)).toVar() as Node;
  const inwardFire = normalize(vec3(p.x.negate(), 0.25, p.z.negate()));
  const needleN = normalize(mix(inwardFire, normalWorldGeometry as Node, 0.55).add(vec3(0, 0.42, 0))).toVar() as Node;
  needles.colorNode = needleCol;
  needles.normalNode = transformNormalToView(needleN);
  needles.emissiveNode = moonFill(needleCol, needleN, 0.46);

  // Broadleaf & birch night foliage.
  const foliage = own(new THREE.MeshStandardNodeMaterial({ roughness: 0.94, metalness: 0, side: THREE.DoubleSide }));
  const leafVar = noise(p.mul(7.5));
  const leafCol = mix(vec3(0.024, 0.042, 0.02), vec3(0.068, 0.09, 0.044), leafVar.mul(0.6).add(0.45).clamp(0, 1)).toVar() as Node;
  const leafN = normalize((normalWorldGeometry as Node).add(vec3(0, 0.35, 0))).toVar() as Node;
  foliage.colorNode = leafCol;
  foliage.normalNode = transformNormalToView(leafN);
  foliage.emissiveNode = moonFill(leafCol, leafN, 0.52);

  // Ferns: length-preserving GPU wind sway & flutter pinned at root (C240).
  const fernMat = own(new THREE.MeshStandardNodeMaterial({ roughness: 0.82, metalness: 0, side: THREE.DoubleSide }));
  const fLocal = positionLocal as Node;
  const fTip = smoothstep(0.0, 0.85, length(fLocal.xz).add(fLocal.y.mul(0.6)));
  const fPhase = (positionWorld as Node).x.mul(1.7).add((positionWorld as Node).z.mul(1.3));
  const fWind = vec2(inputs.slant.x.mul(0.22).add(0.05), inputs.slant.y.mul(0.22).add(0.03));
  const fBent = windBendMainNode(fLocal, fWind, float(0.85));
  const fFlutter = windDetailFlutterNode(vec3(0, 1, 0), inputs.time, vec2(fPhase, fPhase.mul(0.7)), vec2(fTip.mul(0.016), fTip.mul(0.009)));
  fernMat.positionNode = fBent.add(fFlutter);
  const fVar = varying(fTip) as Node;
  const fernCol = mix(vec3(0.014, 0.03, 0.01), vec3(0.045, 0.07, 0.022), fVar.mul(0.75).add(0.2).clamp(0, 1)).toVar() as Node;
  const fernN = normalize((normalWorldGeometry as Node).add(vec3(0, 0.3, 0))).toVar() as Node;
  fernMat.colorNode = fernCol.mul(mix(polarShadow, float(1), fVar.mul(0.5)));
  fernMat.normalNode = transformNormalToView(fernN);
  fernMat.emissiveNode = moonFill(fernCol, fernN, 0.18);

  // --- Place stones (3 shapes), trees, birches, firs, broadleaves, ferns, stumps, fallen log ---
  for (let shape = 0; shape < 3; shape += 1) {
    const spots = layout.stones.filter((s) => s.shape === shape);
    const geo = roughGeometry(5, 71 + shape * 17, 0.28 + shape * 0.05, 0.045, 6 + shape);
    instances(geo, rock, spots, 'stones', (spot) => {
      const size = spot.size * h;
      // Partly buried so stones sit naturally in the ground.
      pose.position.set(spot.x * h, (groundHeight(spot.x, spot.z) - spot.size * 0.16) * h, spot.z * h);
      pose.rotation.set((hash(spot.turn) - 0.5) * 0.16, spot.turn, (hash(spot.turn + 5) - 0.5) * 0.16);
      pose.scale.set(size * 1.28, size * (0.62 + 0.18 * (shape === 2 ? 1 : 0)), size * spot.scale);
    });
  }

  for (let shape = 0; shape < 3; shape += 1) {
    const spots = layout.trunks.filter((_, i) => i % 3 === shape);
    instances(trunkGeometry(shape * 2.7 + 0.4), bark, spots, 'trunks', (spot) => {
      const size = h * 7.6 * spot.scale;
      pose.position.set(spot.x * h, groundHeight(spot.x, spot.z) * h, spot.z * h);
      pose.rotation.y = spot.turn;
      pose.scale.set(size * 0.92, size, size * 0.92);
    });
  }

  for (let shape = 0; shape < 2; shape += 1) {
    const spots = layout.birches.filter((_, i) => i % 2 === shape);
    const { trunk: bTrunk, canopy: bCanopy } = birchGeometry(shape * 4.3 + 1.1);
    const setBirch = (spot: TreePlace) => {
      const size = h * 5.8 * spot.scale;
      pose.position.set(spot.x * h, groundHeight(spot.x, spot.z) * h, spot.z * h);
      pose.rotation.y = spot.turn;
      pose.scale.set(size * 0.95, size, size * 0.95);
    };
    instances(bTrunk, birchBark, spots, 'birches', setBirch);
    instances(bCanopy, foliage, spots, 'birches-canopy', setBirch);
  }

  for (let shape = 0; shape < 3; shape += 1) {
    const spots = layout.firs.filter((_, i) => i % 3 === shape);
    instances(firGeometry(shape * 19 + 3), needles, spots, 'firs', (spot, i) => {
      const size = h * (2.9 + 2.7 * hash(i + shape * 40 + 9)) * (0.85 + 0.25 * spot.scale);
      pose.position.set(spot.x * h, groundHeight(spot.x, spot.z) * h, spot.z * h);
      pose.rotation.y = spot.turn;
      pose.scale.set(size * 1.08, size, size * 1.08 * spot.scale ** 0.25);
    });
  }

  for (let shape = 0; shape < 2; shape += 1) {
    const spots = layout.broadleaves.filter((_, i) => i % 2 === shape);
    const { trunk: dTrunk, canopy: dCanopy } = broadleafGeometry(shape * 7.1 + 2.3);
    const setOak = (spot: TreePlace) => {
      const size = h * 4.8 * spot.scale;
      pose.position.set(spot.x * h, groundHeight(spot.x, spot.z) * h, spot.z * h);
      pose.rotation.y = spot.turn;
      pose.scale.set(size, size, size);
    };
    instances(dTrunk, bark, spots, 'broadleaves', setOak);
    instances(dCanopy, foliage, spots, 'broadleaves-canopy', setOak);
  }

  for (let shape = 0; shape < 2; shape += 1) {
    const spots = layout.ferns.filter((_, i) => i % 2 === shape);
    instances(fernGeometry(shape * 11.3 + 0.7), fernMat, spots, 'ferns', (spot) => {
      const size = h * 0.21 * spot.scale;
      pose.position.set(spot.x * h, (groundHeight(spot.x, spot.z) - 0.006) * h, spot.z * h);
      pose.rotation.y = spot.turn;
      pose.scale.set(size, size * 0.85, size);
    }, false);
  }

  instances(stumpGeometry(1.9), mossyBark, layout.stumps, 'stumps', (spot) => {
    const size = h * 0.42 * spot.scale;
    pose.position.set(spot.x * h, groundHeight(spot.x, spot.z) * h, spot.z * h);
    pose.rotation.y = spot.turn;
    pose.scale.set(size, size, size);
  });

  // Fallen mossy log resting gently along the left-rear contour of the clearing.
  const fl = layout.fallenLog;
  const fallenMesh = new THREE.Mesh(own(fallenLogGeometry(3.4)), mossyBark);
  const logLen = h * 0.95 * fl.scale;
  fallenMesh.position.set(fl.x * h, (groundHeight(fl.x, fl.z) - 0.032) * h, fl.z * h);
  fallenMesh.rotation.set(0, fl.turn, 0.04);
  fallenMesh.scale.setScalar(logLen);
  fallenMesh.castShadow = true;
  fallenMesh.receiveShadow = true;
  add(fallenMesh, 'fallen');

  // --- Low layered mist: three soft concentric open cylinders fading at silhouettes & from above ---
  const mistLayers = [
    { r: 3.6, tall: 1.05, y: 0.36, alpha: 0.09, speed: 0.022, scale: 3.6, seed: 4.1 },
    { r: 5.4, tall: 1.35, y: 0.52, alpha: 0.13, speed: 0.018, scale: 3.2, seed: 1.4 },
    { r: 9.8, tall: 2.25, y: 0.8, alpha: 0.19, speed: 0.011, scale: 2.1, seed: 7.9 },
  ];
  for (const layer of mistLayers) {
    const mistMat = own(new THREE.MeshBasicNodeMaterial({
      transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide, fog: false,
    }));
    const vUv = uv() as Node;
    const flat = normalize(positionWorld.xz.div(h)) as Node;
    const viewDir = normalize((cameraPosition as Node).sub(positionWorld as Node)) as Node;
    const grazing = smoothstep(0.08, 0.52, abs(dot(viewDir, normalWorldGeometry as Node)));
    const topFade = smoothstep(0.82, 0.32, abs(viewDir.y));
    const vertical = smoothstep(0.0, 0.22, vUv.y).mul(smoothstep(1.0, 0.24, vUv.y));
    const drift = (inputs.time as Node).mul(layer.speed).add(inputs.slant.x.mul(0.08));
    const wisp = noise(vec2(vUv.x.mul(layer.scale * 2.4).add(drift), vUv.y.mul(1.8).add(layer.seed)))
      .add(noise(vec2(vUv.x.mul(layer.scale * 5.2).sub(drift.mul(0.6)), vUv.y.mul(3.4).add(layer.seed * 2.1))).mul(0.5));
    const bank = smoothstep(-0.35, 0.65, wisp);
    const moonSide = dot(flat, moonFlat).mul(0.42).add(0.72);
    mistMat.colorNode = vec3(0.016, 0.026, 0.048).mul(moonSide);
    mistMat.opacityNode = bank.mul(vertical).mul(grazing).mul(topFade).mul(layer.alpha);
    const ring = add(new THREE.Mesh(own(new THREE.CylinderGeometry(layer.r * h, layer.r * h, layer.tall * h, 48, 1, true)), mistMat), 'mist');
    ring.position.y = layer.y * h;
    ring.renderOrder = 2;
  }

  // --- Sky dome: moon with maria & double halo, thin night clouds, stars, layered hills & treeline ---
  const sky = own(new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false }));
  const dir = (normalize(positionGeometry as Node) as Node).toVar() as Node;
  const flat = (normalize(vec2(dir.x, dir.z)) as Node).toVar() as Node;
  const mu = (dot(dir, moonVec) as Node).toVar() as Node;
  const air = mix(vec3(...NIGHT.horizon), vec3(...NIGHT.zenith), smoothstep(0, 0.56, dir.y));

  // Subtle atmospheric moonlight scatter across the sky.
  const haloTight = mu.max(0).pow(200).mul(0.2);
  const haloWide = mu.max(0).pow(16).mul(0.085);
  const scatter = vec3(0.42, 0.56, 0.88).mul(haloWide).add(vec3(0.74, 0.82, 0.98).mul(haloTight));

  // Softer moon disc so the hearth flame remains the primary visual focus (C240).
  const moonRight = vec3(...MOON_RIGHT);
  const moonUp = vec3(...MOON_UP);
  const rel = dir.sub(moonVec);
  const mx = dot(rel, moonRight);
  const my = dot(rel, moonUp);
  const disc = smoothstep(0.99956, 0.99974, mu);
  const maria = smoothstep(-0.22, 0.48, noise(vec2(mx, my).mul(82)).add(noise(vec2(mx, my).mul(190)).mul(0.45)));
  const gibbous = smoothstep(-0.022, 0.015, mx.add(0.008));
  const moonTone = mix(vec3(0.46, 0.52, 0.64), vec3(0.78, 0.84, 0.94), maria.mul(0.52).add(0.48)).mul(mix(float(0.32), float(1.0), gibbous));

  // Thin drifting night clouds backlit in silver near the moon.
  const lift = dir.y.max(0.03).add(0.16);
  const deck = vec2(dir.x, dir.z).div(lift).add(vec2((inputs.time as Node).mul(0.008), (inputs.time as Node).mul(0.0025)));
  const cloudRaw = noise(deck.mul(0.85)).add(noise(deck.mul(2.1).add(4.3)).mul(0.48)).add(noise(deck.mul(4.5).add(1.7)).mul(0.22));
  const cloudMask = smoothstep(0.1, 0.74, cloudRaw).mul(smoothstep(0.04, 0.18, dir.y)).mul(0.38);
  const cloudCol = mix(vec3(0.008, 0.013, 0.026), vec3(0.065, 0.095, 0.15), mu.max(0).pow(12));

  // Stars: two brightness tiers with faint colour shifts, cleared around the moon halo and clouds.
  const cell = dir.mul(78);
  const id = floor(cell) as Node;
  const starSeed = dot(id, vec3(1, 157, 113)).add(20000);
  const starPos = vec3(hashNode(starSeed), hashNode(starSeed.add(71)), hashNode(starSeed.add(137))).mul(0.6).add(0.2);
  const lit = hashNode(starSeed.add(211));
  const shine = lit.pow(13).mul(0.95).add(0.07);
  const twinkle = sin(inputs.time.mul(lit.mul(2).add(0.55)).add(lit.mul(400))).mul(0.18).add(0.82);
  const starTint = mix(vec3(1.0, 0.9, 0.78), vec3(0.8, 0.9, 1.0), hashNode(starSeed.add(409)));
  const clearMoon = float(1).sub(mu.max(0).pow(60).mul(0.98)).mul(float(1).sub(cloudMask.mul(0.9)));
  const stars = smoothstep(0.16, 0.02, length(fract(cell).sub(starPos))).mul(shine).mul(twinkle)
    .mul(smoothstep(0.09, 0.34, dir.y)).mul(float(hashNode(starSeed.add(307)).greaterThan(0.42))).mul(clearMoon);

  const above = mix(air.add(scatter).add(starTint.mul(stars)), moonTone, disc).toVar() as Node;
  const skyWithClouds = mix(above, cloudCol, cloudMask.mul(float(1).sub(disc.mul(0.7))));

  // Two distant ridges with an open saddle at the moon azimuth, plus a jagged treeline and moonlit horizon mist.
  const moonGap = smoothstep(0.06, 0.44, float(1).sub(dot(flat, moonFlat).max(0)).sqrt()).mul(0.55).add(0.45);
  const line = (base: number, waves: number, rate: number, jag: number, teeth: number) =>
    noise(flat.mul(rate)).mul(waves).add(base).add(noise(flat.mul(teeth)).abs().mul(jag));
  const farHills = smoothstep(0.004, -0.004, dir.y.sub(line(0.102, 0.052, 1.5, 0.011, 10).mul(moonGap.mul(0.55).add(0.45))));
  const nearHills = smoothstep(0.0035, -0.0035, dir.y.sub(line(0.078, 0.03, 2.7, 0.01, 18).mul(moonGap.mul(0.35).add(0.65))));
  const woods = smoothstep(0.003, -0.003, dir.y.sub(line(0.056, 0.016, 4.1, 0.026, 92).mul(moonGap.mul(0.3).add(0.7))));
  const horizonMist = smoothstep(0.075, 0.028, dir.y).mul(0.74).add(0.26);
  const mistHue = vec3(...NIGHT.horizon).mul(dot(flat, moonFlat).mul(0.32).add(0.84));
  sky.colorNode = mix(
    mix(mix(skyWithClouds, vec3(...NIGHT.horizon).mul(0.52), farHills), vec3(...NIGHT.horizon).mul(0.38), nearHills),
    mistHue.mul(horizonMist),
    woods,
  );
  const dome = add(new THREE.Mesh(own(new THREE.SphereGeometry(h * CLEARING.sky, 48, 24)), sky), 'sky');
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  return owned;
}

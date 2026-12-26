/**
 * Scene prop meshes and burning-log materials, extracted from FlameCore.ts (C218b).
 * Purely visual: no solver coupling, no GPU→CPU readback.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, float, floor, ivec3, mix, modelWorldMatrix, normalWorld, positionGeometry, positionWorld,
  select, smoothstep, texture3D, varying, vec3, vec4,
} from 'three/tsl';
import type { FlameSolver, WoodField } from '../sim/FlameSolver.ts';
import type { SolidShape } from '../sim/solids.ts';
import type { PropModelId } from '../presets.ts';
import { BUCHE, type PropModel } from '../props/buche.ts';
import { placeCapsuleProp } from '../props/placeProp.ts';
import type { LogWetnessBinding } from '../foyerSession.ts';
import { wetAt } from './woodWetnessNode.ts';
import { applyFall, type LogFall } from './collapseMotion.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL nodes: @types/three lacks swizzles and operators on Node.
type ShaderNode = any;

export type { LogFall, LogWetnessBinding };

/** C55: authored visual meshes for capsule props (Blender, scripts/props). Resolved at call
 * time: a module-level table would capture BUCHE before its chunk initialises. */
export function propModel(id: PropModelId | undefined): PropModel | undefined {
  return id === 'buche' ? BUCHE : undefined;
}

export function createPropMesh(
  solid: SolidShape,
  color: string,
  emissiveHeat: number,
  model?: PropModel,
  shared?: THREE.MeshStandardNodeMaterial,
): THREE.Mesh {
  // C52: a shared log material is built for its geometry (C171.2: createLogMaterial `modelled`).
  const material = shared ?? new THREE.MeshStandardNodeMaterial({
    color: new THREE.Color(color),
    roughness: 0.85,
    metalness: 0,
    emissive: new THREE.Color(0xff4a10),
    emissiveIntensity: emissiveHeat,
  });
  let mesh: THREE.Mesh;
  if (solid.shape === 'capsule') {
    const length = Math.hypot(solid.b[0] - solid.a[0], solid.b[1] - solid.a[1], solid.b[2] - solid.a[2]);
    mesh = new THREE.Mesh(model ? modelGeometry(model) : new THREE.CapsuleGeometry(solid.radius, length, 8, 24), material);
    // C55: unit log (radius 1, half-length 1 on +Y); its sawn ends stay inside the capsule caps.
    // C170: the aim (surfacePick) places its copy with the same function.
    placeCapsuleProp(mesh, solid, Boolean(model));
    if (model && !shared) {
      // Vertex colours carry the albedo; a roll derived from the endpoints varies the three instances.
      material.color.set(0xffffff);
      material.roughness = 0.95;
      material.vertexColors = true;
      // Glow concentrated in furrows and on the underside; the wasm scene reads the same weight from colour alpha.
      const { attribute, vec3 } = THREE.TSL;
      material.emissiveIntensity = emissiveHeat * model.emberGain;
      const { r, g, b: blue } = material.emissive;
      material.emissiveNode = vec3(r, g, blue).mul(material.emissiveIntensity).mul(attribute('ember', 'float'));
    }
  } else if (solid.shape === 'sphere') {
    mesh = new THREE.Mesh(new THREE.SphereGeometry(solid.radius, 24, 16), material);
    mesh.position.set(...solid.a);
  } else {
    mesh = new THREE.Mesh(new THREE.BoxGeometry(solid.b[0] * 2, solid.b[1] * 2, solid.b[2] * 2), material);
    mesh.position.set(...solid.a);
  }
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * C66 nozzle held in the view: a plain barrel with a perforated-looking shroud,
 * a tip ring and a pilot tube under it. Original, non-combustible, never in the
 * solver mask. Tip at the origin, barrel along −z (Object3D.lookAt aims +z).
 */
export function createNozzleProp(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'core/carried-nozzle';
  const metal = new THREE.MeshStandardNodeMaterial({ color: 0x5a5e63, roughness: 0.42, metalness: 0.75 });
  const dark = new THREE.MeshStandardNodeMaterial({ color: 0x1d1f22, roughness: 0.7, metalness: 0.25 });
  const along = (geometry: THREE.BufferGeometry, z: number, y = 0) => geometry.rotateX(Math.PI / 2).translate(0, y, z);
  const parts: [THREE.BufferGeometry, THREE.Material][] = [
    [along(new THREE.CylinderGeometry(0.017, 0.021, 0.36, 18), -0.2), metal],
    [along(new THREE.CylinderGeometry(0.031, 0.031, 0.11, 20), -0.09), dark],
    // Tip ring: its own material, which glows while the pilot is lit (placeView).
    [new THREE.TorusGeometry(0.021, 0.006, 8, 22).translate(0, 0, -0.012),
      new THREE.MeshStandardNodeMaterial({ color: 0x5a5e63, roughness: 0.42, metalness: 0.75, emissive: 0x4f8cff, emissiveIntensity: 0 })],
    [along(new THREE.CylinderGeometry(0.005, 0.005, 0.2, 8), -0.12, -0.036), metal],
    [new THREE.BoxGeometry(0.07, 0.09, 0.2).translate(0, -0.04, -0.42), dark],
  ];
  for (const [geometry, material] of parts) group.add(new THREE.Mesh(geometry, material));
  group.children[2].name = 'core/carried-nozzle-tip';
  return group;
}

function modelGeometry(model: PropModel): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(model.positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(model.normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(model.colors, 3));
  geometry.setAttribute('ember', new THREE.Float32BufferAttribute(model.ember, 1));
  geometry.setIndex([...model.indices]);
  return geometry;
}

/**
 * C171.4: the surface of a burning C55 log, from its wood field only (no CPU
 * work per frame). Continuous states, several at once on one log:
 *   intact bark → browned where heat reached it (θ, or the first char) →
 *   cracks that open and glow while it burns → matte black charcoal →
 *   ash on the spent surface. A glowing reserve (hot charred wood, which
 *   cools slowly with `charCooling`) outlives the flames. Nothing glows where
 *   the wood is not both charred and hot or releasing: a cold end never turns
 *   red, and the end rims of the model weigh little in the glow.
 */
function logProgression(solver: FlameSolver, outer: ShaderNode, inner: ShaderNode, bark: ShaderNode, release: ShaderNode, rest: ShaderNode) {
  const theta = outer.y.max(inner.y);
  const char = outer.w.max(inner.w);
  const noiseAt = (scale: number) => texture3D(solver.noise, rest.mul(scale), 0).x;
  const scorch = smoothstep(LOG_STATES.scorch[0], LOG_STATES.scorch[1], theta).max(smoothstep(0, 0.2, char));
  const black = smoothstep(LOG_STATES.black[0], LOG_STATES.black[1], char);
  // Ash: the outer layer has given its wood; patchy, never on wood that has not charred.
  // The threshold is dithered by the noise: patches with ragged edges, not one band per cell row.
  const spent = float(1).sub(outer.x.add(inner.x).mul(0.5).div(solver.woodLoadNode.max(1e-6)).clamp(0, 1));
  const ash = smoothstep(noiseAt(5).mul(0.5).add(0.45), noiseAt(5).mul(0.5).add(0.65), spent).mul(smoothstep(0.5, 0.9, char));
  // Cracks: two contour networks of the noise volume, opening with the char (plates of a few cm).
  const width = mix(float(0.006), float(0.045), black);
  const line = (n: ShaderNode, w: ShaderNode) => float(1).sub(smoothstep(w.mul(0.4), w, n.sub(0.5).abs()));
  const furrows = attribute('ember', 'float').clamp(0, 1).mul(0.35);
  const cracks = line(noiseAt(8), width).max(line(noiseAt(19), width.mul(0.7)).mul(0.35)).max(furrows).mul(smoothstep(0.1, 0.5, char));
  const charcoal = vec3(...LOG_STATES.charcoal);
  const plates = mix(mix(bark, vec3(...LOG_STATES.browned), scorch.mul(0.85)), charcoal, black);
  const color = mix(mix(plates, charcoal.mul(0.3), cracks.mul(black)), vec3(...LOG_STATES.ash), ash);
  const roughness = mix(float(0.95), float(1), black);
  // Glow: flames (release) and the reserve (hot char), in the cracks, faintly on the plates.
  const flaming = smoothstep(0.0005, 0.012, release).mul(smoothstep(0.05, 0.5, char));
  const reserve = smoothstep(LOG_STATES.reserve[0], LOG_STATES.reserve[1], theta).mul(smoothstep(0.3, 0.8, char));
  const heat = flaming.max(reserve.mul(0.85));
  // C171.5: coals glow in patches a few cm wide, black in between; one even net of lines read as marble.
  const patch = smoothstep(0.47, 0.6, noiseAt(2.6).mul(0.65).add(noiseAt(6).mul(0.35)));
  const glow = heat.mul(cracks.mul(float(0.04).add(patch.mul(0.7))).add(heat.mul(heat).mul(patch).mul(0.2))).mul(float(1).sub(ash.mul(0.75)));
  const glowColor = mix(vec3(1, 0.12, 0.02), vec3(1, 0.36, 0.07), smoothstep(0.55, 1, theta));
  return { color, roughness, glow, glowColor };
}

/** C171.4: thresholds and colours of the log progression (θ and char are 0…1). */
const LOG_STATES = {
  scorch: [0.1, 0.4], black: [0.2, 0.85], reserve: [0.2, 0.7],
  browned: [0.14, 0.065, 0.028], charcoal: [0.028, 0.025, 0.024], ash: [0.25, 0.24, 0.225],
} as const;

/** C171.3b: sheen of wet bark (linear emissive): the room seen in a water film, stronger at grazing angles. */
const WET_SHEEN = { color: [0.42, 0.5, 0.6] as [number, number, number], base: 0.02, grazing: 0.14 };

/**
 * C52 log surface. Two texel loads (no filtering) just inside the surface, at
 * the rest position: the outer wood cell burns, the next one keeps the char
 * once the outer one is spent. Char tints wood toward charcoal; embers glow
 * where wood is still released, brightest along veins of the solver noise.
 * C53: fragments are cut where both sampled layers are eroded; members of a
 * fallen group rotate and drop for COLLAPSE_FALL_SECONDS, then vanish, and
 * debris appears at the end of the fall. No CPU work per frame.
 */
export function createLogMaterial(
  solver: FlameSolver, field: WoodField, color: string, view: FlameSolver['collapseView'], fall?: LogFall, modelled = false,
  wet?: LogWetnessBinding,
): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: modelled ? 0.95 : 0.9, metalness: 0 });
  const h = solver.grid.cellSize;
  const { min } = solver.bounds;
  const last = vec3(...field.dims.map((d) => d - 1) as [number, number, number]);
  // Rest world position: the fragment varying samples the field where the log stood.
  const restWorld = modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz;
  const rest = varying(restWorld);
  const cellAt = (depth: number) => {
    const p = rest.sub(normalWorld.mul(h * depth));
    return ivec3(floor(p.sub(vec3(min.x, min.y, min.z)).div(h)).sub(vec3(...field.offset)).clamp(vec3(0), last));
  };
  const outerCell = cellAt(0.35);
  const innerCell = cellAt(1.1);
  /**
   * C171.2: under the C55 model, the field is read between cells (trilinear over the
   * wood cells only, normalised by their weights): one value per 1.4 cm cell drew
   * bright bands along the log. Two depths: the bumpy bark misses the shallow one (C171.0).
   */
  const smoothAt = (depth: number) => {
    const u = rest.sub(normalWorld.mul(h * depth)).sub(vec3(min.x, min.y, min.z)).div(h).sub(vec3(...field.offset)).sub(0.5);
    const base = floor(u);
    const f = u.sub(base);
    const corners = ([[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]] as const).map(([dx, dy, dz]) => {
      const v = texture3D(field.texture).load(ivec3(base.add(vec3(dx, dy, dz)).clamp(vec3(0), last))).level(float(0));
      const w = (dx ? f.x : f.x.oneMinus()).mul(dy ? f.y : f.y.oneMinus()).mul(dz ? f.z : f.z.oneMinus())
        .mul(select(v.x.add(v.w).greaterThan(1e-6), float(1), float(0)));
      return { vw: v.mul(w), w };
    });
    const sum = corners.slice(1).reduce((total, corner) => total.add(corner.vw), corners[0].vw);
    const weight = corners.slice(1).reduce((total, corner) => total.add(corner.w), corners[0].w);
    return vec4(sum.div(weight.max(1e-4)));
  };
  const outer = modelled ? smoothAt(0.6) : texture3D(field.texture).load(outerCell).level(float(0));
  const inner = modelled ? smoothAt(1.6) : texture3D(field.texture).load(innerCell).level(float(0));
  const charred = smoothstep(0, 0.8, outer.w.max(inner.w));
  // C171.2: the C55 model brings its bark colours (vertex colours) and its furrows
  // (`ember` attribute); they only shape the glow, which needs released wood.
  const bark = modelled ? attribute('color', 'vec3') : vec3(...new THREE.Color(color).toArray());
  // C171.3: wet wood is darker and glossier; its glow and its release (pyrolysis) drop with the same value.
  const wetness = wet ? wetAt(wet.map, wet.wetness, wet.log, rest) : null;
  // Embers follow the wood actually released (per open face, solidFuel.ts).
  const release = outer.z.max(inner.z);
  const stages = modelled ? logProgression(solver, outer, inner, bark, release, rest) : null;
  const surface = stages ? stages.color : mix(bark, vec3(0.03, 0.026, 0.024), charred);
  // C171.3b: readable without fire light: a darker rim where the water stops
  // (the tidemark of a stain) and a cool sheen at grazing angles, the room
  // reflected by a wet film. A fixed emissive term, no light is added to the scene.
  const rim = wetness ? smoothstep(0.08, 0.3, wetness).mul(float(1).sub(smoothstep(0.45, 0.8, wetness))) : null;
  material.colorNode = wetness && rim ? surface.mul(float(1).sub(wetness.mul(0.5)).sub(rim.mul(0.3))) : surface;
  const dryRoughness = stages ? stages.roughness : float(0.95);
  if (wetness) material.roughnessNode = mix(dryRoughness, float(0.3), wetness);
  else if (stages) material.roughnessNode = dryRoughness;
  const facing = normalWorld.dot(cameraPosition.sub(positionWorld).normalize()).clamp(0, 1);
  const sheen = wetness ? vec3(...WET_SHEEN.color).mul(wetness.mul(float(WET_SHEEN.base).add(float(1).sub(facing).pow(3).mul(WET_SHEEN.grazing)))) : null;
  const cracks = float(1).sub(smoothstep(0.015, 0.07, texture3D(solver.noise, positionWorld.mul(14), 0).x.sub(0.5).abs()));
  const glow = stages ? stages.glow : smoothstep(0, 0.0025, release).mul(charred).mul(float(0.25).add(cracks.mul(0.75)));
  const glowColor = stages ? stages.glowColor : vec3(1, 0.27, 0.04);
  const ember = glowColor.mul(wetness ? glow.mul(float(1).sub(wetness)) : glow).mul(0.9);
  material.emissiveNode = sheen ? ember.add(sheen) : ember;
  if (!view) return material;

  // Erosion: cut where the outer layer and the one behind it are spent wood.
  const initAt = (cell: typeof outerCell) => texture3D(field.init).load(cell).level(float(0)).r.greaterThan(0.5);
  const outerGone = initAt(outerCell).and(outer.x.lessThanEqual(view.erosionThreshold));
  const innerGone = initAt(innerCell).not().or(inner.x.lessThanEqual(view.erosionThreshold));
  material.opacityNode = select(outerGone.and(innerGone), float(0), float(1));
  material.alphaTest = 0.5;
  if (!fall) return material;

  applyFall(material, view, fall);
  return material;
}

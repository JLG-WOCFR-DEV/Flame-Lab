/**
 * C239: TSL materials and hot-swappable HD controller for showcase GLB scenes
 * (« Arbre en feu » and « Grange en feu »). Supports both zero-download procedural
 * fallbacks (Équilibré/Fluide) and Basis Universal .ktx2 PBR textures (Détaillé/Ultra)
 * with live solver heat reactivity (flutter, scorch, backlit translucency & ember rim).
 *
 * Visual effects only. Never mutates an active WebGPU bind group's texture type:
 * every HD upgrade/downgrade allocates fresh MeshStandardNodeMaterial instances,
 * swaps mesh.material, and disposes the replaced materials cleanly.
 */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, clamp, float, floor, fract, mix, mx_noise_float, positionLocal, positionWorld,
  select, sin, smoothstep, texture, texture3D, uniform, uv, vec2, vec3,
} from 'three/tsl';
import type { FlameSolver } from '../sim/FlameSolver.ts';
import { windDetailFlutterNode } from './windBend.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

export type ShowcaseSlot = 'bark' | 'oakLeaf' | 'stone' | 'timber' | 'iron';

export interface ShowcasePbrSet {
  readonly albedo: THREE.Texture;
  readonly normal: THREE.Texture;
  readonly orm?: THREE.Texture;
}

export type ShowcaseTextureMap = Partial<Record<'bark' | 'oakLeaf' | 'stone' | 'timber', ShowcasePbrSet>>;

export interface ShowcaseSolverBinding {
  readonly solver: Pick<FlameSolver, 'scalars' | 'bounds'>;
  readonly time: Node;
}

export interface ShowcaseController {
  bindSolver(binding: ShowcaseSolverBinding | null): void;
  applyHd(textures: ShowcaseTextureMap): void;
  clearHd(): void;
  readonly hasHd: boolean;
  dispose(): void;
}

/** Pure CPU helper: map a showcase GLB mesh name to its material slot. */
export function showcaseSlotForMesh(name: string): ShowcaseSlot | null {
  if (name === 'Arbre_feuillage') return 'oakLeaf';
  if (name === 'Arbre_tronc' || name === 'Arbre_rameaux') return 'bark';
  if (name === 'Ruine_pierre') return 'stone';
  if (name === 'Ruine_bois' || name === 'Ruine_charpente') return 'timber';
  if (name === 'Ruine_ferraille') return 'iron';
  return null;
}

/** Pure CPU helper: heat scorch & ember glow weights per showcase material slot. */
export function showcaseHeatProfile(slot: ShowcaseSlot): { scorch: number; ember: number; translucency: number } {
  switch (slot) {
    case 'oakLeaf': return { scorch: 0.9, ember: 1.15, translucency: 0.92 };
    case 'bark': return { scorch: 0.82, ember: 0.52, translucency: 0 };
    case 'timber': return { scorch: 0.86, ember: 0.62, translucency: 0 };
    case 'stone': return { scorch: 0.45, ember: 0.12, translucency: 0 };
    case 'iron': return { scorch: 0.28, ember: 0.25, translucency: 0 };
  }
}

/** Sample `solver.scalars.y` (heat) in world space, zero outside the fluid domain box. */
function sampleWorldHeat(binding: ShowcaseSolverBinding | null): Node {
  if (!binding) return float(0);
  const { min, size } = binding.solver.bounds;
  const uvw = (positionWorld as Node).sub(vec3(min.x, min.y, min.z)).div(vec3(size.x, size.y, size.z));
  const inside = uvw.x.greaterThanEqual(0).and(uvw.x.lessThanEqual(1))
    .and(uvw.y.greaterThanEqual(0)).and(uvw.y.lessThanEqual(1))
    .and(uvw.z.greaterThanEqual(0)).and(uvw.z.lessThanEqual(1));
  const heat = texture3D(binding.solver.scalars, uvw.clamp(vec3(0), vec3(1)), 0).y.max(0);
  return select(inside, heat, float(0));
}

/** Procedural fallback alpha mask of a lobed oak leaf sprig in [0, 1]^2 (zero downloads). */
function proceduralLeafSprig(st: Node): { alpha: Node; color: Node } {
  const cx = st.x.sub(0.5);
  const twig = smoothstep(0.02, 0.008, abs(cx)).mul(smoothstep(0.04, 0.14, st.y)).mul(smoothstep(0.84, 0.72, st.y));
  // Three stacked paired lobes + apex leaf along the central twig.
  let blade: Node = float(0);
  const lobes: readonly [number, number, number, number][] = [
    [0.0, 0.28, 0.13, 0.20],
    [-0.19, 0.44, 0.16, 0.18],
    [0.19, 0.45, 0.16, 0.18],
    [-0.21, 0.64, 0.17, 0.19],
    [0.21, 0.65, 0.17, 0.19],
    [-0.15, 0.81, 0.12, 0.14],
    [0.15, 0.82, 0.12, 0.14],
  ];
  for (const [ox, oy, rx, ry] of lobes) {
    const dx = cx.sub(ox).div(rx);
    const dy = st.y.sub(oy).div(ry);
    const ang = st.y.mul(24).add(cx.mul(18));
    const ripple = float(0.82).add(sin(ang).mul(0.22));
    const d = dx.mul(dx).add(dy.mul(dy)).sqrt();
    blade = blade.max(smoothstep(ripple.add(0.06), ripple.sub(0.04), d));
  }
  const alpha = twig.max(blade).clamp(0, 1);
  const vein = smoothstep(0.18, 0.02, abs(cx.mul(4.5)));
  const mottling = (mx_noise_float(st.mul(18)) as Node).mul(0.5).add(0.5);
  const leafCol = mix(vec3(0.035, 0.088, 0.018), vec3(0.11, 0.18, 0.032), mottling.mul(0.75).add(vein.mul(0.25)));
  const twigCol = vec3(0.055, 0.032, 0.018);
  const color = mix(twigCol, leafCol, smoothstep(0.2, 0.6, blade));
  return { alpha, color };
}

export function createShowcaseFoliageMaterial(
  hd: ShowcasePbrSet | null,
  binding: ShowcaseSolverBinding | null,
): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
    alphaTest: 0.42,
    roughness: 0.72,
    metalness: 0,
  });
  const st = uv() as Node;
  const tint = (attribute('color', 'vec4') as Node).rgb;
  const heat = sampleWorldHeat(binding);
  const hot = smoothstep(0.12, 0.95, heat);
  const glowMask = smoothstep(0.35, 1.45, heat);
  const t = binding ? binding.time : uniform(0);

  let baseRgb: Node;
  let alpha: Node;
  if (hd) {
    const tex = texture(hd.albedo, st);
    baseRgb = tex.rgb;
    alpha = tex.a;
    material.normalMap = hd.normal;
    material.normalScale.set(1.15, 1.15);
  } else {
    const proc = proceduralLeafSprig(st);
    baseRgb = proc.color;
    alpha = proc.alpha;
  }

  // Subtle thermal leaf flutter + length-preserving edge flutter (C240).
  if (binding) {
    const phase = (positionWorld as Node).x.mul(9.2).add((positionWorld as Node).y.mul(6.7)).add((positionWorld as Node).z.mul(8.3));
    const amp = float(0.004).add(hot.mul(0.022));
    const gust = sin(t.mul(float(3.2).add(hot.mul(5.8))).add(phase));
    const flutter = sin(t.mul(11.4).add(phase.mul(2.1))).mul(0.35);
    const tip = float(1).sub(st.y).clamp(0, 1);
    const offset = vec3(gust.add(flutter), flutter.mul(0.5), gust.mul(-0.65)).mul(amp.mul(tip));
    const edgeFlutter = windDetailFlutterNode(vec3(1, 0.35, 0.65), t, vec2(phase, phase.mul(0.6)), vec2(tip.mul(0.008), tip.mul(0.004)));
    material.positionNode = (positionLocal as Node).add(offset).add(edgeFlutter);
  }

  // Scorch: dark forest green -> warm parched amber -> charred leaf margin.
  const prof = showcaseHeatProfile('oakLeaf');
  const parched = mix(baseRgb.mul(tint), vec3(0.22, 0.10, 0.018), hot.mul(0.65));
  const charred = mix(parched, vec3(0.022, 0.018, 0.016), smoothstep(0.55, 1.25, heat).mul(prof.scorch));
  material.colorNode = charred;
  material.opacityNode = alpha;

  // Backlit amber-gold subsurface translucency + glowing red-orange ember rim along cut edges.
  const rimEdge = smoothstep(0.64, 0.42, alpha).mul(smoothstep(0.39, 0.45, alpha));
  const crackle = (mx_noise_float(vec3((positionWorld as Node).x.mul(14), (positionWorld as Node).y.mul(14), t.mul(1.8))) as Node).mul(0.35).add(0.65);
  const backlit = vec3(1.15, 0.42, 0.055).mul(glowMask.mul(prof.translucency).mul(0.58 + 0).mul(crackle));
  const emberRim = vec3(2.8, 0.52, 0.06).mul(rimEdge.mul(glowMask).mul(prof.ember).mul(crackle));
  material.emissiveNode = binding ? backlit.add(emberRim) : vec3(0);
  return material;
}

export function createShowcaseSurfaceMaterial(
  slot: Exclude<ShowcaseSlot, 'oakLeaf'>,
  hd: ShowcasePbrSet | null,
  binding: ShowcaseSolverBinding | null,
): THREE.MeshStandardNodeMaterial {
  const isIron = slot === 'iron';
  const material = new THREE.MeshStandardNodeMaterial({
    roughness: isIron ? 0.56 : slot === 'timber' ? 0.86 : 0.9,
    metalness: isIron ? 0.85 : 0,
  });
  const st = uv() as Node;
  const aoVert = (attribute('color', 'vec4') as Node).rgb;
  const heat = sampleWorldHeat(binding);
  const hot = smoothstep(0.36, 1.25, heat);
  const scorch = smoothstep(0.42, 1.45, heat);
  const prof = showcaseHeatProfile(slot);
  const t = binding ? binding.time : uniform(0);

  let baseRgb: Node;
  let creviceMask: Node = float(0.5);
  if (hd) {
    baseRgb = texture(hd.albedo, st).rgb;
    material.normalMap = hd.normal;
    material.normalScale.set(slot === 'bark' ? 1.35 : 1.15, slot === 'bark' ? 1.35 : 1.15);
    if (hd.orm) {
      const orm = texture(hd.orm, st);
      material.aoNode = orm.r;
      material.roughnessNode = clamp(orm.g, 0.48, 0.98);
      creviceMask = float(1).sub(orm.r);
    }
  } else {
    const p = positionWorld as Node;
    if (slot === 'bark') {
      const ridge = abs(sin(st.x.mul(22).add((mx_noise_float(p.mul(5.5)) as Node).mul(2.4))));
      const grain = (mx_noise_float(p.mul(18)) as Node).mul(0.5).add(0.5);
      baseRgb = mix(vec3(0.025, 0.017, 0.012), vec3(0.11, 0.072, 0.048), ridge.mul(0.65).add(grain.mul(0.35)));
      creviceMask = float(1).sub(ridge);
    } else if (slot === 'stone') {
      const row = floor(st.y.mul(4.5));
      const bx = fract(st.x.mul(3.0).add(row.mul(0.45)));
      const by = fract(st.y.mul(4.5));
      const joint = smoothstep(0.02, 0.08, bx.min(float(1).sub(bx))).mul(smoothstep(0.02, 0.09, by.min(float(1).sub(by))));
      const grain = (mx_noise_float(p.mul(14)) as Node).mul(0.5).add(0.5);
      baseRgb = mix(vec3(0.04, 0.038, 0.034), vec3(0.14, 0.135, 0.12).mul(grain.mul(0.45).add(0.7)), joint);
      creviceMask = float(1).sub(joint);
    } else if (slot === 'timber') {
      const plank = abs(sin(st.y.mul(18).add((mx_noise_float(p.mul(7)) as Node).mul(1.2))));
      const fibre = (mx_noise_float(vec3(p.x.mul(10), p.y.mul(32), p.z.mul(10))) as Node).mul(0.5).add(0.5);
      baseRgb = mix(vec3(0.03, 0.02, 0.013), vec3(0.135, 0.088, 0.052), plank.mul(0.45).add(fibre.mul(0.55)));
      creviceMask = float(1).sub(plank).mul(0.8);
    } else {
      const rust = (mx_noise_float(p.mul(16)) as Node).mul(0.5).add(0.5);
      baseRgb = mix(vec3(0.04, 0.036, 0.035), vec3(0.14, 0.06, 0.025), smoothstep(0.52, 0.85, rust));
      creviceMask = float(0.2);
    }
  }

  // Live charring and glowing ember fissures driven by the fire field.
  const tinted = baseRgb.mul(aoVert);
  const charred = mix(tinted, vec3(0.016, 0.013, 0.012), scorch.mul(prof.scorch));
  material.colorNode = charred;

  if (binding && prof.ember > 0) {
    const pulse = (mx_noise_float(vec3((positionWorld as Node).x.mul(9), (positionWorld as Node).y.mul(9), t.mul(1.6))) as Node).mul(0.32).add(0.68);
    const fissure = smoothstep(0.35, 0.85, creviceMask);
    const ember = mix(vec3(0.85, 0.12, 0.01), vec3(2.4, 0.56, 0.06), smoothstep(0.55, 1.5, heat));
    material.emissiveNode = ember.mul(hot.mul(fissure.mul(0.85).add(0.15)).mul(prof.ember).mul(pulse));
  }
  return material;
}

/** Own and hot-swap procedural/HD showcase materials for an assembled GLB root. */
export function createShowcaseController(root: THREE.Object3D): ShowcaseController {
  const entries: { mesh: THREE.Mesh; slot: ShowcaseSlot }[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const slot = showcaseSlotForMesh(mesh.name);
    if (!slot) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    entries.push({ mesh, slot });
  });

  let activeHd: ShowcaseTextureMap | null = null;
  let activeBinding: ShowcaseSolverBinding | null = null;
  let ownedMaterials: THREE.Material[] = [];
  let disposed = false;

  const rebuild = () => {
    if (disposed) return;
    const previous = ownedMaterials;
    const next: THREE.Material[] = [];
    for (const { mesh, slot } of entries) {
      const mat = slot === 'oakLeaf'
        ? createShowcaseFoliageMaterial(activeHd?.oakLeaf ?? null, activeBinding)
        : createShowcaseSurfaceMaterial(slot, slot === 'iron' ? null : (activeHd?.[slot] ?? null), activeBinding);
      mesh.material = mat;
      next.push(mat);
    }
    ownedMaterials = next;
    for (const mat of previous) mat.dispose();
  };

  // Start immediately with procedural zero-download fallback materials.
  rebuild();

  return {
    get hasHd() { return activeHd !== null; },
    bindSolver(binding) {
      if (disposed) return;
      activeBinding = binding;
      rebuild();
    },
    applyHd(textures) {
      if (disposed) return;
      activeHd = textures;
      rebuild();
    },
    clearHd() {
      if (disposed || activeHd === null) return;
      activeHd = null;
      rebuild();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const mat of ownedMaterials.splice(0)) mat.dispose();
    },
  };
}

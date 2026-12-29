/**
 * Flame Core v2 volume renderer.
 *
 *  - Light volume (compute, half resolution): transmittance toward the key
 *    light through soot and obstacles (R), once per frame. The raymarch reads
 *    one filtered texel per step instead of marching shadow rays per sample.
 *    C75: fire glow (G), the mean emission of a fixed symmetric neighbourhood,
 *    gathered in the same pass, occluded by solids read block by block.
 *    C76: heat (B) and soot (A) averaged over the 2³ fine block, the low pass
 *    of the sub-voxel sharpening.
 *  - Raymarch (fragment, own pass at `renderScale`): emission from the
 *    blackbody LUT and the reaction rate (blue zone), soot extinction,
 *    single scattering of the key light, ambient; analytic per-step
 *    integration; ray clipped by the scene depth; early exit. C75: fire glow
 *    scattered by smoke, visual density faded toward the open domain faces.
 *    C76: heat and soot sharpened against their low pass, bounded both ways.
 *  - Temporal resolve: linear HDR + opacity, 3×3 neighbourhood clamp.
 *  - Composition: scene · (1 − α) + resolved volume, bloom, ACES output.
 *    C77 seam: an optional extra radiance joins the resolved volume before the
 *    bloom, once; without it the graph is unchanged.
 *  - C79 export target: the same HDR sum and halo, alone in a square RGBA
 *    target, only while an export runs (VolumeExport below). With an extra
 *    radiance, the export keeps the scene depth for it alone: the march
 *    ignores it and its colour never reaches the export.
 *  - C125 decor light field (DecorLightField): five small dispatches in one
 *    compute pass that turn the emission into the light the scene's decor
 *    receives, run after the light volume and only while that model is in use.
 *  - C126 heat haze (HeatHazeField): a small pass integrates the gradient of the
 *    simulated heat along the view rays; the composition reads the scene and
 *    the resolved volume at the lookup it displaces. Built on first use; with a
 *    gain of 0 the composition is the graph of before and the pass is not drawn.
 *    Never in the export target (C79), which stays the fire alone.
 *  - C127 detail lattices: after setDetailLattice(true), the raymarch reads the detail noise in the two
 *    lattices of the noise volume (8³ and 16³ texels) and does the volume's interpolation itself.
 *    The 64³ volume left the texture cache at every step; the second octave cost 54 to 61 % of the
 *    march (C83). A second march material, built with the lattices when asked for and released when
 *    the march returns to the volume: off, the default, the mesh keeps the material of before, whose
 *    shader is untouched, and nothing else is allocated.
 *  - C178 sculpted smoke (trial): after setSmokeLook(true), a third march material and a small light
 *    volume of its own (cold rim light, share of the ambient). Off, the default: neither exists, the
 *    march and the light pass are those of before.
 *
 * CPU mirrors: smokeLook.ts, flameShading.ts, temporalBlend.ts, decorLight.ts, heatHaze.ts, noise.ts (lattices, kernel in detailLattice.ts). No readback, no React state.
 */
import * as THREE from 'three/webgpu';
import {
  Break,
  Continue,
  Fn,
  If,
  Loop,
  cameraFar,
  cameraNear,
  cameraPosition,
  ceil,
  dot,
  exp,
  float,
  floor,
  fract,
  instanceIndex,
  int,
  interleavedGradientNoise,
  ivec3,
  length,
  perspectiveDepthToViewZ,
  max,
  min,
  mix,
  pass,
  positionWorld,
  pow,
  replaceDefaultUV,
  screenCoordinate,
  screenUV,
  select,
  smoothstep,
  texture,
  texture3D,
  textureStore,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { BLACKBODY_LUT_SIZE, BLACKBODY_TEMPERATURE_MAX_K, BLACKBODY_TEMPERATURE_MIN_K, generateBlackbodyLut } from '../../shared/blackbody.ts';
import type { FlameSolver } from '../sim/FlameSolver.ts';
import {
  DEFAULT_RENDER, detailPhase, DETAIL_OCTAVE2_FREQ, DETAIL_OCTAVE2_OFFSET, DETAIL_OCTAVE2_WEIGHT, EDGE_FADE_TOP_SCALE, FIRE_GLOW_BLOCK, FIRE_GLOW_COOL_BAND, FIRE_GLOW_MAX,
  FIRE_GLOW_RECEIVER_FLOOR, FIRE_GLOW_RECEIVER_OFFSETS, FIRE_GLOW_TAPS, MULTI_SCATTER_BACK_FACTOR, MULTI_SCATTER_BACK_WEIGHT,
  MULTI_SCATTER_OCTAVE_EXP, MULTI_SCATTER_OCTAVE_GAIN, PYRO_BILLOW_CARVE, PYRO_BILLOW_SCALE, PYRO_CARVE_CELLS,
  PYRO_CREVICE_RANGE, PYRO_DEEP_TINT, PYRO_DEPTH_SCALE, PYRO_GLOW_EXP, PYRO_GLOW_GAIN, PYRO_GLOW_REF, PYRO_HOT_BAND,
  PYRO_MULTI_SCATTER_BOOST, PYRO_NEAR_TINT, SHARPEN_MAX_BOOST, fireGlowTint, type FlameRenderParams,
} from './flameShading.ts';
import { unpadRows } from '../persistence/flipbook.ts';
import { createDetailLattices, latticeDetailNode, type DetailLattices } from './detailLattice.ts';
import {
  OPENNESS_PATHS, OPENNESS_REACH, OPENNESS_SAMPLES, RIM_ANISOTROPY, RIM_STEPS, SHOULDER_KNEE, SMOKE_LOOK, SMOKE_LOOK_OFF, SMOKE_SOLID_EXTINCTION,
  TEAR_CELLS, TEAR_FINE, TEAR_FREQUENCY, TEAR_NOISE, rimColour, rimDirection, tearPhase, type SmokeLookParams,
} from './smokeLook.ts';
import { ERF, FILM_GAIN, FLAME_SHEETS, FILM_SHUTTER, SHEET_FLAT, SOFT_REACH, SOFT_TAPS, filmSoftness, filmStrength, type FlameSheetParams } from './flameSheets.ts';
import { DETAIL_FLOW_MAX_SPEED, detailFlowPhases } from './detailFlow.ts';
import { BLAST_LOOK } from '../fx/pyro.ts';
import type { ExportView } from '../persistence/sheetFraming.ts';
import { temporalVolume, type TemporalVolumeNode } from './TemporalVolumeNode.ts';
import { DecorLightField } from './DecorLightField.ts';
import { HeatHazeField } from './HeatHazeField.ts';
import { GLARE, type LensView } from '../lens.ts';
import { LensNode } from './LensNode.ts';
import { HAZE_AIR_REFRACTIVITY, HAZE_EDGE_BAND, HAZE_MAX_OFFSET, HAZE_WEIGHT_EPSILON } from './heatHaze.ts';
import { BLUE_VISIBILITY_EPSILON, CELL_EXIT_EPSILON, OCCUPANCY_BLOCK, PARALLEL_EPSILON, SOOT_VISIBILITY_EPSILON,
  maxCoarseCrossings, occupancyDims, skipSupportsDetail } from './emptySpace.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/**
 * C77 seam: builds, once, a linear HDR RGB node added to the resolved volume
 * before the halo. `sceneViewZ` is the opaque scene's view z at the current
 * fragment, in the ordinary image as in the export (whose PNG still draws no
 * scene). The callee owns and disposes whatever the node reads, and does its
 * own depth test and smoke attenuation: the composition only adds it.
 */
export interface ExtraRadianceContext {
  camera: THREE.PerspectiveCamera;
  sceneViewZ: Node;
  /**
   * C77×C79: a pass the extra radiance reads is drawn at the square size of
   * the image while an export runs, then at its ordinary size again.
   */
  sizeWithExport(pass: THREE.PassNode): void;
}

export type ExtraRadiance = (context: ExtraRadianceContext) => Node;

export interface FlameVolumeRendererOptions {
  stableDetailPhase?: 'all' | 'lattice';
  renderer: THREE.WebGPURenderer;
  solver: FlameSolver;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  params?: Partial<FlameRenderParams>;
  /**
   * C77/C79 seam: called once, in the constructor; the node it returns is
   * read by both the ordinary image and the export (hdrBeforeHalo).
   */
  extraRadiance?: ExtraRadiance;
}

/** C79: jittered marches averaged per exported image. */
export const EXPORT_JITTERS = 8;
/** Halo resolution of an export: a fixed reference height, whatever the window and the image size. */
const EXPORT_HALO_SIZE = 1024;
const EXPORT_LOOK = new THREE.Vector3();
const EXPORT_FORWARD = new THREE.Vector3();
/** No layer at all: nothing of the scene is drawn. */
const EXPORT_LAYERS = new THREE.Layers();
EXPORT_LAYERS.disableAll();

type UniformKey = Exclude<keyof FlameRenderParams, 'raySteps' | 'lightSteps' | 'renderScale' | 'temporalBlend' | 'bloomStrength' | 'bloomRadius' | 'bloomThreshold' | 'lightUpdateStride'>;

export class FlameVolumeRenderer {
  readonly pipeline: THREE.RenderPipeline;
  readonly volumeScene = new THREE.Scene();
  params: FlameRenderParams;

  private readonly renderer: THREE.WebGPURenderer;
  private readonly stableDetailPhase: FlameVolumeRendererOptions['stableDetailPhase'];
  private readonly solver: FlameSolver;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly lightVolume: THREE.Storage3DTexture;
  private readonly lightDims: [number, number, number];
  private lightPass: Node;
  private readonly occupancy: THREE.Storage3DTexture;
  private readonly occupancyRaw: THREE.Storage3DTexture;
  private readonly coarseDims: [number, number, number];
  private readonly occupancyPass: Node;
  private readonly dilationPass: Node;
  private readonly blackbodyLut: THREE.DataTexture;
  /**
   * C127: lattices of the detail noise (low band 8³, high band 16³), read by the lattice march
   * material. Created with that material by the first setDetailLattice(true), released with it
   * when the march returns to the volume: null in the profiles that never ask for them.
   */
  private detailLattices: DetailLattices | null = null;
  /**
   * C127: the source last asked for (setDetailLattice). The march follows it at once, except
   * during an export (C79), whose every image is drawn with the material it started with: the
   * choice then waits for endExport().
   */
  private detailLatticeAsked = false;
  /** C167: flowmap detail last asked for (setDetailFlow); like the lattices, an export keeps its own until endExport(). */
  private detailFlowAsked = false;
  /** C178: sculpted smoke last asked for (setSmokeLook); an export keeps its own until endExport(). */
  private smokeLookAsked = false;
  /** C178: the light volume of the smoke look (R rim transmittance, G openness) and its pass; null while off. */
  private smokeLight: { texture: THREE.Storage3DTexture; pass: Node } | null = null;
  private smokeLookParams: SmokeLookParams = { ...SMOKE_LOOK };
  /** C188: luminous sheets last asked for (setFlameSheets); an export keeps its own until endExport(). */
  private flameSheetsAsked = false;
  private flameSheetParams: FlameSheetParams = { ...FLAME_SHEETS };
  private readonly sheetUniforms = { contrast: uniform(0), pivot: uniform(1), blue: uniform(1), strength: uniform(0), heat: uniform(FLAME_SHEETS.heat), width: uniform(FLAME_SHEETS.width), soot: uniform(FLAME_SHEETS.soot), fuel: uniform(FLAME_SHEETS.fuel), body: uniform(1), soften: uniform(0), even: uniform(0) } as Record<keyof FlameSheetParams, Node>;
  private readonly smokeUniforms = {
    rimDirection: uniform(new THREE.Vector3(0, 1, 0)), rimColour: uniform(new THREE.Vector3()),
    openness: uniform(0), tears: uniform(0), tone: uniform(0), shoulder: uniform(0), tearPhase: uniform(new THREE.Vector3()),
  } as Record<'tearPhase' | 'rimDirection' | 'rimColour' | 'openness' | 'tears' | 'tone' | 'shoulder', Node>;
  /**
   * C125: light of the fire on the decor, read by FireFieldLight. Allocated with
   * the renderer (a few hundred kilobytes), computed only after setDecorLight(true).
   */
  readonly decorLight: DecorLightField;
  private decorLightOn = false;
  private decorLightStride = 1;
  /** Simulated seconds per step: with the stride, how old the field may be. */
  private decorLightStep = 1 / 60;
  private decorLightFrame = 0;
  private decorLightDirty = true;
  /** Simulated time of the fields the decor light was last computed from. */
  private decorLightTime = Number.NaN;
  /**
   * C126: deviation pass of the heat haze and the composition that reads it.
   * Built when setHeatHaze() takes the gain from 0 to a positive value, released
   * (pass, target, material, geometry) when it returns to 0: null without haze.
   */
  private heatHaze: HeatHazeField | null = null;
  /** C126: gain of the haze (1: the refractivity of real air); 0 when the plain output is in place. */
  private readonly hazeGain = uniform(0);
  /** C126: elements [0][0] and [1][1] of the camera projection (deviation angle → screen). */
  private readonly hazeProjection = uniform(new THREE.Vector2(1, 1));
  /** The resolved volume (radiance, opacity) and the halo, kept for the hazed composition. */
  private readonly resolved: Node;
  /**
   * C126: near and far planes of the scene camera. The composition is drawn by the
   * pipeline's own quad camera, so `cameraNear` and `cameraFar` are not the scene's there.
   */
  private readonly hazeClip = uniform(new THREE.Vector2(0.01, 100));
  /**
   * Field view: 0 render, 1 heat, 2 soot, 3 fuel, 4 combustion, 5 flow speed,
   * 6 vortices, 7 pressure. Flow views march without empty-space skipping.
   */
  readonly debugField = uniform(0);
  /** Powder flame colour and its weight (0 = blackbody only); flash: extra exposure (0 = none). */
  readonly powderColor = uniform(new THREE.Color(1, 1, 1));
  readonly powderAmount = uniform(0);
  readonly flashGain = uniform(0);
  /** C211: envelope of a detonation (0 = none: the uniforms keep the recipe's values); `edge`: the smoke it threw. */
  readonly blast = { level: 0, edge: 0 };
  /** C244: the lens of the image (setLens); null: the composition of before. */
  private lens: LensNode | null = null;
  /** The output with neither haze nor lens: always the same node. */
  private readonly plainOutput: Node;
  /** User contrast of the field views (1 = reference). */
  readonly debugScale = uniform(1);
  /** References: flow speed (m/s), vorticity (1/s), kinematic pressure (m²/s). */
  readonly debugRefs = uniform(new THREE.Vector3(1, 10, 0.05));
  private readonly mesh: THREE.Mesh;
  /**
   * The march materials. `volume` reads the detail noise in the 64³ volume: the shader of before
   * C127, the one the recipes are drawn with. `lattice` (C127) reads it in the lattices: built,
   * with the lattices, when the march is asked to read them, released when it returns to the
   * volume. Null in a renderer whose profile reads the volume.
   */
  private readonly marchMaterials: { readonly volume: THREE.MeshBasicNodeMaterial; lattice: THREE.MeshBasicNodeMaterial | null; smoke: THREE.MeshBasicNodeMaterial | null };
  // Owned: RenderPipeline.dispose() frees only its quad material, not passes.
  private readonly scenePass: THREE.PassNode;
  private readonly volumePass: Node;
  private readonly temporalPass: TemporalVolumeNode;
  private readonly bloomPass: Node;
  private readonly u: Record<UniformKey, Node> & {
    frame: Node; time: Node; boxMin: Node; boxSize: Node; cameraForward: Node; raySteps: Node;
    /** C75: linear RGB tint of the fire glow, from the recipe's colour temperature (CPU). */
    fireGlowTint: Node;
    /** Wind drift advecting render-time detail noise (zero when wind is zero). */
    detailWind: Node;
    phaseLow: Node; phaseHigh: Node; phasePyro: Node;
    /** C167: flowmap detail (1 on, 0 off), ages of its two phases, w_0 and 1/√(w_0² + w_1²), offsets of each phase. */
    detailFlow: Node; flowAges: Node; flowBlend: Node; flowOffset0: Node; flowOffset1: Node;
  };
  /** kelvinBase and kelvinPerHeat of the current tint: recomputed only when they change. */
  private readonly tintKelvin: [number, number] = [NaN, NaN];
  /** Scene depth (view z) behind the current fragment, wired into the raymarch. */
  private readonly sceneViewZ: Node;
  /**
   * C77×C79: 1 while an export with extra radiance runs; the march then
   * ignores the scene depth, kept for the embers' visibility test. Built only
   * with an extra radiance: without it, the raymarch graph is unchanged.
   */
  private readonly marchIgnoresScene: Node | null;
  /** C79: only between beginExport() and endExport(). */
  private exportTarget: VolumeExport | null = null;
  /** C79: look and quality frozen for the whole export; edits wait for its end. */
  private exportParams: FlameRenderParams | null = null;
  private lightPassStale = false;
  /** C77/C79: the extra radiance node, built once by the constructor; null: none. */
  private readonly extraRadiance: Node | null;
  /**
   * C77×C79: passes drawn at the image size during an export (the scene depth
   * and the passes the extra radiance registers), with the last ordinary size
   * each one had. Empty without extra radiance.
   */
  private readonly exportSized: { pass: THREE.PassNode; setSize: (width: number, height: number) => void; ordinary: [number, number] | null }[] = [];
  private frame = 0;
  private lightFrame = 0;
  private lightDirty = true;
  private readonly tmpLightDir = new THREE.Vector3();
  private disposed = false;
  /** Reduced motion: keep the raymarch jitter pattern fixed (frame 0). */
  jitterFrozen = false;

  constructor(options: FlameVolumeRendererOptions) {
    this.stableDetailPhase = options.stableDetailPhase;
    this.renderer = options.renderer;
    this.solver = options.solver;
    this.camera = options.camera;
    this.params = { ...DEFAULT_RENDER, ...options.params };

    const dims = this.solver.grid.dims;
    this.coarseDims = occupancyDims(dims);
    const occupancyTexture = (name: string) => {
      const field = new THREE.Storage3DTexture(...this.coarseDims);
      field.name = name;
      field.format = THREE.RedFormat;
      field.type = THREE.FloatType; // r32float: core storage, loads only
      field.minFilter = field.magFilter = THREE.NearestFilter;
      return field;
    };
    this.occupancyRaw = occupancyTexture('core/occupancy-raw');
    this.occupancy = occupancyTexture('core/occupancy');
    this.lightDims = [Math.ceil(dims[0] / 2), Math.ceil(dims[1] / 2), Math.ceil(dims[2] / 2)];
    this.lightVolume = new THREE.Storage3DTexture(...this.lightDims);
    this.lightVolume.name = 'core/light-volume';
    this.lightVolume.format = THREE.RGBAFormat;
    this.lightVolume.type = THREE.HalfFloatType;
    this.lightVolume.minFilter = THREE.LinearFilter;
    this.lightVolume.magFilter = THREE.LinearFilter;
    this.lightVolume.wrapS = THREE.ClampToEdgeWrapping;
    this.lightVolume.wrapT = THREE.ClampToEdgeWrapping;
    this.lightVolume.wrapR = THREE.ClampToEdgeWrapping;

    this.blackbodyLut = new THREE.DataTexture(generateBlackbodyLut(), BLACKBODY_LUT_SIZE, 1, THREE.RGBAFormat, THREE.FloatType);
    this.blackbodyLut.name = 'core/blackbody-lut';
    this.blackbodyLut.minFilter = THREE.LinearFilter;
    this.blackbodyLut.magFilter = THREE.LinearFilter;
    this.blackbodyLut.generateMipmaps = false;
    this.blackbodyLut.needsUpdate = true;

    const bounds = this.solver.bounds;
    const p = this.params;
    const scalarUniforms = {} as Record<UniformKey, Node>;
    for (const key of Object.keys(p) as (keyof FlameRenderParams)[]) {
      const value = p[key];
      if (key === 'raySteps' || key === 'lightSteps' || key === 'renderScale' || key === 'temporalBlend' || key === 'lightUpdateStride' || key.startsWith('bloom')) continue;
      scalarUniforms[key as UniformKey] = Array.isArray(value) ? uniform(new THREE.Vector3(...value)) : uniform(value as number);
    }
    this.u = {
      ...scalarUniforms,
      frame: uniform(0),
      time: uniform(0),
      boxMin: uniform(bounds.min),
      boxSize: uniform(bounds.size),
      cameraForward: uniform(new THREE.Vector3(0, 0, -1)),
      raySteps: uniform(p.raySteps, 'int'),
      fireGlowTint: uniform(new THREE.Vector3(1, 1, 1)),
      phaseLow: uniform(new THREE.Vector3()),
      phaseHigh: uniform(new THREE.Vector3()),
      phasePyro: uniform(new THREE.Vector3()),
      detailWind: uniform(new THREE.Vector3(0, 0, 0)),
      detailFlow: uniform(0),
      flowAges: uniform(new THREE.Vector2()),
      flowBlend: uniform(new THREE.Vector2(1, 1)),
      flowOffset0: uniform(new THREE.Vector3()),
      flowOffset1: uniform(new THREE.Vector3()),
    };

    this.decorLight = new DecorLightField({ solver: this.solver, uniforms: this.u, blackbodyLut: this.blackbodyLut });

    // The scene pass comes first: the raymarch clips rays by its depth.
    const scenePass = pass(options.scene, this.camera);
    this.scenePass = scenePass;
    // Sample the scene depth at this fragment's screen position, not at the box UVs.
    this.sceneViewZ = perspectiveDepthToViewZ(scenePass.getTextureNode('depth').sample(screenUV), cameraNear, cameraFar);
    this.marchIgnoresScene = options.extraRadiance ? uniform(0) : null;
    this.occupancyPass = this.buildOccupancyPass();
    this.dilationPass = this.buildDilationPass();
    this.lightPass = this.buildLightPass();
    this.marchMaterials = { volume: this.buildMaterial(false), lattice: null, smoke: null };

    const box = new THREE.BoxGeometry(bounds.size.x, bounds.size.y, bounds.size.z);
    this.mesh = new THREE.Mesh(box, this.marchMaterials.volume);
    this.mesh.position.copy(bounds.min).addScaledVector(bounds.size, 0.5);
    this.mesh.frustumCulled = false;
    this.volumeScene.add(this.mesh);

    // The volume alone, in its own scene, at reduced resolution.
    this.volumePass = pass(this.volumeScene, this.camera);
    this.volumePass.setResolutionScale(p.renderScale);
    this.temporalPass = temporalVolume(this.volumePass.getTextureNode(), this.camera, bounds.min, bounds.size);
    // C77/C79: the extra radiance is built once, here, after the scene depth it reads.
    if (options.extraRadiance) this.sizeWithExport(scenePass);
    this.extraRadiance = options.extraRadiance?.({
      camera: this.camera, sceneViewZ: this.sceneViewZ, sizeWithExport: (sized) => this.sizeWithExport(sized),
    }) ?? null;
    const volume = this.hdrBeforeHalo(this.temporalPass);
    this.resolved = volume;
    this.bloomPass = bloom(volume);
    this.bloomPass.setResolutionScale(0.5);
    this.applyBloom();
    this.pipeline = new THREE.RenderPipeline(this.renderer);
    this.plainOutput = this.composition();
    this.pipeline.outputNode = this.plainOutput;
  }

  setParams(patch: Partial<FlameRenderParams>): void {
    const previousLightSteps = this.params.lightSteps;
    // Explicit look edits invalidate history; governor no-op patches do not.
    if ((Object.keys(patch) as (keyof FlameRenderParams)[]).some((key) => patch[key] !== this.params[key])) {
      this.temporalPass.resetHistory();
      this.lightDirty = true;
      // C125: the decor light is computed with the same emission settings.
      this.decorLightDirty = true;
    }
    this.params = { ...this.params, ...patch };
    if (patch.renderScale !== undefined) this.volumePass.setResolutionScale(this.params.renderScale);
    // The light march length is unrolled in the kernel: rebuild it (one new
    // compute pipeline, compiled on next use) only when it actually changes.
    const lightSteps = Math.max(1, Math.round(this.params.lightSteps));
    if (lightSteps !== previousLightSteps) {
      this.params.lightSteps = lightSteps;
      // C79: an export keeps its light pass; the new one is built at its end.
      if (this.exportParams) this.lightPassStale = true;
      else {
        this.lightPass.dispose?.();
        this.lightPass = this.buildLightPass();
      }
    }
    this.applyBloom();
  }

  /**
   * The image: the opaque scene, the fire over it, its halo. C126: with the heat haze, the scene and the fire are read
   * where the hot air sends them. C244: with the lens, the scene is blurred by its distance, and the image closed by
   * its stray light, its darker corners and its grain. Neither: the composition of before them.
   */
  private composition(): Node {
    const volume = this.resolved, { lens } = this;
    // `at`: where the scene is read; the fire is read at the default coordinate, which the haze replaces.
    const layers = (at: Node): Node => (lens ? lens.scene(at) : (this.scenePass as Node).rgb).mul(float(1).sub(volume.a)).add(volume.rgb);
    const image = (this.heatHaze ? this.throughHaze(layers, this.heatHaze) : layers(screenUV)).add(this.bloomPass.rgb);
    return vec4(lens ? lens.finish(image.add(this.bloomPass.rgb.mul(vec3(1, 0.55, 0.26)).mul(GLARE))) : image, 1);
  }

  private recompose(): void {
    this.pipeline.outputNode = this.lens || this.heatHaze ? this.composition() : this.plainOutput;
    this.pipeline.needsUpdate = true;
  }

  /** C244: film through a lens (render/LensNode.ts), or not (false, the default). A change compiles one composition. */
  setLens(on: boolean): void {
    if (this.disposed || on === (this.lens !== null)) return;
    const before = this.lens;
    this.lens = on ? new LensNode(this.scenePass, this.camera) : null;
    this.recompose();
    before?.dispose();
  }

  /** C244: focus, blur and grain of this image; no effect without the lens. */
  syncLens(view: LensView): void { this.lens?.sync(view); }

  /** Adjust bloom pass resolution scale at runtime (e.g., 0.35 on fluid, 0.75 on ultra). */
  setBloomScale(scale: number): void {
    if (!this.bloomPass || !Number.isFinite(scale)) return;
    this.bloomPass.setResolutionScale(Math.min(1, Math.max(0.25, scale)));
  }

  /** Half-resolution light volume (R = key transmittance), exposed for studio floor shadow. */
  get lightVolumeTexture(): THREE.Storage3DTexture { return this.lightVolume; }

  /** C202: simulated time, as a node for the materials of the scene. */
  get simulationClock(): Node { return this.u.time; }

  /**
   * C202: emission of the fire at a world position (radiance per metre), as the march shades it but
   * without detail, sheets nor smoke in front. For a surface that mirrors the flame of this image.
   */
  fireRadiance(position: Node): Node {
    const { min, size } = this.solver.bounds, u = this.u;
    const uvw: Node = position.sub(vec3(min.x, min.y, min.z)).div(vec3(size.x, size.y, size.z)).toVar();
    const inside = uvw.x.greaterThan(0).and(uvw.x.lessThan(1)).and(uvw.y.greaterThan(0)).and(uvw.y.lessThan(1)).and(uvw.z.greaterThan(0)).and(uvw.z.lessThan(1));
    const s: Node = texture3D(this.solver.scalars, uvw, 0).toVar(), heat = s.y.max(0), soot = s.z.max(0);
    const lut = u.kelvinBase.add(heat.mul(u.kelvinPerHeat)).sub(BLACKBODY_TEMPERATURE_MIN_K).div(BLACKBODY_TEMPERATURE_MAX_K - BLACKBODY_TEMPERATURE_MIN_K).clamp(0, 1);
    const body = u.exposure.mul(pow(heat.sub(u.heatFloor).max(0), u.emissionGamma)).mul(u.sootExtinction.mul(soot).mul(float(1).sub(u.smokeAlbedo)).add(u.gasGlow));
    const blue = u.blueColor.mul(u.blueStrength.mul(s.w.max(0)).mul(float(1).sub(smoothstep(0, u.blueSootCut, soot))));
    return select(inside, (texture(this.blackbodyLut, vec2(lut, 0.5)) as Node).level(float(0)).rgb.mul(body).add(blue), vec3(0));
  }
  /** Uniform controlling volumetric smoke shadow strength on the floor (0 = off). */
  get floorShadowUniform(): Node { return this.u.floorShadow; }

  /**
   * C125: run the decor light field with each rendered frame (every `stride`
   * frames), or stop. Off by default: no dispatch, the frame of before.
   * `step` is the simulated time of one step: a frame the stride would skip is
   * refreshed all the same when the fields are more than `stride` steps away
   * from those the field was computed from (render()).
   */
  setDecorLight(enabled: boolean, stride = 1, step = 1 / 60): void {
    const next = Number.isFinite(stride) ? Math.min(4, Math.max(1, Math.round(stride))) : 1;
    if (enabled && !this.decorLightOn) this.decorLightDirty = true;
    this.decorLightOn = enabled;
    this.decorLightStride = next;
    if (Number.isFinite(step) && step > 0) this.decorLightStep = step;
  }

  /**
   * C125: what the decor light reads changed without the simulated time moving
   * (a new obstacle mask): the next rendered frame refreshes it.
   */
  invalidateDecorLight(): void { this.decorLightDirty = true; }

  /** C125: whether the decor light field is refreshed with the frames. */
  get decorLightEnabled(): boolean { return this.decorLightOn; }

  /**
   * C126: gain of the heat haze (recipe × profile; 1 is the refractivity of
   * real air). 0, the default, restores the composition of before: the same
   * output graph, no deviation pass, nothing allocated. A gain that leaves 0
   * builds the pass and its composition; a gain that returns to 0 releases
   * them (the pass, its target, its material and geometry). Crossing 0 either
   * way swaps the output node: one composition shader, and on the way up the
   * shader of the pass (a profile switch, measured in journal C126).
   */
  setHeatHaze(gain: number): void {
    if (this.disposed) return;
    const next = Number.isFinite(gain) ? Math.max(0, gain) : 0;
    const on = next > 0;
    if (on !== (this.heatHaze !== null)) {
      const before = this.heatHaze;
      this.heatHaze = on ? new HeatHazeField({ solver: this.solver, camera: this.camera, sceneViewZ: this.sceneViewZ, uniforms: this.u }) : null;
      this.recompose();
      // The pipeline rebuilds its output from the plain nodes before it draws again: nothing reads the pass any more.
      before?.dispose();
    }
    this.hazeGain.value = next;
  }

  /**
   * C127: read the detail noise of the raymarch in its lattices (true) or in the 64³ volume
   * (false, the default: the material of before and the recipes' image). The same noise to the
   * 8-bit rounding of the textures. The first request builds the lattices and the march material
   * that reads them (one render pipeline, compiled on its first image); a return to the volume
   * releases both. A change starts a new temporal history.
   *
   * During an export (C79) nothing changes: the planche keeps the material it began with, the
   * request is remembered and applied by endExport(), whether the export ended or was cancelled.
   */
  setDetailLattice(on: boolean): void {
    if (this.disposed) return;
    this.detailLatticeAsked = on;
    if (!this.exportTarget) this.applyDetailLattice();
  }

  /** Give the mesh the march material of the source last asked for, building or releasing the lattice one. */
  private applyDetailLattice(): void {
    const on = this.detailLatticeAsked;
    if (this.disposed || this.detailLattice === on) return;
    // C178: the smoke material reads the noise where the march did: rebuilt below for the new source.
    const smoke = this.marchMaterials.smoke !== null;
    this.releaseSmokeMaterial();
    if (on) {
      this.detailLattices = createDetailLattices();
      this.marchMaterials.lattice = this.buildMaterial(true);
      this.mesh.material = this.marchMaterials.lattice;
    } else {
      this.mesh.material = this.marchMaterials.volume;
      this.releaseDetailLattice();
    }
    if (smoke) this.useSmokeMaterial();
    this.temporalPass.resetHistory();
  }

  /** The lattice march material and its lattices; nothing reads them any more. */
  private releaseDetailLattice(): void {
    this.marchMaterials.lattice?.dispose();
    this.marchMaterials.lattice = null;
    for (const lattice of this.detailLattices ?? []) lattice.dispose();
    this.detailLattices = null;
  }

  /**
   * C167: detail noise carried by the local flow (detailFlow.ts) instead of the uniform rise.
   * Off by default: the march of before, image for image. A change starts a new temporal history.
   */
  setDetailFlow(on: boolean): void {
    if (this.disposed) return;
    this.detailFlowAsked = on;
    if (!this.exportTarget) this.applyDetailFlow();
  }

  private applyDetailFlow(): void {
    const value = this.detailFlowAsked ? 1 : 0;
    if (this.disposed || this.u.detailFlow.value === value) return;
    this.u.detailFlow.value = value;
    this.temporalPass.resetHistory();
  }

  /**
   * C178: sculpted smoke (smokeLook.ts): cold rim light, occluded ambient, torn edges, sooty then
   * clean scattering, highlights that keep their hue. Off by default. The first request builds the
   * smoke light volume, its pass and a march material; a return to off releases the three. Same
   * rule as the lattices during an export: the planche keeps what it began with.
   */
  setSmokeLook(on: boolean, params?: Partial<SmokeLookParams>): void {
    if (this.disposed) return;
    this.smokeLookAsked = on;
    if (params) this.smokeLookParams = { ...this.smokeLookParams, ...params };
    if (!this.exportTarget) this.applySmokeLook();
  }

  private applySmokeLook(): void {
    const on = this.smokeLookAsked;
    if (this.disposed) return;
    const p = on ? this.smokeLookParams : SMOKE_LOOK_OFF, u = this.smokeUniforms;
    u.openness.value = p.openness; u.tears.value = p.tears; u.tone.value = p.tone; u.shoulder.value = p.shoulder;
    u.rimColour.value.set(...rimColour(this.params.lightColor, p.rim));
    if (on) this.temporalPass.resetHistory();
    if (this.smokeLook === on) return;
    if (on) {
      this.smokeLight = this.buildSmokeLight();
      this.useSmokeMaterial();
      this.lightDirty = true;
    } else {
      this.mesh.material = this.marchMaterials.lattice ?? this.marchMaterials.volume;
      this.releaseSmokeMaterial();
      this.smokeLight?.pass.dispose?.();
      this.smokeLight?.texture.dispose();
      this.smokeLight = null;
    }
    this.temporalPass.resetHistory();
  }

  private useSmokeMaterial(): void {
    this.marchMaterials.smoke = this.buildMaterial(this.marchMaterials.lattice !== null, this.smokeLight!.texture);
    this.mesh.material = this.marchMaterials.smoke;
  }

  private releaseSmokeMaterial(): void {
    this.marchMaterials.smoke?.dispose();
    this.marchMaterials.smoke = null;
  }

  /**
   * C188: luminous sheets (flameSheets.ts). Uniforms only: no texture, no pass, no other material.
   * Same rule as the smoke during an export: the planche keeps what it began with.
   */
  setFlameSheets(on: boolean, params?: Partial<FlameSheetParams>): void {
    if (this.disposed) return;
    this.flameSheetsAsked = on;
    if (params) this.flameSheetParams = { ...this.flameSheetParams, ...params };
    if (!this.exportTarget) this.applyFlameSheets(params !== undefined);
  }

  private applyFlameSheets(changed = false): void {
    const on = this.flameSheetsAsked, p = this.flameSheetParams, u = this.sheetUniforms;
    if (this.disposed || (this.flameSheets === on && !(on && changed))) return;
    const softness = on && p.contrast > 0 ? filmSoftness(p.soften, this.solver.grid.cellSize) : 0;
    u.soften.value = softness; u.even.value = p.even; u.strength.value = on ? filmStrength(p.strength, softness, p.even) : 0;
    u.contrast.value = on ? p.contrast : 0; u.pivot.value = Math.max(p.pivot, 1e-3); u.blue.value = p.blue;
    u.heat.value = p.heat; u.width.value = Math.max(p.width, 1e-3); u.soot.value = p.soot; u.fuel.value = p.fuel; u.body.value = p.body;
    this.temporalPass.resetHistory();
  }

  /** C188: whether the luminous sheets are drawn at present (an export keeps its own). */
  get flameSheets(): boolean { return this.sheetUniforms.strength.value > 0; }

  /** C178: whether the sculpted smoke is drawn at present (an export keeps its own). */
  get smokeLook(): boolean { return this.smokeLight !== null; }
  /** C178: the light pass of the smoke look, for pipeline warm-up; null while off. */
  get smokeComputePass(): Node | null { return this.smokeLight?.pass ?? null; }

  /** C167: whether the detail noise follows the local flow at present (an export keeps its own). */
  get detailFlow(): boolean { return this.u.detailFlow.value === 1; }

  /** C127: whether the raymarch reads the detail noise in the lattices at present (an export keeps its own). */
  get detailLattice(): boolean { return this.marchMaterials.lattice !== null && this.mesh.material !== this.marchMaterials.volume; }

  /** C126: gain in force; 0 when the haze is neither computed nor read. */
  get heatHazeGain(): number { return this.hazeGain.value as number; }

  /** C126: the deviation pass while the haze is drawn (benches and parity checks); null otherwise. */
  get heatHazeField(): HeatHazeField | null { return this.heatHaze; }

  /** Light-volume compute pass, exposed to the benches. */
  get lightComputePass(): Node { return this.lightPass; }

  /** C206: every compute pass an image may encode, for pipeline warm-up. */
  warmupPasses(): Node[] {
    return [
      this.lightPass, this.occupancyPass, this.dilationPass, ...(this.smokeLight ? [this.smokeLight.pass] : []),
      // C125: the dispatches of the decor light, when this build uses them.
      ...(this.decorLightOn ? this.decorLight.passes : []),
    ];
  }

  /** C206: compile what each pass draws, for the target it draws to. */
  compileScene(): Promise<void> { return this.scenePass.compileAsync(this.renderer); }
  compileVolume(): Promise<void> { return this.volumePass.compileAsync(this.renderer); }
  async compileHaze(): Promise<void> { await this.heatHaze?.pass.compileAsync(this.renderer); }
  /**
   * C72: restart the jitter sequence and drop the temporal history, so the
   * images after a scene reset do not depend on the frames rendered before it.
   */
  resetSequence(): void {
    this.frame = 0;
    this.lightFrame = 0;
    this.lightDirty = true;
    this.decorLightFrame = 0;
    this.decorLightDirty = true;
    this.temporalPass.resetHistory();
  }

  /** Light volume + composited frame. Call once per animation frame. */
  render(time: number): void {
    if (this.disposed) return;
    this.syncFrame(time, this.jitterFrozen ? 0 : this.frame++ % 4096);
    this.temporalPass.prepare(time, this.params.temporalBlend, this.jitterFrozen);
    this.computeFields(false);
    // C125: the decor's light, from the fields of this frame, before the scene pass reads it.
    // Refreshed every `stride` frames, and at once when it is out of date: asked for
    // (reset, end of an export, look edit, new mask), or computed from fields that are no
    // longer within `stride` steps of this image (an export or steps played without an image
    // moved the simulated time; a restore moved it back). NaN: never computed.
    if (this.decorLightOn) {
      const away = time - this.decorLightTime;
      const outdated = !(away >= 0) || away > this.decorLightStride * this.decorLightStep * (1 + 1e-6);
      if (this.decorLightDirty || outdated || this.decorLightFrame % this.decorLightStride === 0) {
        this.decorLightDirty = false;
        this.decorLightTime = time;
        this.decorLight.compute(this.renderer);
      }
      this.decorLightFrame += 1;
    }
    // C126: the camera axes and projection the deviation is integrated and projected with.
    if (this.heatHaze && this.hazeGain.value > 0) {
      this.heatHaze.sync();
      const projection = this.camera.projectionMatrix.elements;
      this.hazeProjection.value.set(projection[0], projection[5]);
    }
    this.pipeline.render();
  }

  /** Uniforms of one image: look, light, jitter index, time, camera. */
  private syncFrame(time: number, jitter: number, p: FlameRenderParams = this.params): void {
    for (const key of Object.keys(this.u) as (keyof FlameVolumeRenderer['u'])[]) {
      if (!(key in p)) continue;
      this.hazeClip.value.set(this.camera.near, this.camera.far);
      const value = p[key as keyof FlameRenderParams];
      const node = this.u[key];
      if (Array.isArray(value)) node.value.set(value[0], value[1], value[2]);
      else node.value = value;
    }
    // C188: the skins carry the detail; the noise is read only where the sculpted smoke is torn by it.
    // C211: but the ball of a detonation fills its volume: it needs the billows of the noise.
    const amplitude = this.flameSheets ? p.detailAmplitude * this.blast.level : p.detailAmplitude;
    this.u.detailAmplitude.value = amplitude;
    if (this.flameSheets && !this.smokeLight && amplitude === 0) this.u.detailOctaves.value = 0;
    // C210: under the film, C76 doubled a one-cell ripple of the heat into stripes; the skins are thin without it.
    if (this.sheetUniforms.contrast.value > 0) this.u.sharpen.value = 0;
    const { level, edge } = this.blast, sheets = this.flameSheetParams;
    this.sheetUniforms.fuel.value = sheets.fuel * (1 - level);
    this.sheetUniforms.body.value = sheets.body + (Math.max(sheets.body, BLAST_LOOK.body) - sheets.body) * level;
    this.u.edgeFadeCells.value = p.edgeFadeCells * (1 + BLAST_LOOK.edge * edge);
    this.tmpLightDir.set(p.lightDirection[0], p.lightDirection[1], p.lightDirection[2]).normalize();
    this.u.lightDirection.value.copy(this.tmpLightDir);
    this.u.raySteps.value = Math.max(8, Math.round(p.raySteps));
    this.u.frame.value = jitter;
    this.u.time.value = time;
    const wind = this.solver.flow?.wind;
    if (wind) this.u.detailWind.value.set(wind[0], wind[1], wind[2]);
    else this.u.detailWind.value.set(0, 0, 0);
    if (p.detailOctaves > 0 && this.u.detailFlow.value === 1) {
      const flow = detailFlowPhases(time);
      this.u.flowAges.value.set(flow.ages[0], flow.ages[1]);
      this.u.flowBlend.value.set(flow.weights[0], flow.norm);
      this.u.flowOffset0.value.set(...flow.offsets[0]);
      this.u.flowOffset1.value.set(...flow.offsets[1]);
    }
    if ((p.detailOctaves > 0 || p.pyroGlow > 0) && this.usesStableDetailPhase(this.detailLattice)) {
      const dx = -(wind?.[0] ?? 0) * time * p.detailScale;
      const dy = (-(wind?.[1] ?? 0) - p.detailRise) * time * p.detailScale;
      const dz = -(wind?.[2] ?? 0) * time * p.detailScale;
      if (p.detailOctaves > 0) {
        this.u.phaseLow.value.set(detailPhase(dx), detailPhase(dy), detailPhase(dz));
        this.u.phaseHigh.value.set(
          detailPhase(dx, DETAIL_OCTAVE2_FREQ, DETAIL_OCTAVE2_OFFSET[0]),
          detailPhase(dy, DETAIL_OCTAVE2_FREQ, DETAIL_OCTAVE2_OFFSET[1]),
          detailPhase(dz, DETAIL_OCTAVE2_FREQ, DETAIL_OCTAVE2_OFFSET[2]),
        );
      }
      if (p.pyroGlow > 0) {
        this.u.phasePyro.value.set(
          detailPhase(dx, PYRO_BILLOW_SCALE),
          detailPhase(dy, PYRO_BILLOW_SCALE),
          detailPhase(dz, PYRO_BILLOW_SCALE),
        );
      }
    }
    if (p.kelvinBase !== this.tintKelvin[0] || p.kelvinPerHeat !== this.tintKelvin[1]) {
      this.tintKelvin[0] = p.kelvinBase; this.tintKelvin[1] = p.kelvinPerHeat;
      const tint = fireGlowTint(p);
      this.u.fireGlowTint.value.set(tint[0], tint[1], tint[2]);
    }
    // The fixed 3×3×3 halo cannot cover larger displacement. Fall back to
    // the original march (and no occupancy dispatches) for those look edits.
    const detailReach = p.detailOctaves === 0 ? 0 : p.detailOctaves >= 2 ? amplitude * (1 + DETAIL_OCTAVE2_WEIGHT) : amplitude;
    this.u.emptySpaceSkip.value = p.emptySpaceSkip === 1 && skipSupportsDetail(detailReach) && this.debugField.value < 4.5 ? 1 : 0;
    this.camera.getWorldDirection(this.u.cameraForward.value);
    if (this.smokeLight) {
      const e = this.camera.matrixWorld.elements;
      this.smokeUniforms.rimDirection.value.set(...rimDirection([e[0], e[1], e[2]]));
      this.smokeUniforms.tearPhase.value.set(...tearPhase(time, p.detailScale, p.detailRise, wind ?? [0, 0, 0]));
      this.smokeUniforms.rimColour.value.set(...rimColour(p.lightColor, this.smokeLookParams.rim));
    }
  }

  private computeFields(forceLight = true): void {
    if (this.u.emptySpaceSkip.value === 1) {
      this.renderer.compute(this.occupancyPass);
      this.renderer.compute(this.dilationPass);
    }
    const stride = Math.max(1, Math.round(this.params.lightUpdateStride));
    const shouldComputeLight = forceLight || this.lightDirty || stride <= 1 || this.sheetUniforms.soften.value > 0 || this.lightFrame % stride === 0;
    this.lightFrame += 1;
    if (shouldComputeLight) {
      this.lightDirty = false;
      this.renderer.compute(this.lightPass);
      if (this.smokeLight) this.renderer.compute(this.smokeLight.pass);
    }
  }

  // ---------------------------------------------------------------------------
  // C79 export target (never on the ordinary path)
  // ---------------------------------------------------------------------------

  /**
   * Allocate the square export target and freeze the look and quality used by
   * every image of this export. The interactive loop must be suspended.
   */
  beginExport(size: number): void {
    if (this.disposed) throw new Error('Rendu détruit.');
    this.endExport();
    this.exportTarget = new VolumeExport(size, (volume) => this.hdrBeforeHalo(volume));
    this.exportParams = structuredClone(this.params);
  }

  /** Look and quality of the running export (a frozen copy), or null. */
  get exportSettings(): Readonly<FlameRenderParams> | null { return this.exportParams; }

  /**
   * One exported image: the volume alone, EXPORT_JITTERS jittered marches of
   * the same field averaged in linear HDR, the shared HDR sum, then the halo.
   * No scene colour (floor, logs, decor), no temporal history, no tone mapping; the
   * ordinary jitter counter does not move. Synchronous; one call per display
   * frame (the halo and scene passes run once per renderer frame).
   *
   * The shared camera takes the frozen export view (square, no framing offset)
   * for this call only, so every pass that reads it sees the same view; the
   * user's camera is restored before returning.
   */
  renderExport(time: number, exportView: ExportView): void {
    const target = this.exportTarget, p = this.exportParams;
    if (this.disposed || !target || !p) return;
    const { renderer, camera, scenePass } = this;
    const saved = {
      position: camera.position.clone(), quaternion: camera.quaternion.clone(), up: camera.up.clone(),
      fov: camera.fov, near: camera.near, far: camera.far, aspect: camera.aspect, zoom: camera.zoom,
      viewEnabled: camera.view?.enabled ?? false,
    };
    const state = THREE.RendererUtils.saveRendererState(renderer);
    camera.position.set(...exportView.position);
    camera.up.set(0, 1, 0);
    EXPORT_LOOK.set(...exportView.position).add(EXPORT_FORWARD.set(...exportView.forward));
    camera.lookAt(EXPORT_LOOK);
    camera.fov = exportView.fov;
    camera.near = exportView.near;
    camera.far = exportView.far;
    camera.aspect = 1;
    camera.zoom = 1;
    if (camera.view) camera.view.enabled = false;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    // The depth that clips the rays comes from the scene pass. Without extra
    // radiance it stays empty. With it (C77 embers), the pass keeps the
    // studio's solids so that a log still hides the embers behind it; the
    // march ignores that depth (it still stops at the solid mask), and the
    // scene colour is read by nothing of the export.
    const sceneDepthForExtra = this.marchIgnoresScene;
    if (sceneDepthForExtra) sceneDepthForExtra.value = 1;
    else scenePass.setLayers(EXPORT_LAYERS);
    try {
      this.syncFrame(time, 0, p);
      this.computeFields();
      renderer.setMRT(null);
      renderer.setClearColor(0x000000, 0);
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.outputColorSpace = THREE.ColorManagement.workingColorSpace;
      target.setHalo(p.bloomStrength, p.bloomRadius, p.bloomThreshold);
      target.render(renderer, (index) => {
        this.u.frame.value = index;
        renderer.render(this.volumeScene, camera);
      });
    } finally {
      if (sceneDepthForExtra) sceneDepthForExtra.value = 0;
      else scenePass.setLayers(null as unknown as THREE.Layers);
      THREE.RendererUtils.restoreRendererState(renderer, state);
      camera.position.copy(saved.position);
      camera.quaternion.copy(saved.quaternion);
      camera.up.copy(saved.up);
      camera.fov = saved.fov;
      camera.near = saved.near;
      camera.far = saved.far;
      camera.aspect = saved.aspect;
      camera.zoom = saved.zoom;
      if (camera.view) camera.view.enabled = saved.viewEnabled;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
    }
  }

  /** Explicit readback of the export target, outside the frame loop. */
  async readExport(): Promise<Float32Array> {
    const target = this.exportTarget;
    if (this.disposed || !target) throw new Error('Cible d’export absente.');
    const raw = await this.renderer.readRenderTargetPixelsAsync(target.output, 0, 0, target.size, target.size) as Float32Array;
    // Rows come back padded to 256 bytes (Three r185 returns the padding): pack them.
    return unpadRows(raw, target.size, target.size);
  }

  /**
   * Idempotent. The next ordinary image starts a new temporal history. `dropRequest`: the device
   * was lost during the export, so the detail noise source asked for meanwhile is forgotten and
   * nothing is built for it; a cancelled export keeps its request.
   */
  endExport(dropRequest = false): void {
    if (!this.exportTarget) return;
    if (dropRequest) { this.detailLatticeAsked = this.detailLattice; this.detailFlowAsked = this.detailFlow; this.smokeLookAsked = this.smokeLook; this.flameSheetsAsked = this.flameSheets; }
    this.exportTarget.dispose();
    this.exportTarget = null;
    this.exportParams = null;
    // C77×C79: the passes read by the extra radiance get their ordinary size back now.
    for (const entry of this.exportSized) if (entry.ordinary) entry.setSize(...entry.ordinary);
    if (this.lightPassStale && !this.disposed) {
      this.lightPassStale = false;
      this.lightPass.dispose?.();
      this.lightPass = this.buildLightPass();
    }
    this.temporalPass.resetHistory();
    // C125: the export ran its own steps: the first ordinary image lights the decor from them.
    this.decorLightDirty = true;
    // C127: the source of the detail noise asked for during the export, if any, takes effect now.
    this.applyDetailLattice();
    // C167: likewise for the flowmap detail.
    this.applyDetailFlow();
    // C178: likewise for the sculpted smoke.
    if (this.smokeLookAsked !== this.smokeLook) this.applySmokeLook();
    // C188: likewise for the luminous sheets.
    this.applyFlameSheets();
  }

  dispose(): void {
    if (this.disposed) return;
    this.lightPassStale = false;
    // Released just after: no ordinary size to give back to these passes.
    for (const entry of this.exportSized) entry.ordinary = null;
    // No material is built for a renderer that is being released: a request made during an export is dropped.
    this.detailLatticeAsked = this.detailLattice;
    this.smokeLookAsked = this.smokeLook;
    this.endExport();
    this.disposed = true;
    this.volumeScene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.marchMaterials.volume.dispose();
    this.releaseDetailLattice();
    this.releaseSmokeMaterial();
    this.smokeLight?.pass.dispose?.();
    this.smokeLight?.texture.dispose();
    this.smokeLight = null;
    this.bloomPass.dispose?.();
    this.temporalPass.dispose();
    this.volumePass.dispose?.();
    this.scenePass.dispose();
    this.pipeline.dispose?.();
    this.lightPass.dispose?.();
    this.occupancyPass.dispose?.();
    this.dilationPass.dispose?.();
    this.occupancyRaw.dispose();
    this.occupancy.dispose();
    this.lightVolume.dispose();
    this.decorLight.dispose();
    this.heatHaze?.dispose();
    this.lens?.dispose();
    this.blackbodyLut.dispose();
  }

  // ---------------------------------------------------------------------------

  /**
   * C79: the linear HDR sum the halo reads, as (radiance, opacity). The only
   * place it is written: the ordinary image and the export both call it, so
   * whatever joins the resolved volume here reaches the exported sheet too.
   */
  private hdrBeforeHalo(volume: Node): Node {
    const extra = this.extraRadiance, filmed = this.filmFire(volume);
    return extra ? vec4(filmed.rgb.add(extra), filmed.a) : filmed;
  }

  /** C210 (mirror: flameSheets.ts filmFire): the fire as a camera sees it. Contrast 0: the volume itself. */
  private filmFire(volume: Node): Node {
    const film = this.sheetUniforms;
    return Fn(() => {
      const fire: Node = vec4(volume).toVar();
      If(film.contrast.greaterThan(0), () => {
        const peak: Node = max(max(fire.r, fire.g), max(fire.b, 1e-6)).toVar(), grey: Node = min(min(fire.r, fire.g), fire.b).toVar();
        const flame: Node = float(1).sub(grey.div(peak)).toVar();
        const gain = pow(peak.mul(flame).div(film.pivot), film.contrast).clamp(FILM_GAIN[0], FILM_GAIN[1]);
        const kept = grey.mul(film.blue.sub(1).mul(flame).mul(flame).add(1));
        fire.assign(vec4(fire.rgb.sub(grey).mul(gain).add(kept), fire.a));
      });
      return fire;
    })();
  }

  /**
   * C126: the composition with the heat haze (mirror: hazeLookup). The scene and
   * the resolved volume (with any extra radiance) are read at one displaced
   * lookup per pixel; the halo, already blurred, is added undisplaced. The
   * lookup is bounded, fades toward the borders of the image, and is refused
   * where the surface under the pixel, or under the displaced lookup, stands in
   * front of the haze: nothing in front of the fire moves or bleeds behind it.
   */
  private throughHaze(layers: (at: Node) => Node, haze: HeatHazeField): Node {
    const depth = (this.scenePass as Node).getTextureNode('depth');
    // Explicit coordinates everywhere here: these reads must not follow the displaced lookup.
    // The planes are the scene camera's (hazeClip): this graph runs under the quad camera of the pipeline.
    const sceneDepth = (uv: Node): Node => perspectiveDepthToViewZ(depth.sample(uv), this.hazeClip.x, this.hazeClip.y).negate();
    return Fn(() => {
      const field = haze.pass.getTextureNode().sample(screenUV).toVar();
      const k = this.hazeGain.mul(-HAZE_AIR_REFRACTIVITY);
      const projection = this.hazeProjection;
      const raw = vec2(field.r.mul(k).mul(projection.x).mul(0.5), field.g.mul(k).mul(projection.y).mul(-0.5));
      // Bounded in shares of the image height: the horizontal uv is `aspect` times shorter.
      const reach = length(vec2(raw.x.mul(projection.y.div(projection.x)), raw.y));
      const bound = min(float(1), float(HAZE_MAX_OFFSET).div(reach.max(1e-9)));
      const border = min(min(screenUV.x, float(1).sub(screenUV.x)), min(screenUV.y, float(1).sub(screenUV.y)));
      const offset = raw.mul(bound).mul(smoothstep(0, HAZE_EDGE_BAND, border)).toVar();
      const hazeDepth = field.b.div(field.a.max(HAZE_WEIGHT_EPSILON));
      const guard = (sceneAt: Node): Node => sceneAt.sub(hazeDepth).div(haze.contact).add(1).clamp(0, 1);
      const own = guard(sceneDepth(screenUV)).toVar();
      const landed = own.mul(guard(sceneDepth(screenUV.add(offset.mul(own)))));
      const lookup: Node = screenUV.add(offset.mul(landed)).toVar();
      return replaceDefaultUV((() => lookup) as Node, layers(lookup));
    })();
  }

  /**
   * C77×C79: a pass sizes itself on the drawing buffer at each render. While
   * an export target exists, it takes the square size of the image instead:
   * read at that size, a distant ember of 1 to 2 px no longer falls between
   * two samples. Outside an export the size asked for is passed through and
   * remembered; endExport() gives it back. Only with extra radiance.
   */
  private sizeWithExport(pass: THREE.PassNode): void {
    if (this.exportSized.some((entry) => entry.pass === pass)) return;
    const setSize = pass.setSize.bind(pass);
    const entry: (typeof this.exportSized)[number] = { pass, setSize, ordinary: null };
    pass.setSize = (width: number, height: number) => {
      const side = this.exportTarget?.size;
      if (side === undefined) {
        entry.ordinary = [width, height];
        setSize(width, height);
      } else setSize(side, side);
    };
    this.exportSized.push(entry);
  }

  private applyBloom(): void {
    if (!this.bloomPass) return;
    this.bloomPass.strength.value = this.params.bloomStrength;
    this.bloomPass.radius.value = this.params.bloomRadius;
    this.bloomPass.threshold.value = this.params.bloomThreshold;
  }

  /** Box exit distance from p along direction d (d may have zero components). */
  private exitDistance(origin: Node, direction: Node): Node {
    const inv = vec3(1).div(select(direction.abs().lessThan(vec3(1e-6)) as Node, vec3(1e-6), direction));
    const t0 = this.u.boxMin.sub(origin).mul(inv);
    const t1 = this.u.boxMin.add(this.u.boxSize).sub(origin).mul(inv);
    const tMax: Node = max(t0, t1);
    return min(tMax.x, min(tMax.y, tMax.z)).max(0);
  }

  /**
   * C75 fade of the visual density toward the open faces, at a box coordinate.
   * A face fades when the solver opens it and its boundary cell is not solid
   * (one extra solid-mask read, only inside the band). The floor never fades.
   * Mirror: edgeFadeFactor. Callers test the `edgeFade` switch first.
   */
  private edgeFadeAt(uvw: Node): Node {
    const solver = this.solver, dims = solver.grid.dims;
    const fade = float(1).toVar();
    const face = (distance: Node, reach: Node, open: Node, boundaryUvw: Node) => {
      If(open.greaterThan(0.5).and(distance.lessThan(reach)), () => {
        const solid = texture3D(solver.solidMask, boundaryUvw, 0).r.clamp(0, 1);
        fade.mulAssign(mix(smoothstep(0, reach, distance), float(1), solid));
      });
    };
    const side = this.u.edgeFadeCells, { topOpen, sidesOpen } = solver.uniforms;
    const top = float(1).sub(uvw.y).mul(dims[1]);
    const x0 = uvw.x.mul(dims[0]), x1 = float(1).sub(uvw.x).mul(dims[0]);
    const z0 = uvw.z.mul(dims[2]), z1 = float(1).sub(uvw.z).mul(dims[2]);
    // Most samples are far from every face: one test skips the five bands.
    If(min(top.div(EDGE_FADE_TOP_SCALE), min(min(x0, x1), min(z0, z1))).lessThan(side), () => {
      face(top, side.mul(EDGE_FADE_TOP_SCALE), topOpen, vec3(uvw.x, 1 - 0.5 / dims[1], uvw.z));
      face(x0, side, sidesOpen, vec3(0.5 / dims[0], uvw.y, uvw.z));
      face(x1, side, sidesOpen, vec3(1 - 0.5 / dims[0], uvw.y, uvw.z));
      face(z0, side, sidesOpen, vec3(uvw.x, uvw.y, 0.5 / dims[2]));
      face(z1, side, sidesOpen, vec3(uvw.x, uvw.y, 1 - 0.5 / dims[2]));
    });
    return fade;
  }

  private buildLightPass(): Node {
    const dims = this.lightDims;
    const solver = this.solver;
    const steps = this.params.lightSteps;
    const fine = solver.grid.dims;
    return Fn(() => {
      const index = instanceIndex;
      const c = ivec3(int(index.mod(dims[0])), int(index.div(dims[0]).mod(dims[1])), int(index.div(dims[0] * dims[1])));
      const uvw = vec3(c).add(0.5).div(vec3(dims[0], dims[1], dims[2]));
      const origin = this.u.boxMin.add(uvw.mul(this.u.boxSize));
      const direction = this.u.lightDirection;
      const distance = this.exitDistance(origin, direction);
      const ds = distance.div(steps);
      const depth = float(0).toVar();
      for (let i = 0; i < steps; i += 1) {
        const position = origin.add(direction.mul(ds.mul(i + 0.5)));
        const sampleUvw = position.sub(this.u.boxMin).div(this.u.boxSize);
        const soot = texture3D(solver.scalars, sampleUvw, 0).z.toVar();
        const solid = texture3D(solver.solidMask, sampleUvw, 0).r;
        // C75: the shadow sees the same faded density as the raymarch (solids are not faded).
        If(this.u.edgeFade.greaterThan(0.5), () => { soot.mulAssign(this.edgeFadeAt(sampleUvw)); });
        depth.addAssign(soot.mul(this.u.sootExtinction).add(solid.mul(60)).mul(ds));
      }
      // C75 fire glow (mirror: fireGlowGather): weighted mean of the emission over a
      // fixed symmetric neighbourhood. No history; skipped entirely when the gain is 0.
      const glow = float(0).toVar();
      // Only voxels whose filtered texel can serve smoke pay for the gather (mirror: fireGlowNeeded).
      const nearSoot = float(0).toVar();
      If(this.u.fireGlow.greaterThan(0).or(this.u.pyroGlow.greaterThan(0)), () => {
        for (const offset of FIRE_GLOW_RECEIVER_OFFSETS) {
          nearSoot.assign(max(nearSoot, texture3D(solver.scalars, uvw.add(vec3(offset[0] / fine[0], offset[1] / fine[1], offset[2] / fine[2])), 0).z));
        }
      });
      If(nearSoot.mul(solver.grid.cellSize).mul(this.u.sootExtinction).greaterThan(FIRE_GLOW_RECEIVER_FLOOR), () => {
        const u = this.u;
        const fineDims = vec3(fine[0], fine[1], fine[2]);
        const receiver = uvw.mul(fineDims);
        const ownBlock = floor(receiver.div(FIRE_GLOW_BLOCK));
        for (const tap of FIRE_GLOW_TAPS) {
          const visibility = float(1).toVar();
          const direction = vec3(...tap.direction).mul(u.fireGlowRadius);
          let previous = 0;
          for (const fraction of tap.fractions) {
            const at = (f: number) => uvw.add(vec3(tap.direction[0] * f / fine[0], tap.direction[1] * f / fine[1], tap.direction[2] * f / fine[2]).mul(u.fireGlowRadius));
            // Path occlusion (mirror: fireGlowGather): blocks of the light volume read less than one
            // block apart, so no one-cell wall is stepped over; the receiver's own block is not read.
            // A read past the box reads the clamped edge; the sample there is outside and counts zero.
            const span = fraction - previous, start = previous;
            const reads = int(floor(u.fireGlowRadius.mul(span / FIRE_GLOW_BLOCK))).add(1);
            Loop({ start: int(1), end: reads, type: 'int', condition: '<=' }, ({ i }: { i: Node }) => {
              const block = floor(receiver.add(direction.mul(float(i).div(float(reads)).mul(span).add(start))).div(FIRE_GLOW_BLOCK));
              const meanSolid = texture3D(solver.solidMask, block.add(0.5).mul(FIRE_GLOW_BLOCK).div(fineDims), 0).r;
              const away = dot(block.sub(ownBlock).abs(), vec3(1)).greaterThan(0.5);
              visibility.mulAssign(select(away, float(1).sub(meanSolid.mul(FIRE_GLOW_BLOCK ** 3).clamp(0, 1)), float(1)));
            });
            const position: Node = at(fraction);
            const inside = min(position.x, min(position.y, position.z)).greaterThanEqual(0)
              .and(max(position.x, max(position.y, position.z)).lessThanEqual(1));
            const s = texture3D(solver.scalars, position, 0);
            const emission = u.exposure.mul(pow(s.y.sub(u.heatFloor).max(0), u.emissionGamma))
              .mul(u.sootExtinction.mul(s.z.max(0)).mul(float(1).sub(u.smokeAlbedo)).add(u.gasGlow));
            glow.addAssign(select(inside, emission.mul(visibility).mul(tap.weight), float(0)));
            previous = fraction;
          }
        }
      });
      // C76 low pass (mirror: sharpenBlockMean): at the voxel centre, the shared corner of its
      // 2³ fine cells, one trilinear read is their mean. Skipped when the gain is 0 (B, A unread).
      const low = vec2(0, 0).toVar();
      const soft = this.sheetUniforms.soften;
      If(this.u.sharpen.greaterThan(0), () => { low.assign(texture3D(solver.scalars, uvw, 0).yz); });
      // C243 (mirror: flameSheets.ts softReads): what a film keeps of the fire, over the streak of the shutter.
      If(soft.greaterThan(0), () => {
        const cells = texture3D(solver.velocity, uvw, 0).xyz.mul(FILM_SHUTTER / solver.grid.cellSize).toVar();
        cells.mulAssign(min(float(1), float(SOFT_REACH).sub(soft).max(0).div(length(cells).mul(0.5).max(1e-6))));
        const sum = vec2(0, 0).toVar();
        for (const tap of SOFT_TAPS) sum.addAssign(texture3D(solver.scalars, uvw.add(cells.mul(tap.along).add(vec3(...tap.corner).mul(soft)).div(vec3(fine[0], fine[1], fine[2]))), 0).yz);
        low.assign(sum.div(SOFT_TAPS.length));
      });
      textureStore(this.lightVolume, c, vec4(exp(depth.negate()), glow.min(FIRE_GLOW_MAX), low.x, low.y)).toWriteOnly();
    })().compute(dims[0] * dims[1] * dims[2]).setName('core/light-volume');
  }

  /**
   * C178: light of the smoke look at the resolution of the light volume (mirror: smokeLook.ts).
   * R: transmittance toward the rim light; G: mean transmittance of five short paths toward the
   * sky. RGBA8: both are shares in [0, 1], and the format is a core storage format.
   */
  private buildSmokeLight(): { texture: THREE.Storage3DTexture; pass: Node } {
    const dims = this.lightDims, solver = this.solver, s = this.smokeUniforms;
    const target = new THREE.Storage3DTexture(...dims);
    target.name = 'core/smoke-light';
    target.format = THREE.RGBAFormat;
    target.type = THREE.UnsignedByteType;
    target.minFilter = target.magFilter = THREE.LinearFilter;
    target.wrapS = target.wrapT = target.wrapR = THREE.ClampToEdgeWrapping;
    const pass = Fn(() => {
      const index = instanceIndex;
      const c = ivec3(int(index.mod(dims[0])), int(index.div(dims[0]).mod(dims[1])), int(index.div(dims[0] * dims[1])));
      const origin = this.u.boxMin.add(vec3(c).add(0.5).div(vec3(dims[0], dims[1], dims[2])).mul(this.u.boxSize));
      // Extinction per metre at a world position, faded like the raymarch; nothing outside the box.
      const extinction = (position: Node): Node => {
        const uvw: Node = position.sub(this.u.boxMin).div(this.u.boxSize).toVar();
        const inside = min(uvw.x, min(uvw.y, uvw.z)).greaterThanEqual(0).and(max(uvw.x, max(uvw.y, uvw.z)).lessThanEqual(1));
        const soot = texture3D(solver.scalars, uvw, 0).z.max(0).toVar();
        If(this.u.edgeFade.greaterThan(0.5), () => { soot.mulAssign(this.edgeFadeAt(uvw)); });
        return select(inside, soot.mul(this.u.sootExtinction).add(texture3D(solver.solidMask, uvw, 0).r.mul(SMOKE_SOLID_EXTINCTION)), float(0));
      };
      const ds = this.exitDistance(origin, s.rimDirection).div(RIM_STEPS);
      const depth = float(0).toVar();
      for (let i = 0; i < RIM_STEPS; i += 1) depth.addAssign(extinction(origin.add(s.rimDirection.mul(ds.mul(i + 0.5)))).mul(ds));
      const reach = this.u.boxSize.y.mul(OPENNESS_REACH);
      const open = float(0).toVar();
      for (const path of OPENNESS_PATHS) {
        const along = float(0).toVar();
        for (const sample of OPENNESS_SAMPLES) along.addAssign(extinction(origin.add(vec3(...path.direction).mul(reach.mul(sample.at)))).mul(reach.mul(sample.span)));
        open.addAssign(exp(along.negate()).mul(path.weight));
      }
      textureStore(target, c, vec4(exp(depth.negate()), open, 0, 1)).toWriteOnly();
    })().compute(dims[0] * dims[1] * dims[2]).setName('core/smoke-light');
    return { texture: target, pass };
  }

  /** Max over 4³ fine cells; one output storage texture, sampled inputs.
   * The solid mask participates to preserve the ray's obstacle early exit. */
  private buildOccupancyPass(): Node {
    const d = this.coarseDims, fine = this.solver.grid.dims;
    return Fn(() => {
      const i = instanceIndex;
      const c: Node = ivec3(int(i.mod(d[0])), int(i.div(d[0]).mod(d[1])), int(i.div(d[0] * d[1])));
      const occupied = float(0).toVar();
      // C76: a sharpened sample never exceeds fine · (1 + SHARPEN_MAX_BOOST); judge the block with
      // that margin so the skip stays conservative (mirror: sharpenOccupancyScale). 1 at gain 0.
      const boost = select(this.u.sharpen.greaterThan(0), float(1 + SHARPEN_MAX_BOOST), float(1));
      Loop({ start: int(0), end: int(64), type: 'int', condition: '<' }, ({ i: tap }: { i: Node }) => {
        const offset = ivec3(tap.mod(4), tap.div(4).mod(4), tap.div(16));
        const coord = c.mul(OCCUPANCY_BLOCK).add(offset).min(ivec3(fine[0] - 1, fine[1] - 1, fine[2] - 1));
        const s: Node = texture3D(this.solver.scalars).load(coord).level(float(0));
        const solid = texture3D(this.solver.solidMask).load(coord).level(float(0)).r;
        const visible = s.z.max(0).mul(boost).mul(this.u.sootExtinction).mul(this.solver.grid.cellSize).greaterThan(SOOT_VISIBILITY_EPSILON)
          .or(s.y.mul(boost).greaterThan(this.u.heatFloor))
          .or(s.w.max(0).mul(this.u.blueStrength).greaterThan(BLUE_VISIBILITY_EPSILON))
          .or(solid.greaterThan(0));
        occupied.assign(max(occupied, select(visible, float(1), float(0))));
      });
      textureStore(this.occupancyRaw, c, vec4(occupied, 0, 0, 0)).toWriteOnly();
    })().compute(d[0] * d[1] * d[2]).setName('core/occupancy-reduce');
  }

  /** One coarse-cell halo covers trilinear support + detail displacement. */
  private buildDilationPass(): Node {
    const d = this.coarseDims;
    return Fn(() => {
      const i = instanceIndex;
      const c: Node = ivec3(int(i.mod(d[0])), int(i.div(d[0]).mod(d[1])), int(i.div(d[0] * d[1])));
      const occupied = float(0).toVar();
      for (let z = -1; z <= 1; z++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
        const coord = c.add(ivec3(x, y, z)).clamp(ivec3(0), ivec3(d[0] - 1, d[1] - 1, d[2] - 1));
        occupied.assign(max(occupied, texture3D(this.occupancyRaw).load(coord).level(float(0)).r));
      }
      textureStore(this.occupancy, c, vec4(occupied, 0, 0, 0)).toWriteOnly();
    })().compute(d[0] * d[1] * d[2]).setName('core/occupancy-dilate');
  }

  private usesStableDetailPhase(lattice: boolean): boolean {
    return this.stableDetailPhase === 'all' || (lattice && this.stableDetailPhase === 'lattice');
  }

  /** `lattice` (C127): the detail noise read in its lattices instead of the 64³ volume; nothing else differs.
   * `smokeLight` (C178): the sculpted smoke, read in that volume; without it the shader is the one of before. */
  private buildMaterial(lattice: boolean, smokeLight: THREE.Storage3DTexture | null = null): THREE.MeshBasicNodeMaterial {
    const solver = this.solver;
    const u = this.u;
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: false });
    material.name = smokeLight ? 'core/flame-volume-smoke' : lattice ? 'core/flame-volume-lattice' : 'core/flame-volume';
    material.blending = THREE.CustomBlending;
    material.blendEquation = THREE.AddEquation;
    material.blendSrc = THREE.OneFactor;
    material.blendDst = THREE.OneMinusSrcAlphaFactor;
    material.blendEquationAlpha = THREE.AddEquation;
    material.blendSrcAlpha = THREE.OneFactor;
    material.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;

    const kelvinRange = BLACKBODY_TEMPERATURE_MAX_K - BLACKBODY_TEMPERATURE_MIN_K;
    material.fragmentNode = Fn(() => {
      const origin = cameraPosition;
      const direction = positionWorld.sub(cameraPosition).normalize();
      const inv = vec3(1).div(select(direction.abs().lessThan(vec3(1e-6)) as Node, vec3(1e-6), direction));
      const t0 = u.boxMin.sub(origin).mul(inv);
      const t1 = u.boxMin.add(u.boxSize).sub(origin).mul(inv);
      const near: Node = min(t0, t1);
      const far: Node = max(t0, t1);
      const tNear = max(near.x, max(near.y, near.z)).max(0);
      const tBox = min(far.x, min(far.y, far.z));
      // Clip by the opaque scene: view z → distance along this ray.
      const viewZ = this.sceneViewZ;
      const tScene = viewZ.negate().div(max(dot(direction, u.cameraForward), 1e-4));
      const clipped = min(tBox, tScene);
      // C77×C79: in an export with embers, the scene depth is theirs alone.
      const ignores = this.marchIgnoresScene;
      const tFar = ignores ? select(ignores.greaterThan(0.5), tBox, clipped) : clipped;
      const steps = u.raySteps;
      const ds = tFar.sub(tNear).max(0).div(float(steps));
      const jitter = fract(interleavedGradientNoise(screenCoordinate.xy.add(vec2(float(u.frame).mul(5.588238), float(u.frame).mul(3.1416)))));
      const t = tNear.add(ds.mul(jitter)).toVar();
      const radiance = vec3(0).toVar();
      const transmittance = float(1).toVar();
      const previousHeat = float(0).toVar();
      const cosTheta = dot(direction, u.lightDirection);
      const g = u.anisotropy;
      const phase = float(1).sub(g.mul(g)).div(pow(float(1).add(g.mul(g)).sub(g.mul(2).mul(cosTheta)), 1.5).mul(4 * Math.PI));
      const gBack = g.mul(MULTI_SCATTER_BACK_FACTOR);
      const backPhase = float(1).sub(gBack.mul(gBack)).div(pow(float(1).add(gBack.mul(gBack)).sub(gBack.mul(2).mul(cosTheta)), 1.5).mul(4 * Math.PI));
      const dualPhase = mix(phase, backPhase, MULTI_SCATTER_BACK_WEIGHT);
      const cellUvw = vec3(solver.grid.cellSize).div(u.boxSize);
      // C178: phase of the rim light, constant along the ray.
      const smoke = this.smokeUniforms;
      const rimPhase: Node = smokeLight && float((1 - RIM_ANISOTROPY ** 2) / (4 * Math.PI))
        .div(pow(float(1 + RIM_ANISOTROPY ** 2).sub(dot(direction, smoke.rimDirection).mul(2 * RIM_ANISOTROPY)), 1.5)).toVar();

      const shadeStep = () => {
        const position = origin.add(direction.mul(t));
        const uvw = position.sub(u.boxMin).div(u.boxSize);
        const warped = uvw.toVar();
        const detailX = smokeLight ? float(0).toVar() : null;
        If(u.detailOctaves.greaterThan(0.5), () => {
          // C127: the lattice material reads the same noise in its lattices, a few kilobytes that stay
          // in the texture cache; the other keeps the reads of before in the 64³ volume (the recipes' image).
          const read = (coordinate: Node): Node => (lattice ? latticeDetailNode(this.detailLattices!, coordinate) : texture3D(solver.noise, coordinate, 0).xyz.sub(0.5));
          const detail = vec3(0).toVar();
          If(u.detailFlow.greaterThan(0.5), () => {
            // C167 (mirror: detailFlow.ts): two phases of the first octave carried back along the bounded
            // local velocity; the second octave, the finest, is read once at the ordinary rising coordinate
            // (3 noise reads instead of 4 when two octaves are on).
            const v = texture3D(solver.velocity, uvw, 0).xyz;
            const flowV = v.mul(min(float(1), float(DETAIL_FLOW_MAX_SPEED).div(length(v).max(1e-6))));
            const phaseRead = (age: Node, offset: Node): Node => read(position.sub(flowV.mul(age)).mul(u.detailScale).add(offset));
            const first = phaseRead(u.flowAges.x, u.flowOffset0);
            const second = phaseRead(u.flowAges.y, u.flowOffset1);
            const w0 = u.flowBlend.x;
            // Bound as a vec3 node: WGSL has no clamp(vec3, vec3, f32), and TSL keeps a scalar select scalar.
            const reach = vec3(0.5).toVar();
            detail.assign(first.mul(w0).add(second.mul(float(1).sub(w0))).mul(u.flowBlend.y).clamp(reach.negate(), reach));
            If(u.detailOctaves.greaterThan(1.5), () => {
              const stable = this.usesStableDetailPhase(lattice);
              const spatial = position.mul(u.detailScale);
              let hiCoord: Node;
              if (stable) hiCoord = spatial.mul(DETAIL_OCTAVE2_FREQ).add(u.phaseHigh);
              else {
                const rising = spatial.add(vec3(0, u.time.mul(u.detailRise).mul(u.detailScale).negate(), 0)).toVar();
                If(dot(u.detailWind, u.detailWind).greaterThan(0), () => {
                  rising.subAssign(u.detailWind.mul(u.time).mul(u.detailScale));
                });
                hiCoord = rising.mul(DETAIL_OCTAVE2_FREQ).add(vec3(...DETAIL_OCTAVE2_OFFSET));
              }
              detail.addAssign(read(hiCoord).mul(DETAIL_OCTAVE2_WEIGHT));
            });
          }).Else(() => {
            const stable = this.usesStableDetailPhase(lattice);
            const spatial = position.mul(u.detailScale);
            const detailCoord = stable ? spatial.add(u.phaseLow) :
              spatial.add(vec3(0, u.time.mul(u.detailRise).mul(u.detailScale).negate(), 0)).toVar();
            if (!stable) {
              If(dot(u.detailWind, u.detailWind).greaterThan(0), () => {
                detailCoord.subAssign(u.detailWind.mul(u.time).mul(u.detailScale));
              });
            }
            detail.assign(read(detailCoord));
            If(u.detailOctaves.greaterThan(1.5), () => {
              const hiCoord = stable ? spatial.mul(DETAIL_OCTAVE2_FREQ).add(u.phaseHigh) :
                detailCoord.mul(DETAIL_OCTAVE2_FREQ).add(vec3(...DETAIL_OCTAVE2_OFFSET));
              detail.addAssign(read(hiCoord).mul(DETAIL_OCTAVE2_WEIGHT));
            });
          });
          warped.assign(uvw.add(detail.mul(cellUvw).mul(u.detailAmplitude)));
          if (detailX) detailX.assign(detail.x);
        });
        const s = texture3D(solver.scalars, warped, 0);
        const heat = s.y.toVar();
        const soot = s.z.max(0).toVar();
        // C76 sub-voxel sharpening (mirror: sharpenScalar), low pass read at the same displaced
        // coordinate: x + clamp(gain · (x − low), −x, SHARPEN_MAX_BOOST · x). Gain 0: untouched.
        If(u.sharpen.greaterThan(0), () => {
          const low = texture3D(this.lightVolume, warped, 0);
          const sharpen = (fine: Node, blurred: Node) => {
            const x = fine.max(0);
            return x.add(u.sharpen.mul(x.sub(blurred.max(0))).clamp(x.negate(), x.mul(SHARPEN_MAX_BOOST)));
          };
          heat.assign(sharpen(heat, low.b));
          soot.assign(sharpen(soot, low.a));
        });
        // C243: the heat of the skins as a film keeps it, without the wrinkles no lens resolves.
        If(this.sheetUniforms.soften.greaterThan(0), () => {
          const kept = texture3D(this.lightVolume, warped, 0);
          heat.assign(mix(heat, kept.b, this.sheetUniforms.soften));
          soot.assign(mix(soot, kept.a, this.sheetUniforms.soften));
        });
        // C178/C189 T1 (mirror: smokeCoolness, tearFactor): read tear noise only inside cool visible smoke.
        const coolness: Node = smokeLight && float(1).sub(smoothstep(u.heatFloor.mul(0.5), u.heatFloor.add(0.35), heat)).toVar();
        if (smokeLight) {
          If(soot.greaterThan(0).and(coolness.greaterThan(0)).and(smoke.tears.greaterThan(0)).and(u.detailOctaves.greaterThan(0.5)), () => {
            const readTear = (coordinate: Node): Node => (lattice ? latticeDetailNode(this.detailLattices!, coordinate) : texture3D(solver.noise, coordinate, 0).xyz.sub(0.5));
            const tear = readTear(position.mul(vec3(...TEAR_FREQUENCY).mul(u.detailScale)).add(smoke.tearPhase)).y.add(detailX!.mul(TEAR_FINE));
            const thin = exp(u.sootExtinction.mul(soot).mul(solver.grid.cellSize * TEAR_CELLS).negate());
            soot.mulAssign(float(1).sub(smoke.tears.mul(thin).mul(coolness).mul(smoothstep(TEAR_NOISE[0], TEAR_NOISE[1], tear))));
          });
        }
        // C221 (mirror: flameShading.ts): billowing pyroclastic smoke factor and conservative edge carving.
        const pyroBillow = float(0.5).toVar();
        const pyroInSmoke = float(0).toVar();
        If(u.pyroGlow.greaterThan(0), () => {
          pyroInSmoke.assign(float(1).sub(smoothstep(u.heatFloor.mul(PYRO_HOT_BAND[0]), u.heatFloor.add(PYRO_HOT_BAND[1]), heat)));
          If(soot.greaterThan(0.02).and(pyroInSmoke.greaterThan(0.01)), () => {
            const stable = this.usesStableDetailPhase(lattice);
            const spatialPyro = position.mul(u.detailScale.mul(PYRO_BILLOW_SCALE));
            const pyroCoord = stable ? spatialPyro.add(u.phasePyro) :
              spatialPyro.add(vec3(0, u.time.mul(u.detailRise).mul(u.detailScale).mul(-PYRO_BILLOW_SCALE), 0)).toVar();
            if (!stable) {
              If(dot(u.detailWind, u.detailWind).greaterThan(0), () => {
                pyroCoord.subAssign(u.detailWind.mul(u.time).mul(u.detailScale).mul(PYRO_BILLOW_SCALE));
              });
            }
            const readPyro = (coordinate: Node): Node => (lattice ? latticeDetailNode(this.detailLattices!, coordinate) : texture3D(solver.noise, coordinate, 0).xyz.sub(0.5));
            const n = readPyro(pyroCoord);
            pyroBillow.assign(float(0.5).add(n.x.mul(0.9)).add(n.y.mul(0.45)).clamp(0, 1));
            const thin = exp(u.sootExtinction.mul(soot).mul(solver.grid.cellSize * PYRO_CARVE_CELLS).negate());
            soot.mulAssign(float(1).sub(u.pyroGlow.min(1).mul(PYRO_BILLOW_CARVE).mul(pyroInSmoke).mul(float(1).sub(pyroBillow)).mul(thin)));
          });
        });
        const reaction = s.w.max(0);
        // Inside an obstacle: stop marching; the opaque prop behind is shaded by the scene pass.
        If(texture3D(solver.solidMask, uvw, 0).r.greaterThan(0.5), () => {
          Break();
        });

        const lut = u.kelvinBase.add(heat.max(0).mul(u.kelvinPerHeat)).sub(BLACKBODY_TEMPERATURE_MIN_K).div(kelvinRange).clamp(0, 1);
        // Chemical powders tint the hot gas toward their flame colour (0 leaves the blackbody).
        const chroma = mix(texture(this.blackbodyLut, vec2(lut, 0.5)).rgb, this.powderColor,
          this.powderAmount.mul(smoothstep(u.heatFloor, u.heatFloor.add(0.3), heat)));
        const sigmaT = u.sootExtinction.mul(soot).toVar();
        const radianceB = u.exposure.mul(this.flashGain.add(1)).mul(pow(heat.sub(u.heatFloor).max(0), u.emissionGamma));
        const intensity = radianceB.mul(sigmaT.mul(float(1).sub(u.smokeAlbedo)).add(u.gasGlow)).toVar();
        // C188 (mirror: flameSheets.ts): the skin where the burnt gas meets the air, averaged exactly over
        // the step from the heat of the sample before. Off: one uniform read, the emission of before.
        const layer = vec3(0).toVar();
        const sheet = this.sheetUniforms;
        If(sheet.strength.greaterThan(0), () => {
          const a = previousHeat.sub(sheet.heat).div(sheet.width).toVar(), b = heat.sub(sheet.heat).div(sheet.width).toVar();
          const erf = (x: Node) => {
            const m = x.abs(), d = m.mul(m.mul(m.mul(m.mul(ERF[3]).add(ERF[2])).add(ERF[1])).add(ERF[0])).add(1);
            const d2 = d.mul(d);
            return x.sign().mul(float(1).sub(float(1).div(d2.mul(d2))));
          };
          const across = b.sub(a).toVar(), middle = a.add(b).mul(0.5);
          const flat = across.abs().lessThan(SHEET_FLAT);
          const mean = select(flat, exp(middle.mul(middle).negate()), erf(b).sub(erf(a)).mul(Math.sqrt(Math.PI) / 2).div(select(flat, float(1), across)));
          const shine = mean.mul(soot.div(soot.add(sheet.soot).max(1e-4))).mul(exp(s.x.max(0).mul(sheet.fuel).negate()));
          // The skin has the colour of its own heat, not the one of a sample that fell in the cold air.
          const skinLut = u.kelvinBase.add(max(sheet.heat, heat).mul(u.kelvinPerHeat)).sub(BLACKBODY_TEMPERATURE_MIN_K).div(kelvinRange).clamp(0, 1);
          const skin = mix(texture(this.blackbodyLut, vec2(skinLut, 0.5)).rgb, this.powderColor, this.powderAmount);
          layer.assign(skin.mul(u.exposure.mul(this.flashGain.add(1)).mul(sheet.strength).mul(shine)));
          intensity.mulAssign(sheet.body);
          previousHeat.assign(heat);
        });
        const blue = u.blueColor.mul(u.blueStrength.mul(reaction).mul(float(1).sub(smoothstep(0, u.blueSootCut, soot))));
        const light = texture3D(this.lightVolume, uvw, 0);
        const lightT = light.r;
        const scatterWeight = lightT.mul(phase).toVar();
        If(u.multiScatter.greaterThan(0), () => {
          const octaveT = pow(lightT.max(0), MULTI_SCATTER_OCTAVE_EXP);
          scatterWeight.addAssign(u.multiScatter.mul(MULTI_SCATTER_OCTAVE_GAIN).mul(octaveT).mul(dualPhase));
        });
        If(u.pyroGlow.greaterThan(0), () => {
          const extraMs = u.pyroGlow.mul(PYRO_MULTI_SCATTER_BOOST).min(1).sub(u.multiScatter).max(0);
          If(extraMs.greaterThan(0), () => {
            const octaveT = pow(lightT.max(0), MULTI_SCATTER_OCTAVE_EXP);
            scatterWeight.addAssign(extraMs.mul(MULTI_SCATTER_OCTAVE_GAIN).mul(octaveT).mul(dualPhase));
          });
        });
        // C178 (mirror: scatterAlbedo, skyOpenness): the scattering terms alone change; the emission keeps the recipe's albedo.
        let albedo: Node = u.smokeAlbedo, ambient: Node = u.ambientColor, rim: Node = null;
        if (smokeLight) {
          const clean = mix(u.smokeAlbedo, float(1), smoke.tone.mul(0.6)), sooty = u.smokeAlbedo.mul(float(1).sub(smoke.tone.mul(0.55)));
          albedo = mix(clean, sooty, smoothstep(u.heatFloor.mul(0.05), u.heatFloor, heat)).toVar();
          const own = texture3D(smokeLight, uvw, 0).toVar();
          ambient = u.ambientColor.mul(mix(float(1), own.g, smoke.openness));
          rim = smoke.rimColour.mul(own.r.mul(rimPhase).mul(coolness));
        }
        const incoming = u.lightColor.mul(scatterWeight).add(ambient);
        const scatter = (rim ? incoming.add(rim) : incoming).mul(sigmaT.mul(albedo));
        const source = chroma.mul(intensity).add(layer).add(blue).add(scatter).toVar();
        // C75: fire glow scattered by cool smoke, not by the emitting flame body (mirror: fireGlowSource).
        // Gain 0 leaves the source untouched.
        If(u.fireGlow.greaterThan(0), () => {
          const cool = float(1).sub(smoothstep(u.heatFloor, u.heatFloor.add(FIRE_GLOW_COOL_BAND), heat));
          source.addAssign(u.fireGlowTint.mul(u.fireGlow.mul(light.g).mul(sigmaT).mul(albedo).mul(cool)));
        });
        // C221 (mirror: pyroSmokeSource): internally-lit dense billowing smoke (orange -> crimson-brown).
        If(u.pyroGlow.greaterThan(0), () => {
          const glowPos = light.g.max(0);
          If(glowPos.greaterThan(0).and(soot.greaterThan(0)), () => {
            const multiGlow = pow(glowPos, PYRO_GLOW_EXP);
            const warmth = smoothstep(0.05, PYRO_GLOW_REF, glowPos);
            const deepness = float(1).sub(exp(sigmaT.mul(-PYRO_DEPTH_SCALE)));
            const redden = deepness.mul(0.65).add(float(1).sub(warmth).mul(0.55)).clamp(0, 1);
            const crevice = mix(float(PYRO_CREVICE_RANGE[0]), float(PYRO_CREVICE_RANGE[1]), pyroBillow);
            const tint = mix(vec3(...PYRO_NEAR_TINT), vec3(...PYRO_DEEP_TINT), redden);
            const scale = u.pyroGlow.mul(PYRO_GLOW_GAIN).mul(multiGlow).mul(crevice).mul(pyroInSmoke)
              .mul(float(0.28).add(u.smokeAlbedo.mul(0.72))).mul(sigmaT);
            source.addAssign(tint.mul(scale));
          });
        });
        If(this.debugField.greaterThan(0), () => {
          const mode = this.debugField;
          const k = this.debugScale;
          const refs = this.debugRefs;
          const amount = float(0).toVar();
          const tint = vec3(0).toVar();
          // Cold → warm ramp: blue, green, orange-red.
          const ramp = (x: Node) => mix(mix(vec3(0.08, 0.18, 1), vec3(0.1, 0.85, 0.45), smoothstep(0, 0.5, x)), vec3(1, 0.22, 0.04), smoothstep(0.5, 1, x));
          If(mode.lessThan(1.5), () => {
            amount.assign(s.y.max(0).mul(k));
            tint.assign(ramp(amount.min(1)));
          }).ElseIf(mode.lessThan(2.5), () => {
            amount.assign(s.z.max(0).mul(k));
            tint.assign(vec3(0.7, 0.9, 1));
          }).ElseIf(mode.lessThan(3.5), () => {
            amount.assign(s.x.max(0).mul(k));
            tint.assign(vec3(0.45, 1, 0.3));
          }).ElseIf(mode.lessThan(4.5), () => {
            amount.assign(reaction.mul(k).mul(0.25));
            tint.assign(mix(vec3(1, 0.55, 0.1), vec3(1, 1, 0.75), smoothstep(0, 1, amount)));
          }).ElseIf(mode.lessThan(5.5), () => {
            const speed = length(texture3D(solver.velocity, uvw, 0).xyz).div(refs.x).mul(k);
            amount.assign(smoothstep(0.12, 1, speed).mul(0.6));
            tint.assign(ramp(speed.min(1)));
          }).ElseIf(mode.lessThan(6.5), () => {
            const swirl = texture3D(solver.curlField, uvw, 0).w.div(refs.y).mul(k);
            amount.assign(smoothstep(0.15, 1, swirl).mul(0.6));
            tint.assign(mix(vec3(0.55, 0.25, 1), vec3(1, 0.85, 1), smoothstep(0.5, 1.5, swirl)));
          }).Else(() => {
            const cell = (ivec3(floor(uvw.clamp(0, 0.9999).mul(vec3(...solver.grid.dims))) as Node) as Node);
            const q = texture3D(solver.pressureField).load(cell).level(float(0)).r.div(refs.z).mul(k);
            amount.assign(smoothstep(0.1, 1, q.abs()).mul(0.6));
            tint.assign(select(q.greaterThan(0), vec3(1, 0.35, 0.1), vec3(0.15, 0.6, 1)));
          });
          sigmaT.assign(amount.mul(3));
          source.assign(tint.mul(sigmaT).mul(2));
        });
        // C75: every term is linear in the visual density, so fading σ_t and the source fades the medium.
        If(u.edgeFade.greaterThan(0.5), () => {
          const fade = this.edgeFadeAt(uvw);
          sigmaT.mulAssign(fade);
          source.mulAssign(fade);
        });
        const stepT = exp(sigmaT.mul(ds).negate());
        // ∫ T·S over the step for constant S: S·(1 − e^(−σ·ds))/σ, → S·ds as σ → 0.
        const weight = select(sigmaT.greaterThan(1e-4), float(1).sub(stepT).div(sigmaT), ds);
        radiance.addAssign(source.mul(weight).mul(transmittance));
        transmittance.mulAssign(stepT);
        t.addAssign(ds);
        If(transmittance.lessThan(0.01), () => { Break(); });
      };

      If(u.emptySpaceSkip.lessThan(0.5), () => {
        // Rollback: original loop, sample positions, jitter and early exit.
        Loop({ start: int(0), end: steps, type: 'int', condition: '<' }, shadeStep);
      }).Else(() => {
        const sample = int(0).toVar();
        const coarseSize = OCCUPANCY_BLOCK * solver.grid.cellSize;
        const coarseDirection = direction.div(coarseSize);
        Loop({ start: int(0), end: steps.add(maxCoarseCrossings(this.coarseDims)), type: 'int', condition: '<' }, () => {
          If(sample.greaterThanEqual(steps), () => { Break(); });
          const coarsePosition: Node = origin.add(direction.mul(t)).sub(u.boxMin).div(coarseSize).toVar();
          const c: Node = (ivec3(floor(coarsePosition) as Node) as Node).clamp(ivec3(0), ivec3(...this.coarseDims).sub(1));
          If(texture3D(this.occupancy).load(c).level(float(0)).r.lessThan(0.5), () => {
            const boundary = floor(coarsePosition).add(select(coarseDirection.greaterThan(vec3(0)) as Node, vec3(1), vec3(0)));
            // No division by zero / 0×infinity at axis-aligned boundaries.
            const parallel: Node = coarseDirection.abs().lessThan(vec3(PARALLEL_EPSILON));
            const safeDirection = select(parallel, vec3(1), coarseDirection);
            const distances: Node = select(parallel, vec3(1e30), boundary.sub(coarsePosition).div(safeDirection));
            const distance = min(distances.x, min(distances.y, distances.z)).max(0);
            const count = (int(ceil(distance.add(CELL_EXIT_EPSILON * coarseSize).div(ds.max(1e-12)))) as Node).max(1);
            // Snap forward to the SAME jittered ds lattice, never restart it
            // at a cell boundary (that would change all occupied samples).
            t.addAssign(float(count).mul(ds));
            previousHeat.assign(0);
            sample.addAssign(count);
            Continue();
          });
          shadeStep();
          sample.addAssign(1);
        });
      });

      if (smokeLight) {
        // C178 (mirror: shoulderColour): highlights roll off at constant hue, before the temporal filter and the halo.
        const peak = max(radiance.r, max(radiance.g, radiance.b)).toVar();
        If(peak.greaterThan(SHOULDER_KNEE), () => {
          const over = peak.sub(SHOULDER_KNEE);
          radiance.mulAssign(over.div(smoke.shoulder.mul(over).add(1)).add(SHOULDER_KNEE).div(peak));
        });
      }
      return vec4(radiance, float(1).sub(transmittance));
    })();
    // Keep the material unaffected by scene fog/tone mapping in its own pass.
    material.fog = false;
    material.toneMapped = false;
    return material;
  }
}

/**
 * C79 export graph, owned apart from the ordinary composition: the march at
 * twice the image size (one bilinear tap then averages 2 × 2), the jitter
 * average, the halo at a fixed size, and a float RGBA target for readback.
 */
class VolumeExport {
  readonly size: number;
  readonly output: THREE.RenderTarget;
  private readonly march: THREE.RenderTarget;
  private readonly average: THREE.RenderTarget;
  private readonly averageMaterial = new THREE.NodeMaterial();
  private readonly outputMaterial = new THREE.NodeMaterial();
  private readonly averageQuad = new THREE.QuadMesh(this.averageMaterial);
  private readonly outputQuad = new THREE.QuadMesh(this.outputMaterial);
  private readonly halo: Node;
  private disposed = false;

  constructor(size: number, hdrBeforeHalo: (volume: Node) => Node) {
    this.size = size;
    const target = (name: string, side: number, type: THREE.TextureDataType) => {
      const created = new THREE.RenderTarget(side, side, { type, depthBuffer: false });
      created.texture.name = name;
      created.texture.generateMipmaps = false;
      return created;
    };
    this.march = target('core/export-march', size * 2, THREE.HalfFloatType);
    this.average = target('core/export-average', size * 2, THREE.HalfFloatType);
    this.output = target('core/export-output', size, THREE.FloatType);
    this.output.texture.minFilter = this.output.texture.magFilter = THREE.NearestFilter;

    const add = this.averageMaterial;
    add.name = 'core/export-average';
    add.depthTest = add.depthWrite = false;
    add.transparent = true;
    add.blending = THREE.CustomBlending;
    add.blendEquation = add.blendEquationAlpha = THREE.AddEquation;
    add.blendSrc = add.blendDst = add.blendSrcAlpha = add.blendDstAlpha = THREE.OneFactor;
    add.fragmentNode = (texture(this.march.texture) as Node).div(EXPORT_JITTERS);

    const hdr = hdrBeforeHalo(texture(this.average.texture));
    this.halo = bloom(hdr);
    this.halo.setResolutionScale(0.5);
    // BloomNode sizes itself on the canvas: an exported halo must be square.
    const setSize = this.halo.setSize;
    this.halo.setSize = () => setSize.call(this.halo, EXPORT_HALO_SIZE, EXPORT_HALO_SIZE);
    this.outputMaterial.name = 'core/export-output';
    this.outputMaterial.depthTest = this.outputMaterial.depthWrite = false;
    this.outputMaterial.blending = THREE.NoBlending;
    this.outputMaterial.fragmentNode = vec4(hdr.rgb.add(this.halo.rgb), hdr.a);
  }

  setHalo(strength: number, radius: number, threshold: number): void {
    this.halo.strength.value = strength;
    this.halo.radius.value = radius;
    this.halo.threshold.value = threshold;
  }

  render(renderer: THREE.WebGPURenderer, march: (index: number) => void): void {
    for (let index = 0; index < EXPORT_JITTERS; index += 1) {
      renderer.setRenderTarget(this.march);
      renderer.autoClear = true;
      march(index);
      renderer.setRenderTarget(this.average);
      renderer.autoClear = index === 0;
      this.averageQuad.render(renderer);
    }
    renderer.setRenderTarget(this.output);
    renderer.autoClear = true;
    this.outputQuad.render(renderer);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.halo.dispose();
    this.averageMaterial.dispose();
    this.outputMaterial.dispose();
    this.march.dispose();
    this.average.dispose();
    this.output.dispose();
  }
}

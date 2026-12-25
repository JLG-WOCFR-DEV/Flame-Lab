import type { WindGust } from './sim/windGust.ts';
/**
 * Flame Core v2 façade: one WebGPU renderer, a fixed-step clock, the solver,
 * the volume renderer, a minimal studio scene and the fire's light on it:
 * C125, a light field computed on the GPU from the emission (FireFieldLight),
 * or the CPU-driven point light of before (profiles Fluide, rollback).
 * UI layers (React or not) talk only to this class; no GPU resource ever
 * leaves it and no field is read back.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, float, floor, ivec3, materialColor, mix, modelWorldMatrix, normalWorld, positionGeometry, positionWorld,
  select, smoothstep, texture3D, varying, vec3, vec4,
} from 'three/tsl';
import { createPaddleHeat } from './render/heatedMetal.ts';
import { createCoalBed } from './render/coalBed.ts';
import { HearthLook, hasHearthLook, type WoodLook } from './render/hearthLook.ts';
import { CabinLook, hasCabinLook } from './render/cabinLook.ts';
import { CandleLook } from './render/candleLook.ts';
import { CANDLE_WICK, CandleWick, SMOULDER } from './candle.ts';
import { CandleMelt, type CandleHeat } from './candleMelt.ts';
import { CabinRescue, RESCUE, type RescueView } from './rescue.ts';
import { initialTally, readTallyRow } from './sim/woodTally.ts';
import { PaddleRunoff } from './paddleRunoff.ts';
import { createRunoffMesh, createFireSteam, createWaterSpray, SPRAY_ROSE_HEIGHT } from './render/waterSpray.ts';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FlameSolver, type CollapseView, type WoodField } from './sim/FlameSolver.ts';
import { FlameVolumeRenderer } from './render/FlameVolumeRenderer.ts';
import type { SmokeLookParams } from './render/smokeLook.ts';
import { recipeSheets, sheetsSuit, type FlameSheetParams } from './render/flameSheets.ts';
import { FireFieldLight, registerFireFieldLight } from './render/FireFieldLight.ts';
import { FlameShadows, type FireOccluder } from './render/flameShadows.ts';
import { createFanProp, createFlowArrows, createJetTrail, createLanceProp, createShockRing, guideRim, placeJetTrail } from './render/guideProps.ts';
import { BLAST_LOOK, POWDERS, PyroSession, blastLight, powderFlame, powderHold, powderLight, type PowderId } from './fx/pyro.ts';
import { Ambience, Weather, type AmbienceId, type WeatherId } from './render/ambience.ts';
import { FuelTrail, clampToFloor, type TrailSource } from './sim/fuelTrail.ts';
import { ReactiveProps, type ReactivePropId } from './sim/reactiveProps.ts';
import { ReactiveMeshes, TrailMesh } from './render/reactiveMeshes.ts';
import { PaperMeshes } from './render/paperMesh.ts';
import { PaperFire } from './sim/paperBurn.ts';
import { FlameEmbers } from './embers/FlameEmbers.ts';
import { planBurst } from './embers/burst.ts';
import { DEFAULT_DOMAIN_STEPS, validateDomainSteps, validateDomainScale, createGridSpec, type GridTier } from './sim/gridSpec.ts';
import { MAX_BRUSHES, WetFuel, brushWeight, estimateBrushPower, type FlameBrush, type SteamPuff, type Vec3 } from './sim/emitters.ts';
import { rasterizeCombustible, rasterizeSolids, type SolidShape } from './sim/solids.ts';
import { DEFAULT_SOLID_FUEL, onFinerCells, woodBoxOf } from './sim/solidFuel.ts';
import { FOYER_WATER, type FoyerMode } from './foyer.ts';
import { HearthKeeper } from './hearthKeeper.ts';
import { WOOD_PACE } from './hearthLife.ts';
import { FoyerSession, type LogWetnessBinding, type WetnessState } from './foyerSession.ts';
import { wetAt } from './render/woodWetnessNode.ts';
import { buildCollapseLayout, collapsePuffs, type CollapseLayout } from './sim/collapse.ts';
import { aftermath, spinBrushes } from './fx/stage.ts';
import { CrateLook } from './render/crateLook.ts';
import { KindlingLook } from './render/kindlingLook.ts';
import { LIGHTING, ease, type LightingPhase } from './lighting.ts';
import { buildRubble, type Rubble } from './sim/rubble.ts';
import { applyFall, type LogFall } from './render/collapseMotion.ts';
import { DEFAULT_DECOR_LIGHT, DEFAULT_HEAT_HAZE, getPreset, presetSupportsPaddle, type FlamePreset, type PresetId, type PropModelId } from './presets.ts';
import { ScenePaddle, type MetalShape, type PaddlePose } from './ScenePaddle.ts';
import { BUCHE, type PropModel } from './props/buche.ts';
import { placeCapsuleProp } from './props/placeProp.ts';
import { SurfacePicker, type SurfacePick, type WaterAim } from './pick/surfacePick.ts';
import { planPour, pourLanes, type PourLanes, type PourPlan } from './pick/pourPath.ts';
import { DEFAULT_RENDER, type FlameRenderParams } from './render/flameShading.ts';
import type { CombustionParams } from './sim/combustion.ts';
import type { FlowParams } from './sim/FlameSolver.ts';
import { createShowSession, type ShowPosition, type ShowSession } from './show/session.ts';
import { showDomain } from './show/score.ts';
import { createSpellSpace, type SpellAim, type SpellId } from './spells/grimoire.ts';
import { createSpellBook, scoreOccupancy, type SpellBook, type SpellBookState, type SpellCastResult } from './spells/book.ts';
import {
  carriedAim, carriedNozzle, createCarriedSession, createFirstPersonSpace, eyeClearance, moveEye, viewBasis,
  createToolEar, createToolSession, WATER_BRUSH, type CarriedInput, type CarriedSession, type FirstPersonSpace, type ToolSession, type ToolSessionInput,
} from './tools.ts';
import { BRASIER_60_POLICY, createQualityState, rearmQualityRetries, resetQualityTiming, updateQuality, withOctaveCeiling, type QualityBounds, type QualityState } from './quality.ts';
import { RENDER_PROFILES, isRenderProfileId, resolveProfileRenderPatch, type RenderProfileId } from './renderProfiles.ts';
import { fitBoxView, type ExportView } from './persistence/sheetFraming.ts';

/**
 * C82: governor bounds of the non-default profiles. Équilibré keeps the default bounds
 * (floor 0.5 / 48 steps). C83 third review: shared by a load and a hot profile swap, so a
 * return to Équilibré gets the same floor as loading it directly.
 */
const PROFILE_QUALITY_BOUNDS: QualityBounds = Object.freeze({ minRaySteps: 32, maxRaySteps: 256, minRenderScale: 0.35 });
function profileQualityBounds(profile: RenderProfileId): QualityBounds | undefined {
  return profile === 'balanced' ? undefined : PROFILE_QUALITY_BOUNDS;
}

export const SIMULATION_DT = 1 / 60;
export const MAX_SUBSTEPS = 2;

import type { FlameEngine, FlameCoreOptions, FlameCoreMetrics, CameraPose, CoreOverrides, FieldView, FirstPersonInput, FrameExportRequest, PreparedRecipe, SimulationPlayback, ToolAim } from './engine/FlameEngine.ts';
export type { FlameCoreOptions, FlameCoreMetrics, CameraPose, CoreOverrides, FirstPersonInput, ToolAim } from './engine/FlameEngine.ts';

/** C55: authored visual meshes for capsule props (Blender, scripts/props). Resolved at call
 * time: a module-level table would capture BUCHE before its chunk initialises. */
function propModel(id: PropModelId | undefined): PropModel | undefined {
  return id === 'buche' ? BUCHE : undefined;
}

type MutableMetrics = { -readonly [K in keyof FlameCoreMetrics]: FlameCoreMetrics[K] } & {
  activity: { fire: number; jet: number; soaked: number };
  fx?: { -readonly [K in keyof NonNullable<FlameCoreMetrics['fx']>]: NonNullable<FlameCoreMetrics['fx']>[K] } & { logs: number; falls: number; matches: number };
  show?: ShowPosition | null;
  spells?: Readonly<SpellBookState> | null;
};
type MutableVec3 = [number, number, number];
type MutableCarriedInput = { -readonly [K in keyof CarriedInput]: CarriedInput[K] };

/** C66 first-person state: CPU only, owned vectors, no allocation per frame. */
interface FirstPersonView {
  readonly space: FirstPersonSpace;
  readonly eye: MutableVec3;
  heading: number;
  pitch: number;
  readonly forward: MutableVec3;
  readonly right: MutableVec3;
  readonly up: MutableVec3;
  readonly input: FirstPersonInput;
}
type MutableToolSessionInput = { -readonly [K in keyof ToolSessionInput]: ToolSessionInput[K] };
const IDLE_POINT: Vec3 = [0, 0, 0];
const IDLE_FORWARD: Vec3 = [0, 0, -1];
const NO_BRUSHES: readonly FlameBrush[] = [];
/** C66: light power of a lit pilot, in the units of estimateBrushPower (a small fuel flame). */
const PILOT_LIGHT_POWER = 0.004;
/** C213: point light of the match (candela). */
const MATCH_LIGHT_POWER = 0.9;
/** C213: what the moon adds to the two lights of the scene over cold logs. */
const MOON = { sky: 1.1, key: 1.5 } as const;
const MOON_COLOR = new THREE.Color(0x9db4ff);
/** C210: light power of the logs burning on their own at their peak: that of the three brushes of Bois. */
const HEARTH_LIGHT_POWER = 0.313;
/** C125: which light the fire casts on the scene. */
export type FireLightModel = 'point' | 'field';
/** C126: forced state of the heat haze. */
export type HeatHazeMode = 'off' | 'on';
/** C127: where the raymarch reads its detail noise: the 64³ volume of before, or its lattices. */
export type DetailNoiseSource = 'volume' | 'lattice';

let instanceSequence = 0;

/** C209: the first knocks come before the bulk of a fall; a fall known later than this after its knock stays silent (s). */
const LANDING_LEAD = 0.12, LATE_FALL = 0.5;
/** Slowest simulation speed: bullet time (one step about every 50 frames at 60 i/s). */
export const MIN_TIME_SCALE = 0.02;
/** Saturation that gives AgX back the fire's colour (its highlights desaturate). */
const CINEMA_SATURATION = 1.5;

export class FlameCore implements FlameEngine {
  readonly renderer: THREE.WebGPURenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
  readonly controls: OrbitControls;

  private solver!: FlameSolver;
  private volume!: FlameVolumeRenderer;
  /** C77: only for recipes with an ember rate; null builds no pass at all. */
  private embers: FlameEmbers | null = null;
  private runoff?: PaddleRunoff;
  private runoffMesh?: ReturnType<typeof createRunoffMesh>;
  private paddleHeat?: ReturnType<typeof createPaddleHeat>;
  private scenePaddle: ScenePaddle | null = null;
  domainScale = 1;
  domainSteps = DEFAULT_DOMAIN_STEPS;
  private preset!: FlamePreset;
  private recipeMask?: Uint8Array;
  private tier: GridTier;
  private fireSteam?: ReturnType<typeof createFireSteam>;
  private waterSpray?: ReturnType<typeof createWaterSpray>;
  private readonly propGroup = new THREE.Group();
  private readonly extraProps = new THREE.Group();
  private readonly fireLight = new THREE.PointLight(0xff9a4a, 0, 0, 2);
  /**
   * C125: the light field of the current recipe build, as a scene light. One
   * per build (its field belongs to the volume renderer); null before the first.
   */
  private fireField: FireFieldLight | null = null;
  /** C208: shapes of the decor that hide the candle's flame from the things around it. */
  private readonly flameShadows = new FlameShadows();
  /** C125: forced model (bench, rollback); null lets the profile and the recipe decide. */
  private fireLightOverride: FireLightModel | null = null;
  private fireModel: FireLightModel = 'point';
  /** C126: forced haze (bench, comparison); null lets the profile and the recipe decide. */
  private heatHazeOverride: HeatHazeMode | null = null;
  /** C127: forced source of the detail noise; null: the render profile decides. */
  private detailNoiseOverride: DetailNoiseSource | null = null;
  /** C167: `?detailFlow=on`; kept across rebuilds of the volume renderer. */
  private detailFlowOn = false;
  /** C178: sculpted smoke asked for (`?fumee=`, or its button); null: what the recipe says. Kept across rebuilds of the volume renderer. */
  private smokeLookChoice: boolean | null = null;
  private flameSheetsChoice: boolean | null = null;
  /** C201: décor chosen by hand, kept across recipes; null follows the recipe. */
  private ambienceChoice: AmbienceId | null = null;
  /** C170.3: drawing of the water (`?jet=`); `arrosoir` keeps the vertical pour of C170. */
  private waterJet: 'bec' | 'arrosoir' = 'bec';
  /** C171.1/C185a: development variant of Bois (`?foyer=`), priming, preheat and log wetness. */
  private readonly foyerSession = new FoyerSession(null, SIMULATION_DT);
  /** C170.3: recent arcs, newest first, found again by the point a tool input carries. */
  private pourPlans: PourPlan[] = [];
  private drawnPour?: { plan: PourPlan; lanes: PourLanes };
  /** C126: reduced motion at the last rendered image; the haze is motion and stays off under it. */
  private hazeStill = false;
  private readonly keyLight = new THREE.DirectionalLight(KEY_LIGHT, 0.35);
  private readonly hemisphereLight = new THREE.HemisphereLight(0x8899aa, 0x1a1410, 0.25);
  /** C66: first-person view and carried tool, only for recipes with `firstPerson`. */
  private view: FirstPersonView | null = null;
  private carried: CarriedSession | null = null;
  private carriedPilotLit = true;
  private readonly carriedInput: MutableCarriedInput = {
    eye: IDLE_POINT, forward: IDLE_FORWARD, right: IDLE_FORWARD, up: IDLE_FORWARD, trigger: false, pilot: false, room: 0,
  };
  private readonly nozzleProp = createNozzleProp();
  /** Visible lance and wind fan: guide meshes only, placed on the CPU from the aim and the wind. */
  private readonly lanceProp = createLanceProp();
  private readonly fanProp = createFanProp();
  private readonly jetTrail = createJetTrail();
  private readonly shockRing = createShockRing();
  /** C212: when the recipe's own charge went off (simulated s), how many times, its crate, and the brushes of the instant. */
  private blownAt: number | null = null;
  private blows = 0;
  private crate: CrateLook | null = null;
  /** C213: kindling and match of the hearth that can be laid cold. */
  private kindling: KindlingLook | null = null;
  private moon = 0;
  private readonly staged: { time: number; of: FlamePreset | null; blown: number | null; brushes: readonly FlameBrush[] } = { time: Number.NaN, of: null, blown: null, brushes: NO_BRUSHES };
  private pyro = new PyroSession();
  private trail = new FuelTrail();
  private reactive = new ReactiveProps();
  private readonly trailMesh = new TrailMesh();
  private readonly reactiveMeshes = new ReactiveMeshes();
  /** F01 trial (`?papier=on`): null unless asked; no scene object, no brush, no upload otherwise. */
  private paper: { readonly fire: PaperFire; readonly meshes: PaperMeshes } | null = null;
  private pendingIgnition: TrailSource[] = [];
  private cinema = false;
  private cinemaExposure = 1;
  private ambience: Ambience | null = null;
  private readonly weather = new Weather();
  private readonly weatherSteam = createFireSteam();
  private readonly weatherPuffs: SteamPuff[] = [];
  private weatherPuffClock = 0;
  private weatherPuffCount = 0;
  /** Visual punch of a detonation or powder: decays on simulated time. */
  private readonly punch = { flash: 0, shake: 0, shock: 1, powder: 0, blast: 0, thrown: 0 };
  /** C211: what a powder does to the light of the fire on the things around (1, 1, 1: nothing). */
  private readonly powderTint = new THREE.Color(1, 1, 1);
  /** C211: water that hisses on something hot, 0…1; it dies out with the last drops. */
  private hiss = 0;
  /** C177: what the hearth does by itself: pockets of sap, fireplace to watch. */
  private readonly keeper = new HearthKeeper();
  /** C216: what the hand sounds like, from what the tools really do. */
  private readonly toolEar = createToolEar();
  private flowArrows: ReturnType<typeof createFlowArrows> | null = null;
  private readonly flowRef = { value: 1 };
  private propClock = 0;
  private fieldView: FieldView = 0;
  private fieldScale = 1;
  private speed = 1;
  private readonly propRight = new THREE.Vector3();
  private readonly propUp = new THREE.Vector3();
  private readonly propToward = new THREE.Vector3();
  private readonly jetStart = new THREE.Vector3();
  private readonly shakeSaved = new THREE.Vector3();
  private readonly propNozzle: MutableVec3 = [0, 0, 0];
  private readonly propAim: MutableVec3 = [1, 0, 0];
  private readonly lookPoint = new THREE.Vector3();
  private coalBed?: ReturnType<typeof createCoalBed>;
  /** C187: logs, coals and stones of the hearths whose logs burn on their own wood; `?bois=c171` leaves it out. */
  private hearth?: HearthLook;
  /** C203: the logs of the cabin; `?bois=c171` leaves it out. */
  private cabin?: CabinLook;
  /** C203: the house to save, and the rescue under way. */
  private rubble: Rubble | null = null;
  private house: { readonly layout: CollapseLayout; readonly whole: number } | null = null;
  private rescueRun: CabinRescue | null = null;
  private rescueCount = Number.NEGATIVE_INFINITY;
  /** C209: falls already known, and those whose pieces are still in the air (simulated s). */
  private readonly fallsSeen = new Set<number>();
  private readonly landings: { readonly at: number; readonly power: number }[] = [];
  private woodLook: WoodLook = 'c187';
  /** C202: the wick and the drawing of a recipe with a candle. */
  private wick?: CandleWick;
  private candleLook?: CandleLook;
  /** C207: the wax that melts, how far (m) the solver's solid and the camera have followed it, and the lean of the flame. */
  private melt?: CandleMelt;
  private meltedSolid = 0;
  private candleDrop = 0;
  /** Revision of the wax the shadows were last given. */
  private shadedRim = -1;
  private readonly candleLean: [number, number] = [0, 0];
  /** Mask given by the scene (setObstacleMask), kept for the solids that move with the candle. */
  private obstacleMask: Uint8Array | null = null;
  /** Combustion of the scene while the blown wick smokes with its own (candle.ts SMOULDER). */
  private keptCombustion?: Partial<CombustionParams>;
  private readonly puffForward = new THREE.Vector3();
  /** Simulated seconds since the last drop of water on a scene with a wick. */
  private wickDrops = 0;
  private wetFuel?: WetFuel;
  private toolBrushes: readonly FlameBrush[] = [];
  private readonly stepBrushes: FlameBrush[] = [];
  private readonly transientBrushes: FlameBrush[] = [];
  private showSession: ShowSession | null = null;
  private showStep = 0;
  /** C67: slots the score holds on each of its steps (computed once per recipe, from the score data). */
  private showSlots: Uint8Array | null = null;
  /** C67: spell player, after the score and before the tools; its own step counter. */
  private spellBook: SpellBook | null = null;
  private spellStep = 0;
  toolRadiusScales: Partial<Record<ToolSessionInput['tool'], number>> = {};
  private readonly toolStepInput: MutableToolSessionInput = {
    tool: 'none', active: false, point: IDLE_POINT, cameraForward: IDLE_FORWARD, domainHeight: 1, room: 0,
  };
  private readonly frameIntervals = [0];
  private toolSession: ToolSession = createToolSession();
  private sessionBrushes: readonly FlameBrush[] = NO_BRUSHES;
  private playback: SimulationPlayback | null = null;
  private toolInput: ToolAim | null = null;
  private running = false;
  /** C79: an export owns the clock; `resume` is whether the loop runs again afterwards. */
  private exportRun: { resume: boolean; readonly abort: AbortController } | null = null;
  /** C79: set once the device is lost; no export is started on it again. */
  private deviceLost = false;
  private paused = false;
  private accumulator = 0;
  private lastTime = 0;
  private disposed = false;
  private released = false;
  private warming = false;
  private warmupPromise?: Promise<void>;
  private readonly performancePrefix = `flame-core:${++instanceSequence}`;
  /** Wall durations (CPU + awaited GPU completion), not isolated GPU timings. */
  readonly startupTimings: Record<string, number> = {};
  /** Elapsed warmup time; unlike phase durations, never counts overlap twice. */
  startupPreparationMs = 0;
  private qualityState: QualityState;
  private readonly motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly listeners = new Set<(metrics: FlameCoreMetrics) => void>();
  private metrics: MutableMetrics;
  private readonly resizeObserver: ResizeObserver;
  private readonly canvas: HTMLCanvasElement;
  private readonly floorMesh: THREE.Mesh;
  private readonly maxPixelRatioOption?: number;
  private renderProfileId: RenderProfileId = 'balanced';
  private framingOffset = 0;
  private pickRaycaster?: THREE.Raycaster;
  private pickNdc?: THREE.Vector2;
  private pourRight?: THREE.Vector3;
  private pourProbe?: THREE.Vector3;
  private pickNormal?: THREE.Vector3;
  private pickPlane?: THREE.Plane;
  /** C176.2: meshes of the logs that may be added, in place order. */
  private addedLogs: THREE.Mesh[] = [];
  /** C170.1: CPU copy of the drawn props for the aim, rebuilt lazily after each build. */
  private surfacePicker?: SurfacePicker;
  private sceneRevision = 0;
  private pickHit?: THREE.Vector3;
  private pickMax?: THREE.Vector3;

  static async create(options: FlameCoreOptions): Promise<FlameCore> {
    if (!('gpu' in navigator)) throw new Error('WebGPU indisponible dans ce navigateur.');
    options.signal?.throwIfAborted();
    const renderer = new THREE.WebGPURenderer({ canvas: options.canvas, antialias: false, alpha: false });
    let core: FlameCore | undefined;
    const abort = () => core?.dispose();
    const initMark = `flame-core:create:${++instanceSequence}:renderer-init`;
    performance.mark(`${initMark}:start`);
    try {
      await renderer.init();
      performance.mark(`${initMark}:end`);
      const init = performance.measure(initMark, `${initMark}:start`, `${initMark}:end`).duration;
      options.signal?.throwIfAborted();
      const setupMark = initMark.replace('renderer-init', 'scene-setup');
      performance.mark(`${setupMark}:start`);
      core = new FlameCore(renderer, options);
      performance.mark(`${setupMark}:end`);
      core.startupTimings['renderer-init'] = init;
      core.startupTimings['scene-setup'] = performance.measure(setupMark, `${setupMark}:start`, `${setupMark}:end`).duration;
      options.signal?.addEventListener('abort', abort, { once: true });
      await core.warmup();
      options.signal?.throwIfAborted();
      return core;
    } catch (error) {
      if (core) core.dispose();
      else renderer.dispose();
      throw error;
    } finally {
      options.signal?.removeEventListener('abort', abort);
    }
  }

  private constructor(renderer: THREE.WebGPURenderer, options: FlameCoreOptions) {
    this.renderer = renderer;
    this.canvas = options.canvas;
    this.domainScale = validateDomainScale(options.domainScale ?? 1);
    this.domainSteps = validateDomainSteps(options.domainSteps ?? DEFAULT_DOMAIN_STEPS);
    this.tier = options.tier ?? 'M';
    this.maxPixelRatioOption = options.maxPixelRatio;
    this.renderProfileId = options.renderProfile && isRenderProfileId(options.renderProfile) ? options.renderProfile : 'balanced';
    // C125: `?fireLight=` (engine/select.ts); the first build already uses the forced model.
    this.fireLightOverride = options.fireLight === 'point' || options.fireLight === 'field' ? options.fireLight : null;
    // C126: `?heatHaze=`, likewise.
    this.heatHazeOverride = options.heatHaze === 'off' || options.heatHaze === 'on' ? options.heatHaze : null;
    // C127: `?detailNoise=`, likewise.
    this.detailNoiseOverride = options.detailNoise === 'volume' || options.detailNoise === 'lattice' ? options.detailNoise : null;
    // C167: `?detailFlow=`, likewise.
    this.detailFlowOn = options.detailFlow === 'on';
    // C178: `?fumee=`, likewise.
    this.smokeLookChoice = options.smokeLook ? options.smokeLook === 'on' : null;
    this.flameSheetsChoice = options.flameSheets ? options.flameSheets === 'on' : null;
    this.ambienceChoice = options.ambience ?? null;
    // C170.3: `?jet=`, likewise.
    if (options.waterJet === 'arrosoir') this.waterJet = options.waterJet;
    // C171.1: `?foyer=`, likewise.
    this.foyerSession.setMode(options.foyer ?? null);
    // C187: `?bois=`, likewise.
    this.woodLook = options.woodLook ?? 'c187';
    this.hazeStill = this.motionPreference.matches;
    this.qualityState = createQualityState(this.tier);
    const initialDprCap = options.maxPixelRatio ?? RENDER_PROFILES[this.renderProfileId].maxPixelRatio;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, initialDprCap));
    // ACES keeps saturated fire oranges; AgX drifted them toward salmon.
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    // Passes clear to transparent; the scene pass draws the background.
    renderer.setClearColor(0x000000, 0);
    const deviceLost = (renderer as unknown as { onDeviceLost?: (info: { message?: string }) => void });
    deviceLost.onDeviceLost = (info) => this.handleDeviceLost(info?.message ?? 'Device WebGPU perdu.', options.onDeviceLost);

    this.scene.background = new THREE.Color(0x0b0b0e);
    this.controls = new OrbitControls(this.camera, options.canvas);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.495;

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(12, 64),
      new THREE.MeshStandardNodeMaterial({ color: 0x1d1a18, roughness: 0.92, metalness: 0 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.name = 'core/floor';
    this.floorMesh = floor;
    this.scene.add(floor);
    this.ambience = new Ambience(this.scene, floor, this.weather);
    this.scene.add(this.weather.mesh, this.weatherSteam.group);
    this.scene.add(this.trailMesh.group, this.trailMesh.zone, this.reactiveMeshes.group);
    if (options.paper === 'on') {
      this.paper = { fire: new PaperFire(), meshes: new PaperMeshes() };
      this.scene.add(this.paper.meshes.group);
    }
    this.scene.add(this.hemisphereLight);
    this.scene.add(this.keyLight);
    this.scene.add(this.fireLight);
    this.scene.add(this.propGroup);
    this.lanceProp.visible = false;
    this.fanProp.visible = false;
    this.scene.add(this.lanceProp, this.fanProp, this.jetTrail, this.shockRing);
    registerFireFieldLight(renderer);

    this.metrics = {
      fps: 0, frameIntervalMs: 0, cpuFrameMs: 0, substeps: 0, droppedSeconds: 0, simulationTime: 0,
      dispatchesPerStep: 0, tier: this.tier, dims: [0, 0, 0], preset: options.preset ?? 'bois', quality: this.qualityState, activity: { fire: 0, jet: 0, soaked: 0 },
      fx: { blasts: 0, backdrafts: 0, ignitions: 0, powders: 0, logs: 0, falls: 0, matches: 0, sparks: 0, saps: 0, trail: 0, steam: 0, breath: 0, pour: 0 },
    };
    this.build(options.preparedRecipe?.preset ?? getPreset(options.preset ?? 'bois'), true, false, undefined, options.preparedRecipe);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(options.canvas);
    this.resize();
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  /** Idempotent per build. No animation loop runs while pipelines are cold. */
  warmup(): Promise<void> {
    if (this.disposed) return Promise.reject(new Error('FlameCore détruit.'));
    if (this.warmupPromise) return this.warmupPromise;
    this.warming = true;
    this.warmupPromise = this.preparePipelines().finally(() => {
      this.warming = false;
      if (this.disposed) this.releaseResources();
    });
    return this.warmupPromise;
  }

  /** Device loss: stop, cancel a running export (a hidden tab would never tick again), remember it. */
  private handleDeviceLost(message: string, notify?: (message: string) => void): void {
    this.deviceLost = true;
    this.playback?.stop();
    this.stop();
    this.cancelExport('Planche annulée : le GPU a été perdu.');
    notify?.(message);
  }

  private async preparePipelines(): Promise<void> {
    const preparationStart = performance.now();
    this.updateLights();
    // C206: every kernel is compiled in parallel and none is run, so a first visit no longer
    // waits for them one after the other. Render passes are compiled for the target they
    // draw to: the first image finds them ready instead of compiling them again.
    // Drain EVERY branch even on failure before warmup releases resources.
    const kernels = [...new Set([
      ...this.solver.warmupPasses(SIMULATION_DT), ...(this.embers?.warmupPasses(SIMULATION_DT) ?? []), ...this.volume.warmupPasses(),
    ])];
    const prepared = await Promise.allSettled([
      this.measureStartup('solver-compute', () => this.renderer.compileComputeAsync(kernels)),
      this.measureStartup('scene-compile', () => this.volume.compileScene()),
      this.measureStartup('volume-compile', () => this.volume.compileVolume()),
      // C126: the deviation pass, when this build draws the heat haze.
      ...(this.volume.heatHazeGain > 0 ? [this.measureStartup('haze-compile', () => this.volume.compileHaze())] : []),
    ]);
    for (const result of prepared) if (result.status === 'rejected') throw result.reason;
    // Individual phase durations overlap; this measure is elapsed wall time.
    performance.measure(`${this.performancePrefix}:parallel-preparation`, { start: preparationStart, end: performance.now() });
    await this.measureStartup('render-pipeline', async () => {
      this.solver.step(SIMULATION_DT);
      this.renderVolume();
      await this.waitForSubmission();
    });
    // Discard scratch warmup fields. Seed exactly one normal fixed step so
    // the first live frame already contains the recipe's visual sources.
    await this.measureStartup('seed-frame', async () => {
      this.solver.reset();
      this.solver.step(SIMULATION_DT);
      this.embers?.reset();
      this.embers?.step(SIMULATION_DT);
      this.renderVolume();
      await this.waitForSubmission();
    });
    this.startupPreparationMs = performance.now() - preparationStart;
    this.qualityState = resetQualityTiming(this.qualityState);
  }

  private async measureStartup(phase: string, work: () => Promise<void>): Promise<void> {
    if (this.disposed) throw new DOMException('Initialisation annulée.', 'AbortError');
    const name = `${this.performancePrefix}:${phase}`;
    performance.mark(`${name}:start`);
    try {
      await work();
    } finally {
      performance.mark(`${name}:end`);
      this.startupTimings[phase] = performance.measure(name, `${name}:start`, `${name}:end`).duration;
    }
    if (this.disposed) throw new DOMException('Initialisation annulée.', 'AbortError');
  }

  private async waitForSubmission(): Promise<void> {
    // Startup only. A queue fence is not a texture/buffer readback. r185's
    // old renderer.waitForGPU() was removed; use the initialized backend.
    const backend = this.renderer.backend as unknown as { device: GPUDevice };
    await backend.device.queue.onSubmittedWorkDone();
  }

  start(): void {
    // C79: a lost device never runs again, neither now nor at the end of an export.
    if (this.running || this.disposed || this.warming || this.deviceLost) return;
    if (this.exportRun) { this.exportRun.resume = true; return; }
    this.running = true;
    this.qualityState = resetQualityTiming(this.qualityState);
    this.lastTime = performance.now();
    void this.renderer.setAnimationLoop((time: number) => this.frame(time));
  }

  stop(): void {
    if (this.exportRun) this.exportRun.resume = false;
    this.running = false;
    void this.renderer.setAnimationLoop(null);
  }

  /** Freeze simulated time and tools while keeping the render loop available. */
  setPaused(paused: boolean): void {
    if (this.disposed || paused === this.paused) return;
    this.paused = paused;
    this.accumulator = 0;
    this.qualityState = resetQualityTiming(this.qualityState);
  }

  dispose(): void {
    if (this.disposed) return;
    this.playback?.stop();
    this.stop();
    this.cancelExport('Planche annulée : le studio se ferme.');
    this.disposed = true;
    // Async compilation still owns these resources until its last await.
    if (!this.warming) this.releaseResources();
  }

  private releaseResources(): void {
    if (this.released) return;
    this.released = true;
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.coalBed?.dispose();
    this.hearth?.dispose();
    this.hearth = undefined;
    this.cabin?.dispose();
    this.cabin = undefined;
    this.candleLook?.dispose();
    this.candleLook = undefined;
    this.surfacePicker?.dispose();
    this.surfacePicker = undefined;
    this.foyerSession?.dispose();
    this.fireSteam?.dispose();
    this.waterSpray?.mesh.dispose();
    this.dropFlowArrows();
    this.ambience?.dispose();
    this.kindling?.dispose(); this.kindling = null;
    this.crate?.dispose(); this.crate = null;
    this.weather?.dispose();
    this.trailMesh?.dispose();
    this.reactiveMeshes?.dispose();
    this.paper?.meshes.dispose();
    this.paper = null;
    this.weatherSteam?.dispose();
    this.volume.dispose();
    // C125: the field light holds no GPU resource of its own (its field went with the volume).
    if (this.fireField) this.scene.remove(this.fireField);
    this.fireField = null;
    this.embers?.dispose();
    this.embers = null;
    this.solver.dispose();
    this.runoffMesh?.dispose();
    this.runoffMesh = undefined;
    this.runoff = undefined;
    this.paddleHeat?.dispose();
    this.paddleHeat = undefined;
    this.scenePaddle?.dispose();
    this.scenePaddle = null;
    this.clearProps();
    // Caller-owned decor is detached, never disposed here.
    if (this.extraProps) {
      this.scene.remove(this.extraProps);
      this.extraProps.clear();
    }
    this.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      mesh.geometry?.dispose?.();
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
      for (const entry of Array.isArray(material) ? material : material ? [material] : []) entry.dispose();
    });
    // The nozzle mesh is detached outside first-person recipes: dispose it explicitly.
    // (Guarded: CPU harnesses build a core without the constructor.)
    if (this.nozzleProp) {
      this.scene.remove(this.nozzleProp);
      this.nozzleProp.traverse((object) => {
        const mesh = object as THREE.Mesh;
        mesh.geometry?.dispose?.();
        (mesh.material as THREE.Material | undefined)?.dispose?.();
      });
    }
    this.listeners.clear();
    this.renderer.dispose();
  }

  /** Borrowed read-only live view. Copy values here if a historical snapshot is needed. */
  onMetrics(listener: (metrics: FlameCoreMetrics) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // ---------------------------------------------------------------------------
  // Scene control
  // ---------------------------------------------------------------------------

  get presetId(): PresetId { return this.preset.id; }
  /** True while the animation loop runs, including simulation pause. */
  get isRunning(): boolean { return this.running; }
  get isPaused(): boolean { return this.paused; }
  get gridTier(): GridTier { return this.tier; }
  get renderProfile(): RenderProfileId { return this.renderProfileId; }
  get quality(): Readonly<QualityState> { return this.qualityState; }
  get solverForTools(): Pick<FlameSolver, 'bounds' | 'grid'> { return this.solver; }

  /**
   * Hot-swap hardware rendering profile (`fluid` / `balanced` / `detailed` /
   * `ultra`) without rebuilding the grid or resetting the live simulation.
   */
  setRenderProfile(profile: RenderProfileId): void {
    if (this.disposed) throw new Error('FlameCore détruit.');
    if (!isRenderProfileId(profile)) throw new RangeError(`Profil de rendu inconnu : ${String(profile)}`);
    this.renderProfileId = profile;
    const spec = RENDER_PROFILES[profile];
    const baseRender: FlameRenderParams = { ...DEFAULT_RENDER, ...this.preset.render };
    const patch = resolveProfileRenderPatch(profile, baseRender, this.preset.id);
    this.solver.setEmptyPressureEnabled(profile === 'detailed' || profile === 'ultra');
    this.solver.maccormack = spec.maccormack;
    this.solver.pressureCycles = spec.pressureCycles;
    this.volume.setBloomScale(spec.bloomScale);
    this.volume.setParams(patch);
    this.applyFireLightModel();
    this.applyHeatHaze();
    this.applyDetailNoise();
    this.qualityState = createQualityState(this.tier, {
      raySteps: this.volume.params.raySteps,
      renderScale: this.volume.params.renderScale,
      pressureCycles: spec.pressureCycles,
      detailOctaves: this.volume.params.detailOctaves,
    }, profileQualityBounds(profile));
    const dprCap = this.maxPixelRatioOption !== undefined ? Math.min(this.maxPixelRatioOption, spec.maxPixelRatio) : spec.maxPixelRatio;
    this.renderer.setPixelRatio?.(Math.min(window.devicePixelRatio || 1, dprCap));
    this.resize?.();
    this.applyQuality();
  }

  /**
   * Replace the obstacle occupancy with an external mask (e.g. from
   * obstacles/buildObstacleMask on GLB meshes), merged with the recipe's
   * analytic solids. Length must match the current grid; rebuilds the
   * multigrid solid hierarchy on the next step only. A preset or tier
   * change discards it: rebuild the mask for the new grid.
   */
  setObstacleMask(mask: Uint8Array | null): void {
    this.obstacleMask = mask;
    const grid = this.solver.grid, own = this.meltedSolid ? undefined : this.recipeMask;
    const base = own ? (mask ? own.slice() : own) : rasterizeSolids(grid, [0, 0, 0], this.candleSolids());
    if (mask) {
      if (mask.length !== grid.cellCount) throw new RangeError(`Masque d'obstacles : ${mask.length} valeurs pour ${grid.cellCount} cellules.`);
      for (let i = 0; i < base.length; i += 1) base[i] = Math.max(base[i], mask[i]);
    }
    this.solver.setSolidMask(base);
    // C125: the decor light is occluded by this mask (guarded: CPU harnesses without a volume).
    this.volume?.invalidateDecorLight?.();
  }

  /** C207: the solids of the recipe, those of a candle as low as its wax. */
  private candleSolids(): readonly SolidShape[] {
    const down = this.meltedSolid;
    if (!down) return this.preset.solids;
    const lower = (p: Vec3): Vec3 => [p[0], p[1] - down, p[2]];
    return this.preset.solids.map((solid) => ({ ...solid, a: lower(solid.a), b: lower(solid.b) }));
  }

  /** C207: one step of the wax. The solid follows by whole cells of the grid: a mask every few seconds, never per frame. */
  private stepCandle(dt: number, tools: readonly FlameBrush[]): void {
    const { melt, wick } = this;
    if (!melt || !wick) return;
    const wind = this.solver.effectiveWind, lean = this.candleLean, foot = this.preset.solids[0].a, height = this.preset.worldHeight;
    const rise = Math.max(0.2, this.solver.flow.buoyancy);
    let x = wind[0] / rise, z = wind[2] / rise;
    const heats: CandleHeat[] = [];
    for (const tool of tools) {
      if (!tool.enabled) continue;
      if (tool.kind === 'force') { const push = brushWeight(tool, wick.point) * Math.min(1, tool.strength / (height * 25)); x += tool.direction[0] * push; z += tool.direction[2] * push; }
      else if ((tool.kind === 'heat' || tool.kind === 'fuel') && tool.heat >= 0.5) heats.push({ at: [tool.a[0] - foot[0], tool.a[1] - foot[1], tool.a[2] - foot[2]], reach: tool.radius + tool.softness });
    }
    const size = Math.max(1, Math.hypot(x, z)), keep = Math.exp(-dt / 0.4);
    lean[0] = lean[0] * keep + x / size * (1 - keep); lean[1] = lean[1] * keep + z / size * (1 - keep);
    melt.step(dt, { burning: wick.lit, lean, heats });
    this.followCandle();
  }

  private followCandle(): void {
    const { melt, wick } = this;
    if (!melt || !wick) return;
    const tip = melt.wickAt(0.85), start = melt.firstWickAt(0.85);
    wick.carry([tip[0] - start[0], tip[1] - start[1], tip[2] - start[2]], melt.vigor);
    const cell = this.solver.grid.cellSize, down = Math.max(0, Math.round(melt.sunk / cell)) * cell;
    if (down !== this.meltedSolid) { this.meltedSolid = down; this.setObstacleMask(this.obstacleMask); }
  }

  /** C208: the rim as it stands now throws the candle's own shadow on the table. */
  private shadeCandle(): void {
    const { melt } = this, key = melt?.revision ?? -1;
    if (key === this.shadedRim || !this.flameShadows) return;
    this.shadedRim = key;
    this.flameShadows.setCandle(melt && this.preset.solids[0].a, melt?.spec.radius, melt?.rim, melt?.level);
  }

  /** C207: camera and target go down with the flame, less than it does: the dish comes into view. */
  private lowerCamera(): void {
    const drop = this.melt ? this.melt.sunk * 0.7 : 0, by = this.candleDrop - drop;
    if (by === 0) return;
    this.candleDrop = drop;
    this.camera.position.y += by; this.controls.target.y += by;
    this.camera.updateMatrixWorld();
  }

  /** C207: lets the wax burn `seconds` at once, without its flame (captures, tests). */
  ageCandle(seconds: number): boolean {
    if (this.disposed || this.warming || !this.melt || !this.wick?.lit || !(seconds > 0)) return false;
    for (let i = 0; i < Math.min(600, seconds) * 60; i += 1) this.melt.step(SIMULATION_DT, { burning: true, lean: this.candleLean, heats: [] });
    this.followCandle();
    return true;
  }

  /**
   * Show extra scene objects (GLB decor). The caller keeps ownership and
   * disposes them; they are detached on preset change and on dispose().
   */
  setExtraProps(objects: readonly THREE.Object3D[]): void {
    this.scene.remove(this.extraProps);
    this.extraProps.clear();
    for (const object of objects) this.extraProps.add(object);
    this.scene.add(this.extraProps);
    // C208: a decor lists the plain shapes that hide the flame (guarded: CPU harnesses skip the constructor).
    const lit = objects.find((object) => object.userData.fireOccluders);
    this.flameShadows?.setOccluders((lit?.userData.fireOccluders ?? []) as readonly FireOccluder[], lit?.position);
  }

  /** C125: the light model in force: the GPU light field, or the CPU point light. */
  get fireLightModel(): FireLightModel { return this.fireModel; }

  /**
   * C125: force the fire's light model, or give the choice back to the render
   * profile and the recipe with null. 'point' is the light of before this lot
   * (rollback, A/B benches): the field is then neither computed nor read.
   */
  setFireLightModel(model: FireLightModel | null): void {
    if (model !== null && model !== 'point' && model !== 'field') throw new RangeError(`Modèle de lumière inconnu : ${String(model)}`);
    this.fireLightOverride = model;
    this.applyFireLightModel();
    if (!this.disposed && !this.warming && !this.exportRun && (!this.running || this.paused)) this.renderFrame();
  }

  /**
   * C125: one light model at a time. Field: gain = recipe × profile; the point
   * light leaves the scene, except for the pilot of a carried tool, which is not
   * a flame of the volume. Point: the field light leaves the scene and its
   * passes stop. A light that enters or leaves recompiles the scene materials.
   */
  private applyFireLightModel(): void {
    const field = this.fireField;
    if (!field) return;
    // (Guarded: CPU harnesses build a core without the constructor, so without a profile.)
    const spec = RENDER_PROFILES[this.renderProfileId ?? 'balanced'];
    const recipe = this.preset.decorLight ?? DEFAULT_DECOR_LIGHT;
    const gain = this.fireLightOverride === 'point' ? 0
      : recipe * (this.fireLightOverride === 'field' ? Math.max(spec.decorLight, 1) : spec.decorLight);
    const on = gain > 0;
    this.fireModel = on ? 'field' : 'point';
    if (this.candleLook) this.candleLook.gain.value = gain;
    field.visible = on;
    field.intensity = gain;
    // C213: it is also the light of the match, on the hearth that can be laid cold.
    this.fireLight.visible = !on || Boolean(this.preset.firstPerson || this.preset.burnCurve);
    this.volume.setDecorLight(on, spec.decorLightStride, SIMULATION_DT);
  }

  /** C126: gain of the heat haze in force; 0 when it is neither computed nor read. */
  get heatHazeGain(): number { return this.volume.heatHazeGain; }

  /**
   * C126: force the heat haze off or on, or give the choice back to the render
   * profile and the recipe with null. 'off' is the image of before this lot
   * (rollback, A/B benches); 'on' also shows it in the profiles that have none.
   */
  setHeatHazeMode(mode: HeatHazeMode | null): void {
    if (mode !== null && mode !== 'off' && mode !== 'on') throw new RangeError(`Mode de distorsion inconnu : ${String(mode)}`);
    this.heatHazeOverride = mode;
    this.applyHeatHaze();
    if (!this.disposed && !this.warming && !this.exportRun && (!this.running || this.paused)) this.renderFrame();
  }

  /**
   * C126: gain = recipe × profile (Détaillé and Ultra; 0 elsewhere, which keeps
   * the composition of before). A forced 'on' gives the profiles without haze
   * the factor 1. Reduced motion draws none: the haze is nothing but motion.
   */
  private applyHeatHaze(): void {
    // (Guarded: CPU harnesses build a core without the constructor, so without a profile.)
    const spec = RENDER_PROFILES[this.renderProfileId ?? 'balanced'];
    const recipe = this.preset.heatHaze ?? DEFAULT_HEAT_HAZE;
    const profile = this.heatHazeOverride === 'off' ? 0 : this.heatHazeOverride === 'on' ? Math.max(spec.heatHaze, 1) : spec.heatHaze;
    this.volume.setHeatHaze?.(this.hazeStill ? 0 : recipe * profile);
  }

  /** C127: where the raymarch reads its detail noise at present. */
  get detailNoise(): DetailNoiseSource { return this.volume.detailLattice ? 'lattice' : 'volume'; }

  /**
   * C127: force the source of the detail noise, or give the choice back to the
   * render profile with null. 'volume' is the kernel of before this lot (rollback,
   * A/B benches); 'lattice' reads the lattices in the profiles that do not.
   * During an export the planche keeps its march (C79): the change takes effect
   * when the export ends, completed or cancelled.
   */
  setDetailNoise(source: DetailNoiseSource | null): void {
    if (source !== null && source !== 'volume' && source !== 'lattice') throw new RangeError(`Source du bruit de détail inconnue : ${String(source)}`);
    this.detailNoiseOverride = source;
    const before = this.volume.detailLattice;
    this.applyDetailNoise();
    // Redraw a still scene only when its march really changed: a request for the source already in
    // force draws nothing (a redraw would move the jitter of a stopped scene), nor does one made
    // during an export (applied at its end) or after the device was lost.
    const changed = this.volume.detailLattice !== before;
    if (changed && !this.disposed && !this.deviceLost && !this.warming && !this.exportRun && (!this.running || this.paused)) this.renderFrame();
  }

  /** C127: the profile's choice (Détaillé and Ultra read the lattices), unless one is forced. */
  private applyDetailNoise(): void {
    // After a device loss nothing is built nor given to the mesh: the choice is kept for the record only.
    if (this.deviceLost) return;
    // (Guarded: CPU harnesses build a core without the constructor, so without a profile.)
    const spec = RENDER_PROFILES[this.renderProfileId ?? 'balanced'];
    // C167: the flowmap reads its noise in the lattices whatever the profile (its two phases in the
    // 64³ volume double reads that leave the texture cache); an explicit `?detailNoise=volume` still wins.
    const flow = this.detailFlowOn === true;
    this.volume.setDetailLattice?.(this.detailNoiseOverride ? this.detailNoiseOverride === 'lattice' : spec.detailLattice === 1 || flow);
    this.volume.setDetailFlow?.(flow);
  }

  /** C167: whether the detail noise follows the local flow at present. */
  get detailFlow(): boolean { return this.volume.detailFlow ?? false; }

  /** C167: hot switch of the flowmap detail (off: the uniform rise of before). Same rules as setDetailNoise. */
  setDetailFlow(on: boolean): void {
    if (typeof on !== 'boolean') throw new RangeError(`Bascule du détail d’écoulement invalide : ${String(on)}`);
    this.detailFlowOn = on;
    const before = [this.volume.detailFlow, this.volume.detailLattice];
    // Flow and noise source move together (applyDetailNoise); nothing is built after a device loss.
    this.applyDetailNoise();
    const changed = this.volume.detailFlow !== before[0] || this.volume.detailLattice !== before[1];
    if (changed && !this.disposed && !this.deviceLost && !this.warming && !this.exportRun && (!this.running || this.paused)) this.renderFrame();
  }

  /** C178: whether the sculpted smoke is drawn at present. */
  get smokeLook(): boolean { return this.volume.smokeLook ?? false; }

  private wantedSmokeLook(): boolean { return this.smokeLookChoice ?? this.preset.smokeLook ?? false; }

  /** C178: hot switch of the sculpted smoke (render/smokeLook.ts); off is the image of before, null follows the recipe. Same rules as setDetailNoise. */
  setSmokeLook(choice: boolean | null, params?: Partial<SmokeLookParams>): void {
    if (choice !== null && typeof choice !== 'boolean') throw new RangeError(`Bascule de la fumée sculptée invalide : ${String(choice)}`);
    this.smokeLookChoice = choice;
    const on = this.wantedSmokeLook();
    if (this.disposed || this.deviceLost) return;
    const before = this.volume.smokeLook;
    this.volume.setSmokeLook(on, params);
    if ((params || this.volume.smokeLook !== before) && !this.warming && !this.exportRun && (!this.running || this.paused)) this.renderFrame();
  }

  /** C188: whether the luminous sheets are drawn at present; null where they do not suit the flame (blue cones). */
  get flameSheets(): boolean | null { return sheetsSuit(this.preset) ? this.volume.flameSheets ?? false : null; }

  private wantedFlameSheets(): boolean { return sheetsSuit(this.preset) && (this.flameSheetsChoice ?? Boolean(this.preset.flameSheets)); }

  /** C188: hot switch of the luminous sheets (render/flameSheets.ts); off is the image of before, null follows the recipe. Same rules as setSmokeLook. */
  setFlameSheets(choice: boolean | null, params?: Partial<FlameSheetParams>): void {
    if (choice !== null && typeof choice !== 'boolean') throw new RangeError(`Bascule des flammes en nappes invalide : ${String(choice)}`);
    this.flameSheetsChoice = choice;
    if (this.disposed || this.deviceLost) return;
    const before = this.volume.flameSheets;
    this.volume.setFlameSheets(this.wantedFlameSheets(), params);
    if ((params || this.volume.flameSheets !== before) && !this.warming && !this.exportRun && (!this.running || this.paused)) this.renderFrame();
  }

  /** Rebuild the solver for another recipe (domain size changes). */
  setPreset(id: PresetId, domainScale = 1, steps = DEFAULT_DOMAIN_STEPS): void {
    this.domainScale = validateDomainScale(domainScale);
    this.domainSteps = validateDomainSteps(steps);
    this.build(getPreset(id), true);
  }

  /** Rebuild at another grid tier, keeping the recipe and camera. */
  setTier(tier: GridTier): void {
    if (tier === this.tier) return;
    if (this.disposed || this.warming) throw new Error('Changement de grille indisponible pendant le préchauffage ou après destruction.');
    this.tier = tier;
    this.build(this.preset, false);
  }

  get paddle(): FlameEngine['paddle'] { return this.scenePaddle; }

  /** C171.5: the variant of Bois on screen, null on the historical recipe. */
  get foyerMode(): FoyerMode | null { return this.foyerSession?.activeMode(this.preset) ?? null; }

  /** C176.2: logs that can be added to the fire on screen; null when the recipe has no place for them. */
  get logFeed(): { readonly count: number; readonly capacity: number; readonly falling: boolean; readonly lit: boolean } | null {
    const feed = this.foyerSession?.feed;
    return feed && feed.capacity > 0 ? { count: feed.count, capacity: feed.capacity, falling: feed.falling >= 0, lit: this.foyerSession.canLight(this.preset, this.solver.simulationTime) } : null;
  }

  /** C176.2: drop a log on the fire; it lands a third of a second later in simulated time. False when one is already falling. */
  addLog(): boolean {
    if (this.disposed || this.warming || this.exportRun || (this.hearthLighting?.phase ?? 'feu') !== 'feu') return false;
    return this.foyerSession?.feed.request() ?? false;
  }

  /** C213: where the fire of the logs stands, from the cold hearth to the kindling that catches; null on a recipe that cannot be laid cold. */
  get hearthLighting(): { readonly phase: LightingPhase; readonly growth: number; readonly damp: boolean } | null {
    const lighting = this.preset.burnCurve ? this.foyerSession?.lighting : undefined;
    return lighting ? { phase: lighting.phase, growth: lighting.growth, damp: lighting.damp >= LIGHTING.refuses } : null;
  }

  /** C213: fresh logs over dry kindling, waiting for a match. The scene starts again, its settings are kept. */
  layHearth(): boolean {
    if (this.disposed || this.warming || this.exportRun || !this.hearthLighting) return false;
    this.resetSimulation();
    this.foyerSession.reset(this.preset, true);
    this.syncBrushes();
    if (this.paused || !this.running) this.renderFrame();
    return true;
  }

  /** C213: a match to the kindling, after `wait` seconds; false unless the hearth is cold. */
  lightHearth(wait = 0): boolean {
    if (this.disposed || this.warming || this.exportRun) return false;
    return this.foyerSession?.lighting.strike(wait) ?? false;
  }

  /** C177: speed of the wood of the hearth against its flames; null without wood that burns by itself. */
  get woodPace(): number | null { return this.foyerSession && this.preset.burnCurve ? this.foyerSession.woodPace : null; }
  setWoodPace(pace: number): void { this.foyerSession?.setWoodPace(pace); }

  /** C177: the fireplace to watch. Slow wood, a log before the fire weakens, a camera that hardly moves; false without a hearth. */
  setHearthside(on: boolean): boolean {
    if (!on) {
      if (this.keeper.leave()) { this.setWoodPace(1); this.controls.enabled = !this.view; }
      return false;
    }
    if (this.disposed || this.woodPace === null || this.view || this.scenePaddle) return false;
    this.setToolInput(null);
    this.setAutoOrbit(false);
    this.setWoodPace(WOOD_PACE.slow);
    this.keeper.watch(this.camera, this.controls.target);
    this.controls.enabled = false;
    return true;
  }
  get hearthside(): boolean { return this.keeper.watching; }

  /** C171.5: variant of Bois used from the next build on (setPreset, configurePaddle); nothing changes before. */
  setFoyer(mode: FoyerMode | null): void { this.foyerSession?.setMode(mode); }

  /** C171.3/C185a: bench accessor kept for `c171-buches.mjs`. */
  get wetness(): WetnessState | undefined { return this.foyerSession?.wetness; }

  setMetalShape(shape: MetalShape) {
    const paddle = this.scenePaddle;
    if (!paddle || paddle.shape === shape || this.warming || this.disposed) return;
    this.paddleHeat?.dispose();
    paddle.setShape(shape);
    this.runoff = new PaddleRunoff();
    this.bindMetalHeat(paddle);
    this.solver.setMovingObstacle(paddle.body);
    if (!this.running || this.paused) this.renderFrame();
  }

  private bindMetalHeat(paddle: ScenePaddle) {
    const blade = paddle.mesh.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardNodeMaterial>;
    this.paddleHeat = createPaddleHeat(blade.material, this.solver, this.renderer, paddle.body, SIMULATION_DT, paddle.shape === 'barre');
    blade.material.needsUpdate = true;
    paddle.mesh.add(this.paddleHeat.steam);
  }

  configurePaddle(id: PresetId, tier: GridTier, enabled: boolean, pose?: PaddlePose | null, domainScale = this.domainScale, steps = this.domainSteps): void {
    if (this.disposed || this.warming) throw new Error('Reconstruction indisponible pendant le préchauffage ou après destruction.');
    const preset = getPreset(id);
    if (enabled && !presetSupportsPaddle(preset)) throw new Error('Choisir une recette compatible avec la palette.');
    this.domainScale = validateDomainScale(domainScale);
    this.domainSteps = validateDomainSteps(steps);
    this.tier = tier;
    this.build(preset, id !== this.presetId, enabled, pose === null ? undefined : pose ?? (enabled ? this.scenePaddle?.pose : undefined));
  }

  configurePlacedRecipe(recipe: PreparedRecipe, enabled: boolean, pose: PaddlePose | null, domainScale: number, steps: typeof DEFAULT_DOMAIN_STEPS): void {
    this.domainScale = domainScale;
    this.domainSteps = steps;
    this.tier = recipe.grid.tier;
    this.build(recipe.preset, recipe.preset.id !== this.presetId, enabled, pose ?? undefined, recipe);
  }

  resetSimulation(): void {
    this.playback?.stop();
    const exporting = this.exportRun;
    this.cancelExport('Planche annulée : la scène a été réinitialisée.');
    if (this.wetFuel) { this.wetFuel = undefined; this.solver.setWetBed(); this.syncBrushes(); }
    // C171.3/C171.4: a reset dries the logs and re-arms any preheated recipe.
    const added = this.foyerSession?.feed.count ?? 0;
    this.foyerSession?.reset(this.preset);
    this.hearth?.reset();
    this.keeper?.reset();
    this.wick?.reset();
    if (this.melt) { this.melt.reset(); this.followCandle(); }
    this.rescueRun = null;
    this.blownAt = null; this.blows = 0;
    this.fallsSeen?.clear(); if (this.landings) this.landings.length = 0;
    this.rescueCount = Number.NEGATIVE_INFINITY;
    this.smoulder(false);
    if (added > 0) this.solver.removeAddedLogs(this.occupancyWith(0), this.preset.props.length);
    this.placeAddedLogs();
    this.solver.reset();
    this.pyro?.reset();
    this.trail?.clear();
    this.reactive?.reset();
    this.paper?.fire.clear();
    if (this.runoff) this.runoff = new PaddleRunoff();
    this.paddleHeat?.reset();
    // C83: a reset re-arms the second-octave retries of the governor (guarded: CPU harnesses).
    if (this.qualityState) this.qualityState = rearmQualityRetries(this.qualityState);
    // C72: same jitter sequence after every reset (guarded: CPU harnesses have no renderer).
    this.volume?.resetSequence?.();
    this.embers?.reset();
    this.showStep = 0;
    this.carried?.reset();
    // C67: a reset clears the spells and their cooldowns.
    this.spellBook?.reset();
    this.spellStep = 0;
    if ((this.paused || !this.running) && !this.warming && !this.disposed) {
      this.solver.clearNow();
      this.embers?.clearNow();
      if (!this.running && !exporting) this.renderFrame();
    }
  }

  /**
   * C79 export clock. The interactive loop is suspended, not just paused: no
   * ordinary image, no governor, no view move until the end. The export view
   * (square, current direction; with `framing: 'fit'` the whole simulation
   * box), the look, the quality and the pressure cycles are frozen when it
   * starts: camera or render edits during an export are kept for the
   * interactive loop and never change the sheet. Each exported frame runs
   * `stepsPerFrame` normal steps (recipe, score, spells, tools), renders the
   * fire alone in the export target and reads it back: an explicit user
   * action, never part of the frame loop. A hidden tab waits. Abort, error,
   * rebuild, reset, device loss and dispose all end in the same `finally`;
   * the pause state never changes.
   */
  async exportFrames(request: FrameExportRequest): Promise<void> {
    const { frames, stepsPerFrame, size, signal, onFrame, onSteps } = request;
    if (this.deviceLost) throw new Error('Planche indisponible : le GPU a été perdu. Rechargez la page.');
    if (this.disposed || this.warming || this.exportRun) throw new Error('Planche indisponible pour le moment.');
    for (const [value, max] of [[frames, 256], [stepsPerFrame, 60], [size, 512]]) {
      if (!Number.isInteger(value) || value < 1 || value > max) throw new RangeError('Planche : demande hors bornes.');
    }
    if (request.framing !== undefined && request.framing !== 'fit' && request.framing !== 'view') throw new RangeError('Planche : cadrage inconnu.');
    signal?.throwIfAborted();
    const { solver, volume } = this;
    const view = this.exportView(request.framing ?? 'view');
    const pressureCycles = solver.pressureCycles;
    const resume = this.running;
    this.stop();
    const run = { resume, abort: new AbortController() };
    this.exportRun = run;
    const cancel = () => run.abort.abort(signal!.reason);
    signal?.addEventListener('abort', cancel, { once: true });
    let steps = 0;
    try {
      volume.beginExport(size);
      for (let index = 0; index < frames; index += 1) {
        await nextDisplayFrame(run.abort.signal);
        const current = solver.pressureCycles;
        solver.pressureCycles = pressureCycles;
        try {
          for (let step = 0; step < stepsPerFrame; step += 1) {
            this.stepSimulation();
            onSteps?.(++steps);
            // Cancelled from a step: no other step, no image, no readback.
            run.abort.signal.throwIfAborted();
          }
        } finally { solver.pressureCycles = current; }
        // C77: renderExport() bypasses renderVolume(): the embers take the export's frozen smoke.
        this.embers?.setExtinction(volume.exportSettings!.sootExtinction);
        volume.renderExport(solver.simulationTime, view);
        const pixels = await untilAborted(volume.readExport(), run.abort.signal);
        onFrame(pixels, index);
        run.abort.signal.throwIfAborted();
      }
    } catch (error) {
      // A readback that fails because the export was cancelled says so.
      run.abort.signal.throwIfAborted();
      throw error;
    } finally {
      signal?.removeEventListener('abort', cancel);
      // C127: after a device loss nothing is built for a request made during the export.
      volume.endExport(this.deviceLost);
      this.exportRun = null;
      this.accumulator = 0;
      if (run.resume) this.start();
    }
  }

  /**
   * C79: the square view of an export, from the current camera. First-person
   * recipes keep their view: from outside, their walls would hide the fire.
   */
  private exportView(framing: 'fit' | 'view'): ExportView {
    const camera = this.camera;
    camera.updateMatrixWorld();
    const forward = camera.getWorldDirection(new THREE.Vector3());
    const view: ExportView = {
      position: [camera.position.x, camera.position.y, camera.position.z], forward: [forward.x, forward.y, forward.z],
      fov: camera.fov, near: camera.near, far: camera.far,
    };
    if (framing === 'view' || this.view) return view;
    const { min, size } = this.solver.bounds;
    return fitBoxView(view, [min.x, min.y, min.z], [min.x + size.x, min.y + size.y, min.z + size.z]);
  }

  /** One normal simulated step: recipe, score, spells and tools, then the solver. Interactive loop and export alike. */
  private stepSimulation(): void {
    if (this.scenePaddle) this.solver.setMovingObstacle(this.scenePaddle.step(SIMULATION_DT));
    if (this.foyerSession) {
      this.keeper?.feed(this.preset, this.foyerSession, this.solver.simulationTime, () => this.addLog());
      if (this.solver.woodField) this.solver.setWoodRate(this.foyerSession.advanceWood(this.preset, SIMULATION_DT, this.solver.simulationTime));
    }
    this.advanceTools(SIMULATION_DT);
    this.solver.step(SIMULATION_DT);
    this.paddleHeat?.step(this.toolBrushes);
    if (this.house) this.advanceFalls();
    // C77: the embers follow the solver's step, on the interactive and the export clock alike.
    this.embers?.step(SIMULATION_DT);
  }

  private cancelExport(message: string): void {
    this.exportRun?.abort.abort(new DOMException(message, 'AbortError'));
  }

  /**
   * Render one composed frame now (photo, paused view). Advances nothing;
   * call after warmup(). Used with persistence/captureStill().
   */
  setDebugField(field: FieldView, scale = this.fieldScale): void {
    this.fieldView = field;
    this.fieldScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
    this.applyFieldView();
    if (this.paused) this.renderFrame();
  }

  private dropFlowArrows(): void {
    if (!this.flowArrows) return;
    this.scene.remove(this.flowArrows.mesh);
    this.flowArrows.dispose();
    this.flowArrows = null;
  }

  /** Field view uniforms; references scale with the recipe's height (visual, not calibrated). */
  private applyFieldView(): void {
    const volume = this.volume;
    if (!volume) return;
    const h = this.preset.worldHeight;
    const speed = h * 1.2;
    volume.debugField.value = this.fieldView ?? 0;
    if (this.flowRef) this.flowRef.value = speed;
    if (this.fieldView === 5 && !this.flowArrows && this.solver) {
      this.flowArrows = createFlowArrows(this.solver, this.flowRef);
      this.scene.add(this.flowArrows.mesh);
    } else if (this.fieldView !== 5 && this.flowArrows) this.dropFlowArrows();
    volume.debugScale.value = this.fieldScale ?? 1;
    (volume.debugRefs.value as THREE.Vector3).set(speed, speed / (h * 0.02), speed * h * 0.0005);
  }

  /** Where effects aimed at « the fire » land: the first recipe source, else low in the domain. */
  private fireCenter(): Vec3 {
    const source = this.preset.brushes.find(b => b.kind === 'fuel') ?? this.preset.brushes[0];
    // C211: the middle of a log, not its end.
    const end = source?.shape === 'capsule' ? source.b : source?.a;
    if (source && end) return [(source.a[0] + end[0]) / 2, (source.a[1] + end[1]) / 2 + this.preset.worldHeight * 0.03, (source.a[2] + end[2]) / 2];
    return [0, this.preset.worldHeight * 0.2, 0];
  }

  /** Visual detonation at `point` (default: the fire): fireball, blast, flash, shock ring, shake. */
  detonate(point: Vec3 = this.fireCenter()): void {
    if (this.disposed || this.warming) return;
    const h = this.preset.worldHeight, size = this.solver?.bounds.size;
    // C211: a ball as wide as the box would be cut flat on its faces.
    this.pyro.detonate(point, size ? Math.min(h, BLAST_LOOK.fit * Math.min(size.x, size.z)) : h, this.preset.blast, this.blows);
    if (this.preset.blast) { this.blownAt ??= this.solver.simulationTime; this.blows += 1; }
    if (this.metrics.fx) this.metrics.fx.blasts += 1;
    this.pendingIgnition?.push({ point: [point[0], 0, point[2]], radius: h * 0.3 });
    this.punch.flash = 0.8; this.punch.shake = 1; this.punch.shock = 0; this.punch.blast = 1; this.punch.thrown = 1;
    this.shockRing.position.set(point[0], point[1], point[2]);
  }

  /** Throw a chemical powder in the fire: a coloured flare for a few seconds. */
  throwPowder(id: PowderId, point: Vec3 = this.fireCenter()): void {
    const powder = POWDERS.find(entry => entry.id === id);
    if (!powder || this.disposed || this.warming) return;
    this.pyro.powder(point, this.preset.worldHeight);
    if (this.metrics.fx) this.metrics.fx.powders += 1;
    this.volume.powderColor.value.setRGB(...powderFlame(powder.color));
    this.powderTint.setRGB(...powderLight(powder.color));
    this.punch.powder = 1;
    this.punch.flash = Math.max(this.punch.flash, powder.flash);
  }

  get ambienceId(): AmbienceId { return this.ambience?.id ?? 'studio'; }
  get weatherId(): WeatherId { return this.weather?.id ?? 'aucune'; }

  /** Décor around the fire (visual only); a choice is kept across recipe changes, null follows the recipe. */
  setAmbience(choice: AmbienceId | null): void {
    this.ambienceChoice = choice;
    if (this.disposed || !this.ambience) return;
    const id = choice ?? this.preset.ambience ?? 'studio';
    if (id === this.ambience.id) return;
    this.ambience.apply(id, this.preset.worldHeight);
    if (this.paused && !this.warming) this.renderFrame();
  }

  /** Rain or snow (visual only), lit by the fire, with steam over the flames. */
  setWeather(id: WeatherId): void {
    if (this.disposed || !this.weather) return;
    const { min, size } = this.solver.bounds;
    this.weather.set(id, { min, size }, this.preset.worldHeight);
    if (this.paused && !this.warming) this.renderFrame();
  }

  /** Per frame: weather time, the fire that tints the drops, steam where drops meet flames. */
  private advanceWeather(dt: number): void {
    const weather = this.weather;
    const time = this.solver?.simulationTime ?? 0;
    // The décors move on the same clock and wind, with or without rain (grass, embers of the forge).
    if (weather) { weather.time.value = time; if (this.solver) weather.setWind(this.solver.effectiveWind); }
    if (!weather || weather.id === 'aucune') { this.weatherSteam?.update([], time); return; }
    const [fx, fy, fz] = this.fireCenter();
    const fire = Math.min(1.5, this.metrics.activity.fire);
    weather.fire.value.set(fx, fy + this.preset.worldHeight * 0.15, fz, fire);
    weather.fireColor.value.copy(this.fireLight.color);
    this.weatherPuffClock += dt;
    const every = weather.id === 'pluie' ? 0.12 : 0.3;
    if (fire > 0.2 && this.weatherPuffClock >= every) {
      this.weatherPuffClock = 0;
      const h = this.preset.worldHeight;
      const k = this.weatherPuffCount++;
      const angle = k * 2.39996, radius = h * 0.08 * ((k * 0.618) % 1);
      this.weatherPuffs[k % 16] = { x: fx + Math.cos(angle) * radius, y: fy + h * (0.1 + 0.15 * ((k * 0.37) % 1)), z: fz + Math.sin(angle) * radius, born: time, height: h * 0.25, phase: k * 2.39996 };
    }
    this.weatherSteam.update(this.weatherPuffs, time, fire);
  }

  private advanceEffects(dt: number, room: number): readonly FlameBrush[] {
    if (!this.pyro) return NO_BRUSHES;
    const h = this.preset.worldHeight;
    const c = this.fireCenter();
    const base = this.fireBase();
    const trail = this.trail, reactive = this.reactive;
    // Reactive props first: a burst plays through the pyro session this very step.
    // Burning gasoline at a canister's foot heats it too (bounded: 96 puddles × 3 canisters).
    const heatAt = trail && trail.burning > 0 ? (x: number, z: number) => {
      let boost = 0;
      for (const p of trail.points) if (p.state === 1 && Math.hypot(p.x - x, p.z - z) < h * 0.1) boost += 0.5;
      return Math.min(2, boost);
    } : undefined;
    const props = reactive ? reactive.update(dt, this.metrics.activity.fire, base, h, Math.max(0, room), heatAt) : null;
    if (props?.event) {
      const event = props.event;
      const point: Vec3 = event.kind === 'backdraft' ? [c[0], c[1] + h * 0.12, c[2]] : event.point;
      this.detonate(point);
      if (event.kind === 'backdraft') { this.punch.flash *= 0.4 + 0.6 * event.power; this.punch.shake *= 0.5 * event.power; if (this.metrics.fx) this.metrics.fx.backdrafts += 1; }
    }
    const out: FlameBrush[] = [...this.pyro.update(dt, Math.max(0, room))];
    for (const b of props?.brushes ?? []) if (out.length < room) out.push(b);
    if (trail && trail.points.length > 0) {
      const sources: TrailSource[] = this.pendingIgnition.splice(0);
      const smothered = (reactive?.state.smother ?? 0) > 0.8;
      if (this.metrics.activity.fire > 0.15 && !smothered) {
        // The recipe's own fuel lights the puddles around it (segments for logs and jets).
        for (const b of this.recipeBrushes) {
          if (b.kind !== 'fuel' || !b.enabled || b.a[1] > h * 0.35) continue;
          if (b.shape === 'capsule') sources.push({ point: b.a, b: b.b, radius: b.radius + h * 0.03 });
          else sources.push({ point: b.a, radius: (b.shape === 'box' ? Math.max(b.b[0], b.b[2]) : b.radius) + h * 0.03 });
        }
      }
      const aim = this.toolInput;
      if (aim?.active && (aim.tool === 'lance' || aim.tool === 'etincelle' || aim.tool === 'explosion')) sources.push({ point: aim.point, radius: h * 0.07 });
      // Keep a slot for the tools: the trail never fills the last one.
      const wasBurning = trail.burning > 0;
      out.push(...trail.update(dt, sources, h, Math.min(3, room - out.length - 1)));
      if (!wasBurning && trail.burning > 0 && this.metrics.fx) this.metrics.fx.ignitions += 1;
    } else this.pendingIgnition.length = 0;
    if (this.paper) {
      // Water and the bell weaken the fire the sheet receives; one slot stays free for the tools.
      const sources = this.wetFuel ? this.recipeBrushes.map((b) => this.wetFuel!.effective(b)) : this.recipeBrushes;
      const fire = (1 - this.metrics.activity.soaked) * (1 - (reactive?.state.smother ?? 0));
      out.push(...this.paper.fire.update(dt, sources, fire, Math.max(0, room - out.length - 1)));
    }
    if (this.foyerSession && this.keeper) {
      const time = this.solver.simulationTime, pop = this.keeper.crack(dt, this.preset, this.foyerSession, time), jet = this.keeper.jet(time);
      if (pop) this.embers?.crack(pop.point, pop.normal, pop.power);
      if (pop && this.metrics.fx) this.metrics.fx.saps = (this.metrics.fx.saps ?? 0) + 1;
      if (jet && room - out.length >= 2) out.push(jet);
    }
    return out;
  }

  /** Floor point under the middle of the recipe's fuel (capsule midpoints), for the reactive props. */
  private fireBase(): Vec3 {
    let x = 0, z = 0, n = 0;
    for (const b of this.preset.brushes) {
      if (b.kind !== 'fuel') continue;
      const capsule = b.shape === 'capsule';
      x += capsule ? (b.a[0] + b.b[0]) / 2 : b.a[0];
      z += capsule ? (b.a[2] + b.b[2]) / 2 : b.a[2];
      n += 1;
    }
    if (n === 0) { const c = this.fireCenter(); return [c[0], 0, c[2]]; }
    return [x / n, 0, z / n];
  }

  /** Floor point under the pointer (y = 0), inside the domain footprint. A near miss (within a fifth of the floor) lands on the border. */
  private pickFloor(ndcX: number, ndcY: number): Vec3 | null {
    const raycaster = (this.pickRaycaster ??= new THREE.Raycaster());
    raycaster.setFromCamera((this.pickNdc ??= new THREE.Vector2()).set(ndcX, ndcY), this.camera);
    const { origin, direction } = raycaster.ray;
    if (direction.y > -1e-4) return null;
    const t = -origin.y / direction.y;
    const { min, size } = this.solver.bounds;
    return clampToFloor(origin.x + direction.x * t, origin.z + direction.z * t, min.x, min.z, size.x, size.z);
  }

  /** Pour gasoline under the pointer; `start` opens a new stroke. False when off the floor or the trail is full. */
  pourFuel(ndcX: number, ndcY: number, start: boolean): boolean {
    if (this.disposed || this.warming || this.view) return false;
    const point = this.pickFloor(ndcX, ndcY);
    if (!point) return false;
    return this.trail.pour(point, this.preset.worldHeight, start);
  }

  endPour(): void { this.trail?.end(); }

  /** Outline the pourable floor (the simulated footprint) while the pour mode is on. */
  showPourZone(on: boolean): void {
    if (this.disposed || !this.trailMesh) return;
    const { min, size } = this.solver.bounds;
    this.trailMesh.showZone(on, min, size, this.preset.worldHeight);
  }

  clearFuelTrail(): void { this.trail?.clear(); }

  /** F01 trial: sheets alive; null when the trial is off or the recipe is not the log fire. */
  get paperSheets(): number | null { return this.paper && this.preset.id === 'bois' ? this.paper.fire.sheets.length : null; }

  /** F01 trial: a sheet flies from the viewer and leans on the logs. */
  throwPaper(): boolean {
    if (!this.paper || this.paperSheets === null || this.disposed || this.warming || this.exportRun) return false;
    const base = this.fireBase(), p = this.camera.position;
    return this.paper.fire.throw(base, Math.atan2(p.x - base[0], p.z - base[2]), this.preset.solids);
  }

  /** Put a reactive prop by the fire or take it away (lifting the bell may flare back). */
  setReactiveProp(id: ReactivePropId, on: boolean): void {
    if (this.disposed || this.warming || !this.reactive) return;
    const base = this.fireBase();
    const yaw = Math.atan2(this.camera.position.x - base[0], this.camera.position.z - base[2]);
    const event = this.reactive.set(id, on, yaw, base, this.preset.worldHeight);
    if (event?.kind === 'backdraft') {
      const c = this.fireCenter(), h = this.preset.worldHeight;
      this.detonate([c[0], c[1] + h * 0.12, c[2]]);
      this.punch.flash *= 0.4 + 0.6 * event.power;
      this.punch.shake *= 0.5 * event.power;
      if (this.metrics.fx) this.metrics.fx.backdrafts += 1;
    }
  }

  /** Put a canister on the floor under the pointer (three at most, inside the domain). */
  placeBidon(ndcX: number, ndcY: number): boolean {
    if (this.disposed || this.warming || this.view || !this.reactive) return false;
    const point = this.pickFloor(ndcX, ndcY);
    if (!point) return false;
    const yaw = Math.atan2(this.camera.position.x - point[0], this.camera.position.z - point[2]);
    return this.reactive.placeBidon(point, this.preset.worldHeight, yaw);
  }

  /** CPU snapshot for the workshop panel (no GPU state). */
  get workshop(): NonNullable<FlameEngine['workshop']> {
    const t = this.trail, r = this.reactive?.state;
    return {
      puddles: t?.points.length ?? 0, burning: t?.burning ?? 0, full: (t?.points.length ?? 0) >= 96,
      bidons: r?.bidons.length ?? 0, bidonHeat: r?.bidons.reduce((m, b) => Math.max(m, b.heat), 0) ?? 0,
      cloche: r?.cloche ?? 'absent', smother: r?.smother ?? 0,
      plaque: r?.plaque ?? 'absent', plateHeat: r?.plateHeat ?? 0,
    };
  }

  /** Decay of the punch, on simulated time (a pause freezes it). */
  private applyPunch(dt: number): void {
    const punch = this.punch;
    if (!punch || !this.volume) return;
    punch.flash *= Math.exp(-dt / 0.22);
    punch.shake *= Math.exp(-dt / 0.12);
    punch.powder *= Math.exp(-dt / 2.4);
    punch.blast *= Math.exp(-dt / BLAST_LOOK.seconds);
    punch.thrown *= Math.exp(-dt / 1.6);
    if (punch.blast < 1e-3) punch.blast = 0;
    if (punch.thrown < 1e-3) punch.thrown = 0;
    this.hiss = this.hiss > 1e-3 ? this.hiss * Math.exp(-dt / 0.25) : 0;
    if (punch.flash < 1e-3) punch.flash = 0;
    if (punch.shake < 1e-3) punch.shake = 0;
    if (punch.powder < 1e-3) punch.powder = 0;
    this.volume.flashGain.value = punch.flash;
    this.volume.powderAmount.value = powderHold(punch.powder);
    this.volume.blast.level = Math.max(punch.blast, 0.7 * Math.max(0, punch.powder * 4 - 3));
    this.volume.blast.edge = punch.thrown;
    if (this.fireField) {
      const amount = this.volume.powderAmount.value, tint = this.powderTint, soft = blastLight(punch.blast, punch.shock);
      this.fireField.color.setRGB(soft * (1 + (tint.r - 1) * amount), soft * (1 + (tint.g - 1) * amount), soft * (1 + (tint.b - 1) * amount));
    }
    const ring = this.shockRing;
    if (punch.shock < 1 && this.preset.blast) { punch.shock = Math.min(1, punch.shock + dt / 0.4); ring.visible = false; }
    else if (punch.shock < 1) {
      punch.shock = Math.min(1, punch.shock + dt / 0.4);
      const h = this.preset.worldHeight;
      ring.visible = true;
      ring.scale.setScalar(h * (0.05 + 0.75 * punch.shock));
      (ring.material as THREE.MeshBasicNodeMaterial).opacity = 0.35 * (1 - punch.shock) ** 2;
    } else ring.visible = false;
  }

  /** Simulated seconds per wall second (0.25 to 2); above 1 the substep budget still caps it. */
  get timeScale(): number { return this.speed ?? 1; }
  set timeScale(value: number) { this.speed = Number.isFinite(value) ? Math.max(MIN_TIME_SCALE, Math.min(2, value)) : 1; }

  /**
   * Cinema look: AgX tone mapping (highlights roll off instead of clipping to
   * flat white), film halation from the bloom, and a soft auto exposure driven
   * by the CPU fire estimate and the flash (no readback). Off restores ACES at
   * exposure 1: the reference images are unchanged.
   */
  setCinemaLook(on: boolean): void {
    if (this.disposed) return;
    this.cinema = on === true;
    this.renderer.toneMapping = this.cinema ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.cinemaExposure = 1;
    if (this.volume) { this.volume.halation.value = this.cinema ? 1 : 0; this.volume.gradeSaturation.value = this.cinema ? CINEMA_SATURATION : 1; }
  }
  get cinemaLook(): boolean { return this.cinema === true; }

  /** Slow automatic orbit around the target (off under reduced motion). */
  setAutoOrbit(on: boolean): void {
    if (this.disposed) return;
    this.controls.autoRotate = on === true && !this.motionPreference.matches && !this.view;
    this.controls.autoRotateSpeed = 1.2;
  }
  get autoOrbit(): boolean { return this.controls?.autoRotate === true; }

  /** Cinema auto exposure on wall time: brighter for a small flame, lower for a blaze or a flash. */
  private exposeCinema(interval: number): void {
    if (!this.cinema) return;
    const fire = Math.min(2, Math.max(0, this.metrics.activity.fire));
    const target = Math.max(0.55, Math.min(1.4, 1.05 / (0.6 + 0.4 * fire + 2 * (this.punch?.flash ?? 0))));
    this.cinemaExposure += (target - this.cinemaExposure) * (1 - Math.exp(-interval / 0.7));
    this.renderer.toneMappingExposure = this.cinemaExposure;
  }

  /** Paused only: one fixed simulation step, then one rendered frame. */
  stepOnce(): void {
    if (!this.paused || this.disposed || this.warming || this.exportRun) return;
    this.stepSimulation();
    this.metrics.simulationTime = this.solver.simulationTime;
    this.activity();
    this.renderFrame();
    for (const listener of this.listeners) listener(this.metrics);
  }

  renderFrame(): void {
    if (this.disposed || this.warming) throw new Error('Rendu ponctuel indisponible pendant le préchauffage ou après destruction.');
    if (this.exportRun) throw new Error('Rendu ponctuel indisponible pendant une planche.');
    if (this.view) this.placeView();
    else if (!this.scenePaddle || this.controls.enabled) this.controls.update();
    this.updateLights();
    this.renderVolume();
  }

  getCameraPose(): CameraPose {
    const p = this.camera.position;
    const t = this.controls.target;
    // C207: as if the candle had not melted, so that a pose saved now frames a new one.
    const up = this.candleDrop || 0;
    return { position: [p.x, p.y + up, p.z], target: [t.x, t.y + up, t.z], fov: this.camera.fov };
  }

  setCameraPose(pose: CameraPose): void {
    this.camera.position.set(...pose.position);
    this.controls.target.set(...pose.target);
    if (this.candleDrop) { this.camera.position.y -= this.candleDrop; this.controls.target.y -= this.candleDrop; }
    this.camera.fov = pose.fov;
    this.camera.updateProjectionMatrix();
    // C66: a first-person pose moves the eye (kept clear of solids) and sets the view.
    if (this.view) this.poseView(this.view);
    else this.controls.update();
  }

  /** C66: parameters of the first-person view, null for orbiting recipes. */
  get firstPerson(): FlameEngine['firstPerson'] { return this.preset.firstPerson ?? null; }

  /** C66: pointer offsets and keys of the first-person view; null stops walking and turning. */
  setFirstPersonInput(input: FirstPersonInput | null): void {
    const view = this.view;
    if (!view) return;
    const target = view.input;
    const finite = (value: number | undefined, limit: number) => Number.isFinite(value) ? Math.max(-limit, Math.min(limit, value!)) : 0;
    target.yaw = finite(input?.yaw, Math.PI);
    target.pitch = finite(input?.pitch, Math.PI / 2);
    target.move = finite(input?.move, 1);
    target.turn = finite(input?.turn, 1);
    target.tilt = finite(input?.tilt, 1);
  }

  /** C66: the pilot is lit by default; put out, the jet leaves cold and does not burn. */
  setCarriedPilot(lit: boolean): void { this.carriedPilotLit = lit === true; }
  get carriedPilot(): boolean { return this.carriedPilotLit; }

  /**
   * Apply explicit recipe overrides (scene document or Expert panel). Render
   * overrides also become the quality governor's ceiling; lightSteps rebuilds
   * the light pass. Call setPreset() first when the recipe changes.
   */
  applyOverrides(overrides: CoreOverrides): void {
    if (overrides.combustion) this.setCombustion(overrides.combustion);
    if (overrides.flow) this.setFlow(overrides.flow);
    if (overrides.render) this.setRenderParams(overrides.render);
  }

  /**
   * Shift the projected image up by `fraction` of the viewport height (0–0.4)
   * so UI bars at the bottom do not cover the fire. Pure projection offset:
   * orbit, picking and ray clipping keep using the same camera.
   */
  setFramingOffset(fraction: number): void {
    this.framingOffset = Math.min(0.4, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
    this.applyFraming();
  }

  /**
   * Held tool state from the UI (aim in world space, or null when idle). The
   * core advances the tool session once per simulated step, so ramps,
   * one-shot effects and release tails follow simulated time.
   */
  /** C206: the tool held on the scene at present, null when none acts. */
  get toolInUse(): ToolAim['tool'] | null { return this.toolInput?.active ? this.toolInput.tool : null; }

  setToolInput(input: ToolAim | null): void {
    this.toolInput = input ? { ...input, point: [...input.point], cameraForward: [...input.cameraForward] } : null;
  }

  setSimulationPlayback(playback: SimulationPlayback | null): void {
    if (playback === this.playback) return;
    this.playback = playback;
    if (playback) {
      // Discard any manual release tail or one-shot still buffered at takeover. A tool the
      // user still holds keeps its input: it starts again, as a new press, after the show.
      this.toolSession = createToolSession();
    this.pyro?.reset();
    }
    if (this.sessionBrushes.length === 0) return;
    const previous = this.sessionBrushes;
    this.sessionBrushes = NO_BRUSHES;
    const keep = (brush: FlameBrush) => !previous.includes(brush);
    this.toolBrushes = this.toolBrushes.filter(keep);
    this.stepBrushes.splice(0, this.stepBrushes.length, ...this.stepBrushes.filter(keep));
    this.solver.setBrushes(this.stepBrushes);
  }

  /** Transient brushes from tools (lance-flammes, eau, souffle…), replaced as a set. */
  setToolBrushes(brushes: readonly FlameBrush[]): void {
    const room = MAX_BRUSHES - this.preset.brushes.length;
    this.sessionBrushes = NO_BRUSHES;
    this.toolBrushes = brushes.slice(0, Math.max(0, room));
    this.syncBrushes();
  }

  setRenderParams(patch: Partial<FlameRenderParams>): void {
    this.volume.setParams(patch);
    // C83: a new step or scale ceiling restarts the governor from it, within the profile
    // bounds; an octave-only patch moves the octave ceiling and keeps the governed values.
    if (patch.raySteps !== undefined || patch.renderScale !== undefined) {
      this.qualityState = createQualityState(this.tier, {
        ...this.qualityState.ceiling,
        raySteps: patch.raySteps ?? this.qualityState.ceiling.raySteps,
        renderScale: patch.renderScale ?? this.qualityState.ceiling.renderScale,
        detailOctaves: patch.detailOctaves ?? this.qualityState.ceiling.detailOctaves,
      }, this.qualityState.bounds);
      this.applyQuality();
    } else if (patch.detailOctaves !== undefined) {
      this.qualityState = withOctaveCeiling(this.qualityState, patch.detailOctaves);
      this.applyQuality();
    }
    if (patch.lightDirection) this.updateKeyLight();
  }

  setCombustion(patch: Partial<CombustionParams>): void {
    // C202: a setting changed while the wick smokes waits for the flame.
    if (this.keptCombustion) this.keptCombustion = { ...this.keptCombustion, ...patch };
    this.solver.setCombustion(this.keptCombustion ? { ...patch, ...SMOULDER } : patch);
  }

  /** C202: the blown wick smokes with its own combustion, then gives the scene's back. */
  private smoulder(on: boolean): void {
    if (on === Boolean(this.keptCombustion)) return;
    if (on) {
      const own = this.solver.combustion;
      this.keptCombustion = Object.fromEntries(Object.keys(SMOULDER).map((key) => [key, own[key as keyof CombustionParams]]));
      this.solver.setCombustion(SMOULDER);
    } else {
      this.solver.setCombustion(this.keptCombustion!);
      this.keptCombustion = undefined;
    }
  }

  /** C202: whether the candle of the scene burns; null when the recipe has none. */
  get candle(): { readonly lit: boolean; readonly spent: boolean; readonly left: number } | null {
    return this.wick ? { lit: this.wick.lit, spent: this.melt?.spent ?? false, left: this.melt?.left ?? 1 } : null;
  }

  /** C202: a breath on the wick, from the camera. False without a lit candle. */
  blowCandle(): boolean { return !this.disposed && !this.warming && !this.exportRun && (this.wick?.blow() ?? false); }

  /** C202: light the wick again, dry; C207: of a new candle when the wax is all burnt. False without a candle or when it burns. */
  lightCandle(): boolean {
    if (this.disposed || this.warming || this.exportRun || !this.wick || this.wick.lit) return false;
    if (this.melt?.spent) { this.melt.reset(); this.followCandle(); }
    this.wick.light(this.solver.simulationTime);
    this.wetFuel?.dry();
    return true;
  }

  /** C203: the rescue of the house on screen (null: none under way), and whether this recipe has one. */
  get rescue(): RescueView | null { return this.rescueRun?.view ?? null; }
  get canRescue(): boolean { return Boolean(this.house); }

  /** C203: the fire starts again and the firebrands come. False without a house to save. */
  startRescue(): boolean {
    if (this.disposed || this.warming || this.exportRun || !this.house || !this.preset.rescue) return false;
    this.resetSimulation();
    this.rescueRun = new CabinRescue(this.preset.rescue);
    this.rescueCount = Number.NEGATIVE_INFINITY;
    return true;
  }

  /** C209: once per simulated step: what a lost house drops, and the knock of what lands. */
  private advanceFalls(): void {
    const time = this.solver.simulationTime;
    for (const id of this.rescueRun?.ruined(time) ?? []) this.solver.releaseGroup(this.preset.collapse?.findIndex((group) => group.id === id) ?? -1);
    for (let i = this.landings.length - 1; i >= 0; i -= 1) {
      const { at, power } = this.landings[i];
      if (time < at) continue;
      this.landings.splice(i, 1);
      this.punch.shake = Math.max(this.punch.shake, 0.1 + 0.3 * power);
      if (this.metrics.fx) this.metrics.fx.falls += 1;
    }
  }

  /**
   * C203: one count of the house, asked for by the page, never by a frame. At most one per
   * RESCUE.every simulated seconds; the answer of a rescue that is over or replaced is dropped.
   */
  async countHouse(): Promise<void> {
    const run = this.rescueRun, house = this.house, solver = this.solver, time = solver?.simulationTime, all = this.preset?.collapse?.length ?? 0;
    if (!house || this.disposed || this.deviceLost || this.exportRun || (run?.view.phase !== 'running' && this.fallsSeen.size >= all) || time - this.rescueCount < RESCUE.every) return;
    this.rescueCount = time;
    const row = await solver.readTally();
    // A reset in between starts another fire: this answer belongs to the one before.
    if (!row || run !== this.rescueRun || solver !== this.solver || this.disposed || solver.simulationTime < time) return;
    const { min } = solver.bounds, tally = readTallyRow(row, house.layout, house.whole, [min.x, min.y, min.z], solver.grid.cellSize);
    run?.judge(tally, time);
    tally.fellAt.forEach((at, g) => {
      if (at === null || this.fallsSeen.has(g)) return;
      this.fallsSeen.add(g);
      // Known before the pieces land, most of the time: the knock is then heard when it is seen.
      const lands = at + (this.rubble?.landing[g] ?? 0) - LANDING_LEAD;
      if (solver.simulationTime - lands < LATE_FALL) this.landings.push({ at: lands, power: Math.min(1, (this.rubble?.pieces.filter((piece) => piece.group === g).length ?? 0) / 30) });
    });
  }
  setGust(gust?: WindGust) { this.solver.gust = gust; }
  get effectiveWind() { return this.solver.effectiveWind; }
  setFlow(patch: Partial<FlowParams>): void { this.solver.setFlow(patch); }
  get renderParams(): Readonly<FlameRenderParams> { return this.volume.params; }
  get combustion(): Readonly<CombustionParams> { return this.keptCombustion ? { ...this.solver.combustion, ...this.keptCombustion } : this.solver.combustion; }
  get flow(): Readonly<FlowParams> { return this.solver.flow; }

  /**
   * C67: cast a spell of the grimoire from the next simulated step. The aim is
   * the caster (camera or eye) and the aimed point, world space. Returns a
   * refusal with a French message when the spell recharges, two spells are
   * active, the slots left by the recipe and its score over the spell's life
   * do not suffice, or the spell cannot fit there. Throws on a non-finite aim.
   */
  castSpell(id: SpellId, aim: SpellAim): SpellCastResult {
    if (!this.spellBook) throw new Error('Sorts indisponibles avant la construction de la recette.');
    return this.spellBook.cast(id, aim, this.spellStep, (steps) => MAX_BRUSHES - this.preset.brushes.length - this.showPeak(this.showStep, steps));
  }

  /** C67: most slots the score holds on steps [from, from + count). */
  private showPeak(from: number, count: number): number {
    const slots = this.showSlots;
    if (!slots) return 0;
    let peak = 0;
    for (let step = from, end = Math.min(slots.length, from + count); step < end; step += 1) peak = Math.max(peak, slots[step]);
    return peak;
  }

  /**
   * World point under a viewport position (normalised device coords) on the
   * vertical plane through the orbit target facing the camera; used to aim
   * tools. Returns null when the ray misses the domain.
   */
  pickWorld(ndcX: number, ndcY: number, water = false, bellows = false): Vec3 | null {
    const raycaster = (this.pickRaycaster ??= new THREE.Raycaster());
    const ndc = (this.pickNdc ??= new THREE.Vector2()).set(ndcX, ndcY);
    raycaster.setFromCamera(ndc, this.camera);
    if (water && this.scenePaddle) {
      const blade = raycaster.intersectObject(this.scenePaddle.mesh.children[0], false)[0];
      if (blade) return [blade.point.x, blade.point.y, blade.point.z];
    }
    const bed = this.preset?.brushes[0];
    if ((water || bellows) && bed?.id === 'nappe') {
      const { origin, direction } = raycaster.ray;
      const t = (bed.a[1] - origin.y) / direction.y;
      const x = origin.x + direction.x*t, z = origin.z + direction.z*t;
      if (t >= 0 && Math.abs(x-bed.a[0]) <= bed.b[0] && Math.abs(z-bed.a[2]) <= bed.b[2]) return [x, bed.a[1], z];
    }
    // C176.3: aim bellows onto the drawn log surface first when combustible wood is active.
    if (bellows && this.solver?.woodField) {
      const pick = this.pickSurface(ndcX, ndcY);
      if (pick?.kind === 'bois') return pick.point;
    }
    const normal = (this.pickNormal ??= new THREE.Vector3());
    this.camera.getWorldDirection(normal);
    normal.y = 0;
    if (normal.lengthSq() < 1e-8) normal.set(0, 0, -1);
    normal.normalize();
    const plane = (this.pickPlane ??= new THREE.Plane()).setFromNormalAndCoplanarPoint(normal, this.controls.target);
    const hit = raycaster.ray.intersectPlane(plane, (this.pickHit ??= new THREE.Vector3()));
    if (!hit) return null;
    const { min, size } = this.solver.bounds;
    const max = (this.pickMax ??= new THREE.Vector3()).copy(min).add(size);
    hit.clamp(min, max);
    return [hit.x, hit.y, hit.z];
  }

  /** C170.1: revision of the built scene; a pick from another revision is stale. */
  get surfaceRevision(): number { return this.sceneRevision; }

  /**
   * C170: recipes with wood to wet (logs, burning props, the Brasier bed, the
   * palette) aim water at their surfaces; the others keep the historical aim
   * of pickWorld, so a torch or a candle flame can still be doused.
   */
  get waterAimsAtSurfaces(): boolean {
    return Boolean(this.scenePaddle) || this.preset.brushes[0]?.id === 'nappe'
      || this.preset.props.some((prop) => prop.model === 'buche' || prop.solid.combustible);
  }

  private surfaces(): SurfacePicker {
    if (!this.surfacePicker) {
      const { min, size } = this.solver.bounds;
      this.surfacePicker = new SurfacePicker([
        ...this.preset.props.map((prop) => ({ solid: prop.solid, model: prop.model })),
        ...(this.preset.reserveLogs ?? []).slice(0, this.foyerSession?.feed.count ?? 0).map((solid) => ({ solid, model: 'buche' as const })),
      ],
        { y: min.y, min: [min.x, min.y, min.z], max: [min.x + size.x, min.y + size.y, min.z + size.z] }, this.sceneRevision);
    }
    return this.surfacePicker;
  }

  /**
   * C170.1: first drawn surface under a viewport position (wood, other props,
   * floor of the domain), or null when the ray leaves the domain without one.
   */
  pickSurface(ndcX: number, ndcY: number): SurfacePick | null {
    const raycaster = (this.pickRaycaster ??= new THREE.Raycaster());
    raycaster.setFromCamera((this.pickNdc ??= new THREE.Vector2()).set(ndcX, ndcY), this.camera);
    const { origin, direction } = raycaster.ray;
    return this.surfaces().pick([origin.x, origin.y, origin.z], [direction.x, direction.y, direction.z]);
  }

  /**
   * C170: water aim. The palette blade and the Brasier bed keep their own
   * surfaces; elsewhere the drawn surface under the pointer, then the first
   * contact of a pour from the rose above it. C214: on the flames, the wood
   * right under them. Null: nothing to wet.
   */
  pickWater(ndcX: number, ndcY: number): WaterAim | null {
    const height = this.preset.worldHeight;
    const radius = height * WATER_BRUSH.radius * (this.house ? RESCUE.water : 1);
    const raycaster = (this.pickRaycaster ??= new THREE.Raycaster());
    raycaster.setFromCamera((this.pickNdc ??= new THREE.Vector2()).set(ndcX, ndcY), this.camera);
    const { origin, direction } = raycaster.ray;
    const flat = (id: string, kind: SurfacePick['kind'], point: THREE.Vector3, normal: Vec3): WaterAim => {
      const pick: SurfacePick = { id, kind, point: [point.x, point.y, point.z], local: [point.x, point.y, point.z], normal,
        distance: point.distanceTo(origin), revision: this.sceneRevision };
      return this.planned({ aim: pick, impact: pick, blocked: false, radius });
    };
    if (this.scenePaddle) {
      const blade = raycaster.intersectObject(this.scenePaddle.mesh.children[0], false)[0];
      if (blade) return flat('palette', 'obstacle', blade.point, [0, 1, 0]);
    }
    const bed = this.preset.brushes[0];
    if (bed?.id === 'nappe' && Math.abs(direction.y) > 1e-9) {
      const t = (bed.a[1] - origin.y) / direction.y;
      const point = origin.clone().addScaledVector(direction, t);
      if (t >= 0 && Math.abs(point.x - bed.a[0]) <= bed.b[0] && Math.abs(point.z - bed.a[2]) <= bed.b[2]) return flat('nappe', 'bois', point, [0, 1, 0]);
    }
    const surfaces = this.surfaces();
    const from: Vec3 = [origin.x, origin.y, origin.z], along: Vec3 = [direction.x, direction.y, direction.z];
    const drawn = surfaces.pick(from, along), aim = drawn ?? surfaces.underFlames(from, along, height * 0.6);
    if (!aim) return null;
    const result = this.waterJet === 'arrosoir' ? surfaces.pour(aim, height * SPRAY_ROSE_HEIGHT, radius) : this.planned({ aim, impact: aim, blocked: false, radius });
    return drawn ? result : { ...result, throughFlames: true };
  }

  /**
   * C170.3: the arc from a visible spout to the aim, cut at its first contact.
   * Kept a little while so the drawn water can find it again from the point of
   * the tool input (the impact) while the pour is held or fading.
   */
  private planned(result: WaterAim): WaterAim {
    if (this.waterJet === 'arrosoir') return result;
    const camera = this.camera;
    camera.updateMatrixWorld();
    const right = (this.pourRight ??= new THREE.Vector3()).setFromMatrixColumn(camera.matrixWorld, 0);
    const probe = (this.pourProbe ??= new THREE.Vector3());
    const plan = planPour(this.surfaces(), result.aim, {
      right: [right.x, right.y, right.z],
      project: (p) => { probe.set(p[0], p[1], p[2]).project(camera); return [probe.x, probe.y, probe.z]; },
    });
    this.pourPlans.unshift(plan);
    if (this.pourPlans.length > 16) this.pourPlans.length = 16;
    return { aim: result.aim, impact: plan.impact, blocked: plan.blocked, radius: result.radius, plan };
  }

  /** C170.3: the arc whose impact is the point of a water brush, with its drop lanes. */
  private pourFor(point: readonly number[]): { plan: PourPlan; lanes: PourLanes } | null {
    const same = (plan: PourPlan) => plan.impact.point[0] === point[0] && plan.impact.point[1] === point[1] && plan.impact.point[2] === point[2];
    if (this.drawnPour && same(this.drawnPour.plan)) return this.drawnPour;
    const plan = this.pourPlans.find(same);
    if (!plan) return null;
    const lanes = pourLanes(this.surfaces(), plan, this.preset.worldHeight * WATER_BRUSH.radius);
    return (this.drawnPour = { plan, lanes });
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private build(requested: FlamePreset, applyCamera = true, paddleEnabled = Boolean(this.scenePaddle) && presetSupportsPaddle(requested), paddlePose?: PaddlePose, prepared?: PreparedRecipe): void {
    if (this.disposed || this.warming) throw new Error('Reconstruction indisponible pendant le préchauffage ou après destruction.');
    // C171.1: a placed document keeps its own recipe; otherwise `?foyer=` replaces Bois.
    // C171.5: so does a scene with the paddle (not combined with burning wood).
    const preset = this.foyerSession ? this.foyerSession.resolvePreset(requested, Boolean(prepared), paddleEnabled) : requested;
    const grid = prepared?.grid ?? createGridSpec(this.tier, preset.worldHeight * (this.domainScale ?? 1), preset.aspect, this.domainSteps);
    // C62: an invalid score throws here, before anything is released or allocated.
    const showSession = preset.show
      ? createShowSession(preset.show, showDomain(grid.worldSize), MAX_BRUSHES - preset.brushes.length, SIMULATION_DT)
      : null;
    this.playback?.stop();
    this.cancelExport('Planche annulée : la scène a changé.');
    this.warmupPromise = undefined;
    this.dropFlowArrows();
    this.volume?.dispose();
    this.embers?.dispose();
    this.embers = null;
    this.solver?.dispose();
    this.runoffMesh?.dispose();
    this.runoffMesh = undefined;
    this.runoff = undefined;
    this.paddleHeat?.dispose();
    this.paddleHeat = undefined;
    this.scenePaddle?.dispose();
    this.scenePaddle = null;
    this.wetFuel = undefined;
    this.coalBed?.dispose();
    this.hearth?.dispose();
    this.hearth = undefined;
    this.cabin?.dispose();
    this.cabin = undefined;
    this.candleLook?.dispose();
    this.candleLook = undefined;
    this.keptCombustion = undefined;
    this.rescueRun = null;
    this.blownAt = null; this.blows = 0;
    this.fallsSeen?.clear(); if (this.landings) this.landings.length = 0;
    this.rescueCount = Number.NEGATIVE_INFINITY;
    this.wick = preset.candle ? new CandleWick(preset.brushes, preset.worldHeight) : undefined;
    // C207: another grid keeps the candle as it has melted; another recipe, or a reset, gives a new one.
    if (this.candleDrop) { this.camera.position.y += this.candleDrop; this.controls.target.y += this.candleDrop; }
    this.candleDrop = 0; this.meltedSolid = 0; this.obstacleMask = null; this.shadedRim = -1;
    this.melt = preset.candle ? (this.preset?.candle === preset.candle && this.melt ? this.melt : new CandleMelt(preset.candle)) : undefined;
    // C170.1: a rebuilt scene invalidates every earlier aim.
    this.surfacePicker?.dispose();
    this.surfacePicker = undefined;
    this.sceneRevision += 1;
    this.pourPlans = [];
    this.drawnPour = undefined;
    this.coalBed = preset.id === 'brasier' ? createCoalBed(preset.brushes[0]) : undefined;
    if (this.coalBed) {
      this.coalBed.update(undefined,0);
      this.scene.add(this.coalBed.mesh);
    }
    this.preset = preset;
    // C52: only recipes with combustible solids get a wood box (and its passes).
    // C53: collapse groups bring their own layout, whose box includes the debris.
    const layout = prepared?.fuel ? prepared.fuel.collapse : preset.solidFuel && preset.collapse
      ? buildCollapseLayout(grid, preset.solids, preset.collapse, { ...DEFAULT_SOLID_FUEL, ...preset.solidFuel }.woodLoad)
      : null;
    const woodBox = prepared?.fuel ? prepared.fuel.woodBox : layout ? layout.box : preset.solids.some((solid) => solid.combustible)
      ? woodBoxOf(grid.dims, rasterizeCombustible(grid, [0, 0, 0], preset.solids), preset.reserveLogs?.map((log) => rasterizeSolids(grid, [0, 0, 0], [log])))
      : null;
    // C209: how every group falls, worked out once (rubble.ts).
    this.rubble = layout && preset.collapse ? buildRubble(preset.solids, preset.collapse) : null;
    const collapse = layout && preset.collapse ? { layout, groups: preset.collapse, puffs: collapsePuffs(preset.collapse.length, this.rubble!.knocks, this.rubble!.landing) } : null;
    this.house = layout && preset.rescue ? { layout, whole: initialTally(layout, { ...DEFAULT_SOLID_FUEL, ...preset.solidFuel }.woodLoad) } : null;
    // C171.3: one wetness grid per C55 log of a combustible recipe (none in the catalogue).
    const wetness = this.foyerSession?.configureForBuild(preset, Boolean(woodBox));
    this.solver = new FlameSolver({ renderer: this.renderer, grid, boundary: preset.boundary, woodBox, woodVapour: preset.solidFuel?.vapourSpread, wallWater: Boolean(preset.solidFuel?.soakRate), collapse, movingObstacle: paddleEnabled, wetness,
      emptyPressureDomain: preset.id === 'brasier' && this.tier === 'M' });
    this.solver.setEmptyPressureEnabled(this.renderProfileId === 'detailed' || this.renderProfileId === 'ultra');
    if (paddleEnabled) {
      this.runoff = new PaddleRunoff();
      this.scenePaddle = new ScenePaddle(grid, paddlePose, createGridSpec(this.tier, preset.worldHeight, preset.aspect).worldSize);
      this.bindMetalHeat(this.scenePaddle);
      this.scene.add(this.scenePaddle.mesh);
      this.solver.setMovingObstacle(this.scenePaddle.body);
    }
    this.solver.setCombustion(preset.combustion);
    this.solver.setFlow(preset.flow);
    if (preset.solidFuel) this.solver.setSolidFuel(preset.woodCell ? onFinerCells(preset.solidFuel, grid.cellSize, preset.woodCell) : preset.solidFuel);
    this.recipeMask = prepared?.mask;
    this.solver.setSolidMask(this.recipeMask ?? rasterizeSolids(grid, [0, 0, 0], preset.solids));
    const embers = preset.embers?.rate
      ? new FlameEmbers({ renderer: this.renderer, solver: this.solver, brushes: preset.emberSource ? [preset.emberSource] : preset.brushes, params: preset.embers,
        obstacle: this.solver.movingObstacleCoverage, sap: preset.burnCurve !== undefined,
        ...(this.rubble && preset.collapse ? { burst: { plan: planBurst(this.rubble, preset.collapse), view: this.solver.collapseView! } } : {}) })
      : null;
    this.embers = embers;
    this.volume = new FlameVolumeRenderer({
      renderer: this.renderer,
      solver: this.solver,
      scene: this.scene,
      camera: this.camera,
      params: preset.render,
      stableDetailPhase: preset.id === 'torche' || preset.id === 'bois' ? 'all' :
        preset.id === 'brasier' && this.tier === 'M' ? 'lattice' : undefined,
      ...(embers ? { extraRadiance: (context) => embers.radiance(context) } : {}),
    });
    this.applyFieldView();
    // The cinema look survives a rebuild (the halation uniform is the new volume's).
    this.volume.halation.value = this.cinema ? 1 : 0;
    this.volume.gradeSaturation.value = this.cinema ? CINEMA_SATURATION : 1;
    if (this.weather && this.weather.id !== 'aucune') this.weather.set(this.weather.id, this.solver.bounds, preset.worldHeight);
    if (this.floorMesh) this.bindFloorShadow();
    // Ambience and weather follow the new recipe's size (the clearing reads the shadow bound above).
    if (this.ambience) this.ambience.apply(this.ambienceChoice ?? preset.ambience ?? 'studio', preset.worldHeight);
    // C125: a new field, so a new light (guarded: CPU harnesses build a core without the constructor).
    if (this.fireLight) {
      if (this.fireField) this.scene.remove(this.fireField);
      this.fireField = new FireFieldLight(this.volume.decorLight, 1, this.flameShadows);
      this.scene.add(this.fireField);
    }
    if (this.renderProfileId && this.renderProfileId !== 'balanced') {
      const spec = RENDER_PROFILES[this.renderProfileId];
      const baseRender: FlameRenderParams = { ...DEFAULT_RENDER, ...preset.render };
      this.solver.maccormack = spec.maccormack;
      this.solver.pressureCycles = spec.pressureCycles;
      this.volume.setBloomScale(spec.bloomScale);
      this.volume.setParams(resolveProfileRenderPatch(this.renderProfileId, baseRender, preset.id));
    }
    this.applyFireLightModel();
    this.applyHeatHaze();
    this.applyDetailNoise();
    if (this.wantedSmokeLook() && !this.deviceLost) this.volume.setSmokeLook(true);
    // The settings of the recipe are given even while off: the button may turn them on later.
    if (!this.deviceLost) this.volume.setFlameSheets(this.wantedFlameSheets(), recipeSheets(preset));
    this.qualityState = createQualityState(this.tier, {
      raySteps: this.volume.params.raySteps, renderScale: this.volume.params.renderScale,
      pressureCycles: this.solver.pressureCycles >= 2 ? 2 : 1, detailOctaves: this.volume.params.detailOctaves,
    }, profileQualityBounds(this.renderProfileId));
    this.applyQuality();
    this.toolBrushes = [];
    this.toolSession = createToolSession();
    this.pyro?.reset();
    this.trail?.clear();
    this.reactive?.clear();
    this.paper?.fire.clear();
    this.sessionBrushes = NO_BRUSHES;
    this.showSession = showSession;
    this.showStep = 0;
    this.showSlots = preset.show ? scoreOccupancy(preset.show, SIMULATION_DT) : null;
    this.spellBook = createSpellBook(createSpellSpace(showDomain(grid.worldSize), preset.solids), SIMULATION_DT);
    this.spellStep = 0;
    this.syncBrushes();
    this.extraProps.clear();
    this.buildProps(preset);
    this.updateKeyLight();
    // C66 scene lights per recipe (guarded: CPU harnesses build a core without the constructor).
    this.moon = 0;
    if (this.hemisphereLight) this.hemisphereLight.intensity = preset.sceneLight?.hemisphere ?? 0.25;
    this.keyLight.intensity = preset.sceneLight?.key ?? 0.35;
    this.keyLight.color.setHex(preset.sceneLight?.keyColor ?? KEY_LIGHT);
    // C66: first-person recipes own the camera; orbit controls are idle there.
    const wasFirstPerson = Boolean(this.view);
    this.view = null;
    this.carried = null;
    if (this.nozzleProp) this.scene.remove(this.nozzleProp);
    if (applyCamera) {
      this.camera.position.set(...preset.camera.position);
      this.camera.fov = preset.camera.fov;
      this.controls.target.set(...preset.camera.target);
      this.camera.near = preset.worldHeight / 200;
      this.camera.far = preset.worldHeight * 60;
      this.camera.updateProjectionMatrix();
      if (!preset.firstPerson) this.controls.update();
    }
    if (preset.firstPerson) {
      const { min, size } = this.solver.bounds;
      const space = createFirstPersonSpace({ min: [min.x, min.y, min.z], max: [min.x + size.x, min.y + size.y, min.z + size.z] }, preset.solids, preset.firstPerson);
      const [ex, ey, ez] = preset.camera.position;
      this.view = {
        space, eye: [ex, ey, ez], heading: 0, pitch: 0, forward: [1, 0, 0], right: [0, 0, 1], up: [0, 1, 0],
        input: { yaw: 0, pitch: 0, move: 0, turn: 0, tilt: 0 },
      };
      this.carried = createCarriedSession(space);
      this.carriedPilotLit = true;
      this.controls.enabled = false;
      this.nozzleProp.visible = true;
      this.scene.add(this.nozzleProp);
      // Current pose (recipe camera, or the kept one on a tier change) becomes the eye.
      this.poseView(this.view);
    } else if (wasFirstPerson) this.controls.enabled = true;
    this.accumulator = 0;
    this.metrics = { ...this.metrics, carried: this.carried?.state ?? null, spells: this.spellBook.state, show: showSession?.locate(0, { step: 0, beat: 0, tableau: '', ended: false }) ?? null, preset: preset.id, tier: this.tier, dims: grid.dims, dispatchesPerStep: this.solver.dispatchesPerStep, quality: this.qualityState };
  }

  /** C171.1/C185a: the recipe brushes of this step (the preset's own array without priming). */
  private get recipeBrushes(): readonly FlameBrush[] {
    if (this.wick) return this.wick.brushes;
    if (this.rescueRun) return this.rescueRun.source(this.preset.brushes);
    if (this.preset.spin || this.blownAt != null) return this.stagedBrushes();
    return this.foyerSession ? this.foyerSession.recipeBrushes(this.preset) : this.preset.brushes;
  }

  /** C212: the brushes a recipe moves or changes by itself, worked out once per simulated instant. */
  private stagedBrushes(): readonly FlameBrush[] {
    const time = this.solver.simulationTime, staged = this.staged, { spin, blast, brushes } = this.preset, blown = this.blownAt;
    if (staged.time === time && staged.of === this.preset && staged.blown === blown) return staged.brushes;
    staged.time = time; staged.of = this.preset; staged.blown = blown;
    staged.brushes = blown !== null && blast ? aftermath(blast, time - blown) : spin ? spinBrushes(brushes, spin, time) : brushes;
    return staged.brushes;
  }

  /** C176.2: grid occupancy of the recipe with its first `count` added logs. */
  private occupancyWith(count: number): Uint8Array {
    return rasterizeSolids(this.solver.grid, [0, 0, 0], [...this.preset.solids, ...(this.preset.reserveLogs ?? []).slice(0, count)]);
  }

  /** C176.2: the falling log lands on a simulated step: its cells, its obstacle and its aim appear together. */
  private advanceLogFeed(dt: number): void {
    const feed = this.foyerSession?.feed;
    if (!feed || feed.capacity === 0) return;
    const time = this.solver.simulationTime;
    const slot = feed.step(dt, this.foyerSession.clock(time), this.foyerSession.canLight(this.preset, time));
    if (slot < 0) return;
    const first = this.preset.props.length;
    const wet = this.foyerSession.wetness;
    if (wet) {
      wet.wetness.clearLog(first + slot);
      if (wet.wetness.sync()) wet.map.needsUpdate = true;
    }
    this.solver.addLog(slot, this.occupancyWith(feed.count), first + feed.count);
    // C170.1: every earlier aim is stale; the next one sees the new log.
    this.surfacePicker?.dispose();
    this.surfacePicker = undefined;
    this.sceneRevision += 1;
    this.pourPlans = [];
    this.drawnPour = undefined;
    if (this.metrics.fx) this.metrics.fx.logs += 1;
    if (this.punch) this.punch.shake = Math.max(this.punch.shake, 0.12);
  }

  /** C213: the match and the kindling, with what the tools did on the step before. */
  private advanceLighting(dt: number): void {
    const session = this.foyerSession, lighting = session?.lighting;
    if (!lighting || lighting.phase === 'feu') return;
    const { strikes, phase } = lighting;
    session.stepLighting(this.preset, dt, this.solver.simulationTime, this.sessionBrushes ?? NO_BRUSHES);
    if (this.metrics.fx) this.metrics.fx.matches += lighting.strikes - strikes;
    // The kindling that catches is dry again, whatever water the hearth got before.
    if (lighting.phase === 'prend' && phase !== 'prend') this.wetFuel?.dry();
  }

  /** C176.2: once per image, the added logs where they are (the falling one above its place). */
  private placeAddedLogs(): void {
    const feed = this.foyerSession?.feed;
    if (!feed || !this.addedLogs?.length) return;
    this.addedLogs.forEach((mesh, slot) => {
      const falling = feed.falling === slot;
      mesh.visible = falling || slot < feed.count;
      mesh.position.y = mesh.userData.restY + (falling ? feed.height : 0);
    });
  }

  private advanceTools(dt: number): void {
    this.advanceLogFeed(dt);
    this.advanceLighting(dt);
    const primed = this.foyerSession?.updatePriming(this.preset, this.solver.simulationTime) ?? false;
    this.foyerSession?.dry(dt);
    const scriptedAim = this.playback?.sample(dt);
    // The sample may end playback. Resume manual inputs on that same step.
    const playback = this.playback;
    const aim = playback ? scriptedAim : this.toolInput;
    const input = this.toolStepInput;
    input.tool = aim?.tool ?? 'none';
    input.radiusScale = playback ? undefined : this.toolRadiusScales?.[input.tool];
    // C171.3b: on a log with a water trace, the water cools only around its impact.
    input.waterQuench = this.house ? RESCUE.water : this.foyerSession?.waterQuenchScale;
    input.active = aim?.active ?? false;
    input.point = aim?.point ?? IDLE_POINT;
    input.cameraForward = aim?.cameraForward ?? IDLE_FORWARD;
    input.domainHeight = this.preset.worldHeight;
    // C202: the breath of the button, on the wick, unless the hand already does something.
    if (this.wick?.puffing && !input.active) {
      this.camera.getWorldDirection(this.puffForward);
      input.tool = 'souffle'; input.active = true; input.point = this.wick.point; input.radiusScale = undefined;
      input.cameraForward = [this.puffForward.x, this.puffForward.y, this.puffForward.z];
    }
    // C62: the score goes first; tools get what it leaves on this step.
    const show = this.advanceShow();
    // C67: then the spells, in the slots the score leaves (reserved at cast time).
    const spells = this.advanceSpells();
    // C66: then the carried tool (pilot, jet), only in first-person recipes.
    const carried = this.advanceCarried(dt, MAX_BRUSHES - this.preset.brushes.length - show.length - spells.length);
    // Pyrotechnics (detonation, powders) and later CPU effects take the room the score, spells and carried tool leave.
    let fx = this.advanceEffects(dt, MAX_BRUSHES - this.preset.brushes.length - show.length - spells.length - carried.length);
    // C203: the firebrands, with the water of the step before.
    if (this.rescueRun) fx = [...this.rescueRun.step(dt, this.solver.simulationTime, this.sessionBrushes, input.active && input.tool === 'eau'), ...fx].slice(0, MAX_BRUSHES - this.preset.brushes.length - show.length - spells.length - carried.length - 1);
    input.room = MAX_BRUSHES - this.preset.brushes.length - show.length - spells.length - carried.length - fx.length;
    // Remember the old count before the borrowed session buffer is overwritten:
    // the last release step must remove stale tool slots from the solver too.
    const previousCount = this.toolBrushes.length;
    const brushes = (playback?.tools ?? this.toolSession).updateReused(dt, input);
    if (this.solver.woodField) {
      const souffle = brushes.find((b) => b.id === 'outil-souffle' && b.enabled && b.strength > 0);
      if (souffle) {
        const h = this.preset.worldHeight;
        const intensity = Math.min(1, souffle.strength / (h * 25));
        this.solver.setWoodBellows?.(souffle.a, Math.min(souffle.radius, h * 0.25), Math.min(souffle.softness, h * 0.15), intensity);
        this.foyerSession?.noteBellows(intensity, dt);
      } else {
        this.solver.setWoodBellows?.(null);
        this.foyerSession?.noteBellows(0, dt);
      }
    }
    this.foyerSession?.depositWater(brushes, dt, (point) => this.pourFor(point)?.plan.impact);
    this.hearth?.step(dt, this.foyerSession.hearthLevel(this.preset, this.solver.simulationTime), brushes);
    this.sessionBrushes = brushes;
    if (this.metrics.fx) this.toolEar(this.metrics.fx, brushes, input.domainHeight);
    const runoff = this.runoff;
    if (runoff && this.scenePaddle) runoff.step(this.scenePaddle.body, brushes.find(b => b.id === 'outil-eau'), dt, input.domainHeight);
    if (!primed && !this.wick && !this.rescueRun && !this.preset.spin && !this.preset.blast && !runoff?.impacts.length && brushes.length === 0 && show.length === 0 && spells.length === 0 && carried.length === 0 && fx.length === 0 && previousCount === 0) return;
    let transient = brushes;
    if (show.length > 0 || spells.length > 0 || carried.length > 0 || fx.length > 0) {
      // Light and activity read toolBrushes: the score and the spells count as transient brushes.
      const merged = this.transientBrushes;
      let slot = 0;
      for (let i = 0; i < show.length; i += 1) merged[slot++] = show[i];
      for (let i = 0; i < spells.length; i += 1) merged[slot++] = spells[i];
      for (let i = 0; i < carried.length; i += 1) merged[slot++] = carried[i];
      for (let i = 0; i < fx.length; i += 1) merged[slot++] = fx[i];
      for (let i = 0; i < brushes.length; i += 1) merged[slot++] = brushes[i];
      merged.length = slot;
      transient = merged;
    }
    this.toolBrushes = transient;
    // C202: breath, sparks and flames of every origin act on the wick.
    if (this.wick) {
      const lit = this.wick.lit;
      this.stepCandle(dt, transient);
      this.wick.step(dt, this.solver.simulationTime, transient);
      this.wickDrops = transient.some((b) => b.kind === 'quench' && b.enabled) ? 0 : this.wickDrops + dt;
      // The wick itself remembers that it is out; lit, it dries soon after the last drop.
      if (!lit || !this.wick.lit || this.wickDrops >= CANDLE_WICK.dry) this.wetFuel?.dry();
      this.smoulder(!this.wick.lit && this.wick.smoking(this.solver.simulationTime));
    }
    const combined = this.stepBrushes;
    let count = 0;
    if (!this.wetFuel && brushes.some(b => b.kind === 'quench')) this.wetFuel = new WetFuel();
    // C203, C211: on wood that burns by itself (house, logs of the home scene), water turns to steam where it lands.
    const poured = this.wetFuel && brushes.find((b) => b.id === 'outil-eau' && b.enabled && b.strength > 0);
    if (poured) {
      const [fx, , fz] = this.fireBase();
      const rescue = this.rescueRun, hottest = rescue?.view.hottest;
      // A house to save burns in one corner at a time: water on its cold walls only wets them.
      const near = !rescue || (hottest && Math.hypot(poured.a[0] - hottest[0], poured.a[1] - hottest[1], poured.a[2] - hottest[2]) < this.preset.worldHeight * FOYER_WATER.steamReach);
      const heat = this.house ? near ? rescue?.fire ?? this.metrics.activity.fire : 0
        : this.foyerSession?.wetness && Math.hypot(poured.a[0] - fx, poured.a[2] - fz) < this.preset.worldHeight * 0.2 ? this.foyerSession.hearthLevel(this.preset, this.solver.simulationTime) : 0;
      if (heat > FOYER_WATER.steamAbove) this.wetFuel!.steamAt('bois', poured.a, this.preset.worldHeight * (this.house ? 0.4 : 0.55), this.solver.simulationTime);
    }
    const reachingFire = runoff?.intercepted ? NO_BRUSHES : brushes;
    const water = runoff?.impacts.length ? [...reachingFire, ...runoff.impacts] : reachingFire;
    for (const source of this.recipeBrushes) {
      // C202: a wick that is out has nothing left to wet; its smoke is not the wetted flame.
      combined[count++] = this.wick && !this.wick.lit ? source : this.wetFuel?.apply(source, water, this.preset.worldHeight, dt, this.solver.simulationTime) ?? source;
    }
    for (const brush of transient) {
      if (runoff?.intercepted && brush.id.startsWith('outil-eau')) continue;
      combined[count++] = brush;
    }
    combined.length = count;
    if (poured && this.wetFuel && this.solver.simulationTime - this.wetFuel.lastSteam < 0.15) this.hiss = 1;
    if (this.wick?.lit && this.wetFuel && !this.wetFuel.effective(this.preset.brushes[this.preset.brushes.length - 1]).enabled) this.wick.drown();
    if (this.wetFuel?.revision) this.solver.setWetBed(this.wetFuel);
    this.solver.setBrushes(combined);
  }

  /** C66: one carried-tool step from the current view; held only while `porte` is the tool. */
  private advanceCarried(dt: number, room: number): readonly FlameBrush[] {
    const session = this.carried, view = this.view;
    if (!session || !view) return NO_BRUSHES;
    const aim = this.toolInput;
    const holding = aim?.tool === 'porte';
    const input = this.carriedInput;
    input.eye = view.eye; input.forward = view.forward; input.right = view.right; input.up = view.up;
    input.trigger = holding && aim.active;
    input.pilot = holding && this.carriedPilotLit;
    input.room = room;
    return session.update(dt, input);
  }

  /** C66: eye and view from the camera's position and target (setCameraPose, build). */
  private poseView(view: FirstPersonView): void {
    const p = this.camera.position, t = this.controls.target;
    const eye: MutableVec3 = [p.x, p.y, p.z];
    // An eye outside the domain or inside a solid keeps the previous one.
    if (eyeClearance(view.space, eye) >= view.space.params.radius) { view.eye[0] = eye[0]; view.eye[1] = eye[1]; view.eye[2] = eye[2]; }
    const dx = t.x - p.x, dy = t.y - p.y, dz = t.z - p.z;
    const horizontal = Math.hypot(dx, dz);
    const yaw = horizontal > 1e-9 ? Math.atan2(dz, dx) : view.heading + view.input.yaw;
    const pitch = Math.atan2(dy, Math.max(1e-9, horizontal));
    // The pointer offsets stay: the heading absorbs them so this exact pose is shown.
    view.heading = yaw - view.input.yaw;
    view.pitch = pitch - view.input.pitch;
    this.placeView();
  }

  /** C66: wall-time walk and turn, then camera and nozzle mesh. Never enters a solid. */
  private advanceView(seconds: number): void {
    const view = this.view!;
    const { input } = view;
    const params = view.space.params;
    view.heading += input.turn * params.turnRate * seconds;
    view.pitch = Math.max(-params.lookPitch, Math.min(params.lookPitch, view.pitch + input.tilt * params.turnRate * 0.5 * seconds));
    if (input.move !== 0) {
      const yaw = view.heading + input.yaw;
      const distance = input.move * params.walkSpeed * seconds;
      moveEye(view.space, view.eye, Math.cos(yaw) * distance, Math.sin(yaw) * distance);
    }
    this.nozzleProp.visible = this.toolInput?.tool === 'porte';
    this.placeView();
  }

  private placeView(): void {
    const view = this.view!;
    const params = view.space.params;
    const pitch = Math.max(-params.lookPitch, Math.min(params.lookPitch, view.pitch + view.input.pitch));
    viewBasis(view.heading + view.input.yaw, pitch, view.forward, view.right, view.up);
    const [x, y, z] = view.eye;
    this.camera.position.set(x, y, z);
    this.lookPoint.set(x + view.forward[0], y + view.forward[1], z + view.forward[2]);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.lookPoint);
    this.controls.target.copy(this.lookPoint);
    this.camera.updateMatrixWorld();
    // Nozzle mesh: tip at the carried tool's nozzle, barrel along its aim (same helpers as the brushes).
    const nozzle = carriedNozzle(this.propNozzle, view);
    const aim = carriedAim(this.propAim, view, nozzle);
    const prop = this.nozzleProp;
    prop.position.set(nozzle[0], nozzle[1], nozzle[2]);
    this.lookPoint.set(nozzle[0] + aim[0], nozzle[1] + aim[1], nozzle[2] + aim[2]);
    prop.lookAt(this.lookPoint);
    prop.updateMatrixWorld();
    // The pilot is a heat brush: no fuel, no light of its own in the volume. The tip ring glows instead.
    const tip = (prop.children[2] as THREE.Mesh | undefined)?.material as THREE.MeshStandardNodeMaterial | undefined;
    if (tip) tip.emissiveIntensity = this.carried?.state.pilot ? 2.5 : 0;
  }

  /** One score step, counted in simulated steps only. Pause and dropped time hold it back. */
  private advanceShow(): readonly FlameBrush[] {
    const session = this.showSession;
    if (!session) return NO_BRUSHES;
    const brushes = session.sample(this.showStep);
    if (this.showStep < session.totalSteps) this.showStep += 1;
    return brushes;
  }

  /** C67: one spell step, counted in simulated steps only, like the score. */
  private advanceSpells(): readonly FlameBrush[] {
    const book = this.spellBook;
    if (!book) return NO_BRUSHES;
    const brushes = book.sample(this.spellStep);
    this.spellStep += 1;
    return brushes;
  }

  private syncBrushes(): void {
    this.solver.setBrushes([...this.recipeBrushes.map(b => b.id === 'nappe' ? b : this.wetFuel?.effective(b) ?? b), ...this.toolBrushes]);
  }

  private clearProps(): void {
    const materials = new Set<THREE.Material>();
    for (const child of [...this.propGroup.children]) {
      const mesh = child as THREE.Mesh;
      mesh.geometry.dispose();
      materials.add(mesh.material as THREE.Material);
      this.propGroup.remove(mesh);
    }
    for (const material of materials) material.dispose();
  }

  private buildProps(preset: FlamePreset): void {
    this.clearProps();
    this.kindling?.dispose(); this.kindling = null;
    if (preset.burnCurve) { this.kindling = new KindlingLook(); this.scene.add(this.kindling.group); }
    this.crate?.dispose(); this.crate = null;
    if (preset.crate) { this.crate = new CrateLook(preset.crate); this.scene.add(this.crate.mesh); }
    // C52: one shared material reads the wood field for every combustible log;
    // C53: one per collapse group for its members, one per group for its debris.
    const field = this.solver.woodField;
    const view = this.solver.collapseView;
    const groups = preset.collapse ?? [];
    const materials = new Map<string, THREE.MeshStandardNodeMaterial>();
    // C187: the logs, their coals and the stones around them.
    if (field && hasHearthLook(preset, this.woodLook)) {
      this.hearth ??= new HearthLook(preset, this.solver.noise);
      this.scene.add(this.hearth.bed.group);
    }
    // C171.2: a C55 log keeps its model (vertex colours, veins) under its own variant.
    // C171.3: a log with its own wetness gets its own material (it reads its texels).
    const logMaterial = (color: string, fall?: LogFall, modelled = false, piece = -1) => {
      const wet = this.foyerSession?.wetLogForPiece(piece);
      const key = `${fall ? `${fall.kind}:${fall.index}` : 'log'}${modelled ? ':c55' : ''}${wet ? `:wet${wet.log}` : ''}`;
      let material = materials.get(key);
      if (!material) {
        material = this.hearth && wet ? this.hearth.logMaterial(this.solver, wet.wetness, wet.map, wet.log) : createLogMaterial(this.solver, field!, color, view, fall, modelled, wet);
        materials.set(key, material);
      }
      return material;
    };
    if (preset.candle) {
      // C202: the candle draws itself; the first solid tells where it stands (scene positions move it).
      this.candleLook = new CandleLook(this.melt!, preset.solids[0].a, this.volume, this.solver.noise);
      this.candleLook.gain.value = this.fireModel === 'field' ? this.fireField?.intensity ?? 0 : 0;
      this.scene.add(this.candleLook.group);
      return;
    }
    if (field && view && hasCabinLook(preset) && this.woodLook === 'c187') {
      this.cabin = new CabinLook(preset, this.solver, this.rubble!);
      this.scene.add(this.cabin.group);
      return;
    }
    for (const [piece, prop] of preset.props.entries()) {
      if (field && prop.solid.combustible) {
        const index = view ? groups.findIndex((group) => prop.solid.tag !== undefined && group.members.includes(prop.solid.tag)) : -1;
        const fall = index >= 0 ? { kind: 'member' as const, index, group: groups[index] } : undefined;
        const model = propModel(prop.model);
        this.propGroup.add(createPropMesh(prop.solid, prop.color, 0, model, logMaterial(prop.color, fall, Boolean(model), piece)));
      } else this.propGroup.add(createPropMesh(prop.solid, prop.color, prop.emissiveHeat ?? 0, propModel(prop.model)));
    }
    // C176.2: the logs that may be added, built with the scene so no shader compiles when one falls; hidden by the first image.
    this.addedLogs = field ? (preset.reserveLogs ?? []).map((solid, slot) => {
      const mesh = createPropMesh(solid, '#3b2a1f', 0, propModel('buche'), logMaterial('#3b2a1f', undefined, true, preset.props.length + slot));
      mesh.userData.restY = mesh.position.y;
      this.propGroup.add(mesh);
      return mesh;
    }) : [];
    if (field && view) {
      const color = preset.props.find((prop) => prop.solid.combustible)?.color ?? '#7a5a3a';
      groups.forEach((group, index) => {
        for (const solid of group.debris) this.propGroup.add(createPropMesh(solid, color, 0, undefined, logMaterial(color, { kind: 'debris', index, group })));
      });
    }
  }

  /**
   * Wire volumetric smoke shadow from the half-resolution light volume onto the
   * studio floor (mirror: floorShadowFactor). Neutral at floorShadow = 0.
   */
  private bindFloorShadow(): void {
    const material = this.floorMesh.material as THREE.MeshStandardNodeMaterial;
    const { min, size } = this.solver.bounds;
    const uvw = positionWorld.sub(vec3(min.x, min.y, min.z)).div(vec3(size.x, size.y, size.z));
    const inside = uvw.x.greaterThanEqual(0).and(uvw.x.lessThanEqual(1))
      .and(uvw.z.greaterThanEqual(0)).and(uvw.z.lessThanEqual(1));
    const sampleUvw = vec3(uvw.x.clamp(0, 1), float(0.02), uvw.z.clamp(0, 1));
    const lightT = texture3D(this.volume.lightVolumeTexture, sampleUvw, 0).r.clamp(0, 1);
    const shadow = select(inside, float(1).sub(this.volume.floorShadowUniform.clamp(0, 1).mul(float(1).sub(lightT))), float(1));
    material.colorNode = materialColor.mul(shadow);
    if (this.ambience) this.ambience.floorShadow = shadow;
    material.needsUpdate = true;
  }

  private updateKeyLight(): void {
    const [x, y, z] = this.volume.params.lightDirection;
    const scale = this.preset.worldHeight * 4;
    this.keyLight.position.set(x * scale, y * scale, z * scale);
  }

  private resize(): void {
    const width = Math.max(1, this.canvas.clientWidth);
    const height = Math.max(1, this.canvas.clientHeight);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.applyFraming();
  }

  private applyFraming(): void {
    const width = Math.max(1, this.canvas.clientWidth);
    const height = Math.max(1, this.canvas.clientHeight);
    if (this.framingOffset > 0) this.camera.setViewOffset(width, height, 0, height * this.framingOffset, width, height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  private frame(now: number): void {
    if (!this.running || this.warming) return;
    const started = performance.now();
    const rawIntervalMs = now - this.lastTime;
    this.lastTime = now;
    // C171.4: preheat in fixed steps, a simulated second per frame; the governor waits.
    const preheatBatch = !this.paused && !this.exportRun ? (this.foyerSession?.takePreheatBatch(PREHEAT_STEPS_PER_FRAME) ?? 0) : 0;
    if (preheatBatch > 0) {
      for (let step = 0; step < preheatBatch; step += 1) this.stepSimulation();
      this.accumulator = 0;
      this.qualityState = resetQualityTiming(this.qualityState);
      this.metrics.simulationTime = this.solver.simulationTime;
      this.updateLights();
      this.renderVolume();
      return;
    }
    if (document.hidden || rawIntervalMs > 250) {
      this.qualityState = resetQualityTiming(this.qualityState);
      this.accumulator = 0;
      return;
    }
    const interval = Math.min(0.1, Math.max(0, rawIntervalMs / 1000));
    const previousQuality = this.qualityState;
    this.frameIntervals[0] = rawIntervalMs;
    const highQualityBrasier = this.preset.id === 'brasier'
      && (this.renderProfileId === 'detailed' || this.renderProfileId === 'ultra');
    this.qualityState = updateQuality(previousQuality, this.frameIntervals, highQualityBrasier ? BRASIER_60_POLICY : undefined);
    if (previousQuality.raySteps !== this.qualityState.raySteps
      || previousQuality.renderScale !== this.qualityState.renderScale
      || previousQuality.pressureCycles !== this.qualityState.pressureCycles
      || previousQuality.detailOctaves !== this.qualityState.detailOctaves) this.applyQuality();
    // A paused frame still renders and feeds the governor, but accumulates
    // no simulation debt and never advances the solver or tool session.
    this.accumulator = this.paused ? 0 : this.accumulator + interval * (this.speed ?? 1);
    let substeps = 0;
    // The governor may lower the catch-up budget to 1: the simulation then
    // runs slower than real time instead of locking the display at 30 fps.
    const substepBudget = Math.min(MAX_SUBSTEPS, this.qualityState.maxSubsteps);
    // C66: the first-person view moves on wall time, before the steps read the nozzle.
    if (this.view) this.advanceView(interval);
    while (this.accumulator >= SIMULATION_DT && substeps < substepBudget) {
      this.stepSimulation();
      this.accumulator -= SIMULATION_DT;
      substeps += 1;
    }
    let dropped = 0;
    if (this.accumulator >= SIMULATION_DT) {
      dropped = this.accumulator;
      this.accumulator %= SIMULATION_DT;
    }
    // Still under reduced motion.
    if (this.keeper?.watching) { if (!this.motionPreference.matches) this.keeper.sway(this.paused ? 0 : interval, this.camera, this.controls.target); }
    else if (!this.view && (!this.scenePaddle || this.controls.enabled)) this.controls.update(this.controls.autoRotate ? interval : undefined);
    this.updateLights();
    this.exposeCinema(interval);
    this.renderVolume();

    const cpu = performance.now() - started;
    const blend = 0.08;
    const m = this.metrics;
    const intervalMs = interval * 1000;
    m.frameIntervalMs = m.frameIntervalMs === 0 ? intervalMs : m.frameIntervalMs + (intervalMs - m.frameIntervalMs) * blend;
    m.cpuFrameMs += (cpu - m.cpuFrameMs) * blend;
    m.substeps = substeps;
    m.droppedSeconds += dropped;
    m.simulationTime = this.solver.simulationTime;
    m.dispatchesPerStep = this.solver.dispatchesPerStep;
    m.quality = this.qualityState;
    if (this.showSession && m.show) this.showSession.locate(this.showStep, m.show);
    this.activity();
    m.fps = m.frameIntervalMs > 0 ? 1000 / m.frameIntervalMs : 0;
    for (const listener of this.listeners) listener(m);
  }

  private applyQuality(): void {
    const { raySteps, renderScale, pressureCycles, detailOctaves } = this.qualityState;
    // C83: detailOctaves is governed too (Ultra drops its second octave before any pixel).
    this.volume.setParams({ raySteps, renderScale, detailOctaves });
    this.solver.pressureCycles = pressureCycles;
  }

  private renderVolume(): void {
    this.placeGuideProps();
    this.placeAddedLogs();
    this.coalBed?.update(this.wetFuel,this.solver.simulationTime);
    if (this.runoff?.drops.length && !this.runoffMesh) {
      this.runoffMesh = createRunoffMesh();
      this.scene.add(this.runoffMesh.mesh);
    }
    this.runoffMesh?.update(this.runoff?.drops ?? [], this.preset.worldHeight);
    const puffs = this.wetFuel?.steam;
    if (puffs?.length && !this.fireSteam) {
      this.fireSteam = createFireSteam();
      this.scene.add(this.fireSteam.group);
    }
    this.fireSteam?.update(puffs ?? [], this.solver.simulationTime, this.metrics.activity.fire);
    const water = this.toolBrushes?.find(brush => brush.id === 'outil-eau');
    const pour = water && this.waterJet !== 'arrosoir' ? this.pourFor(water.a) : null;
    // C170.3: on a recipe aimed at its surfaces, water without its arc (an input of a
    // scene that was rebuilt) is not drawn; other recipes keep the can of before.
    const drawn = water && (pour || this.waterJet === 'arrosoir' || !this.waterAimsAtSurfaces) ? water : undefined;
    if (drawn) {
      if (!this.waterSpray) {
        this.waterSpray = createWaterSpray();
        this.scene.add(this.waterSpray.mesh);
      }
      if (pour) this.waterSpray.updatePour(pour.plan, pour.lanes, this.solver.simulationTime);
      else this.waterSpray.update(drawn, this.preset.worldHeight, this.solver.simulationTime);
    }
    if (this.waterSpray) this.waterSpray.mesh.visible = Boolean(drawn);
    this.volume.jitterFrozen = this.motionPreference.matches;
    // C126: reduced motion, read with the jitter: the haze leaves or returns with it.
    if (this.motionPreference.matches !== this.hazeStill) {
      this.hazeStill = this.motionPreference.matches;
      this.applyHeatHaze();
    }
    this.embers?.setExtinction(this.volume.params.sootExtinction);
    const shake = this.punch?.shake ?? 0;
    if (shake > 0 && !this.motionPreference.matches) {
      // Damped camera shake after a detonation; reduced motion skips it.
      const amount = shake * this.preset.worldHeight * 0.012;
      const t = this.solver.simulationTime * 90;
      const saved = this.shakeSaved.copy(this.camera.position);
      this.camera.position.x += Math.sin(t) * amount;
      this.camera.position.y += Math.sin(t * 1.3 + 1) * amount;
      this.camera.updateMatrixWorld();
      this.volume.render(this.solver.simulationTime);
      this.camera.position.copy(saved);
      this.camera.updateMatrixWorld();
    } else this.volume.render(this.solver.simulationTime);
  }

  private activity(): void {
    let rest = 0, tools = 0;
    // C202: against the whole flame of the candle, not what is left of it.
    const whole = this.wick ? this.preset.brushes : this.recipeBrushes;
    // C171.1: after the priming of a development variant, the wood burns on the GPU only and is
    // not counted here (no readback): the gauge reads the tools alone, or the recipe's `burnCurve`.
    for (let i = 0; i < whole.length; i += 1) rest += estimateBrushPower(whole[i]);
    for (let i = 0; i < this.toolBrushes.length; i += 1) if (this.toolBrushes[i].id !== 'seve') tools += estimateBrushPower(this.toolBrushes[i]);
    const burning = this.wetFuel || this.wick ? this.recipeBrushes.reduce((sum, b) =>
      sum + estimateBrushPower(this.wetFuel?.effective(b) ?? b), 0) * (this.wick && !this.wick.lit ? 0 : 1) : rest;
    const fire = this.foyerSession ? this.foyerSession.estimateFireActivity(this.preset, this.solver.simulationTime, burning, tools, rest) : (rest > 0 ? Math.min(2, (burning + tools) / rest) : Math.min(2, tools > 0 ? 1 : 0));
    const held = (this.toolInput?.active === true && (this.toolInput.tool === 'lance' || this.toolInput.tool === 'gaz'))
      || this.carried?.state.firing === true;
    this.metrics.activity.fire = Number.isFinite(fire) ? fire : 0;
    // C203: during a rescue the counts tell how much burns, not the brush that started it.
    if (this.rescueRun) this.metrics.activity.fire = Math.max(this.rescueRun.fire, rest > 0 ? 0.35 * burning / rest : 0);
    this.metrics.activity.jet = held ? 1 : 0;
    // Share of the recipe's own fuel that water has put out (0 dry, 1 drowned).
    // C207: a candle that ends, or takes a breath, is weak but not wet.
    const dry = this.wick?.lit ? this.recipeBrushes.reduce((sum, b) => sum + estimateBrushPower(b), 0) : rest;
    const soaked = rest > 0 && !this.rescueRun ? 1 - burning / Math.max(1e-9, dry) : 0;
    this.metrics.activity.soaked = Number.isFinite(soaked) ? Math.max(0, Math.min(1, soaked)) : 0;
    const fx = this.metrics.fx;
    if (fx) {
      fx.trail = this.trail?.burning ?? 0;
      const wet = this.weather?.id === 'pluie' ? 1 : this.weather?.id === 'neige' ? 0.5 : 0;
      fx.steam = Math.max(wet * Math.min(1, this.metrics.activity.fire), 2 * this.hiss);
    }
  }

  /**
   * Guide meshes (no simulation effect): a flamethrower behind the Lance jet
   * at the aim point, and a fan upwind of the domain that spins with the wind.
   */
  private placeGuideProps(): void {
    if (this.candleLook && this.wick) {
      this.candleLook.ember.value = this.wick.ember(this.solver.simulationTime);
      this.candleLook.lit.value = this.wick.lit ? 1 : 0;
      this.candleLook.update();
      this.shadeCandle();
      this.lowerCamera();
    }
    const lance = this.lanceProp, fan = this.fanProp;
    if (!lance || !fan) return;
    const now = this.solver.simulationTime;
    const dt = Math.max(0, Math.min(0.1, now - this.propClock));
    this.propClock = now;
    this.applyPunch(dt);
    this.kindling?.update(this.foyerSession.lighting, now, this.camera);
    this.crate?.update(this.blownAt === null ? -1 : now - this.blownAt, 0);
    this.advanceWeather(dt);
    if (this.trailMesh && this.trail) this.trailMesh.update(this.trail, this.preset.worldHeight, now);
    if (this.reactiveMeshes && this.reactive) {
      this.reactiveMeshes.update(this.reactive.state, this.fireBase(), this.preset.worldHeight, now);
    }
    this.paper?.meshes.update(this.paper.fire, this.metrics.activity.fire, now);
    const h = this.preset.worldHeight;
    const aim = this.toolInput;
    lance.visible = !this.view && aim?.tool === 'lance';
    this.jetTrail.visible = lance.visible;
    // Rims catch the fire: colour × CPU light estimate (no readback).
    guideRim.value.copy(this.fireLight.color).multiplyScalar(Math.min(1.2, 0.15 + this.metrics.activity.fire * 0.45));
    if (lance.visible && aim) {
      // The jet starts at the aim point along the tool's own direction (tools.ts):
      // the gun is held beside it, barrel parallel to the jet, and glowing dots
      // trace the jet's path, straight out then rising with buoyancy.
      const [px, py, pz] = aim.point;
      const [fx, fy, fz] = aim.cameraForward;
      const dir = this.propToward.set(fx, Math.max(fy, 0) + 0.1, fz).normalize();
      const cam = this.camera.position;
      const distance = Math.max(1e-3, Math.hypot(px - cam.x, py - cam.y, pz - cam.z));
      const size = Math.min(distance * 0.42, h * 0.5);
      const right = this.propRight.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
      const up = this.propUp.setFromMatrixColumn(this.camera.matrixWorld, 1).normalize();
      const side = size * 0.3, drop = size * 0.22, back = size * 0.12;
      lance.position.set(px + right.x * side - up.x * drop - dir.x * back, py + right.y * side - up.y * drop - dir.y * back, pz + right.z * side - up.z * drop - dir.z * back);
      lance.scale.setScalar(size);
      lance.lookAt(lance.position.x + dir.x, lance.position.y + dir.y, lance.position.z + dir.z);
      this.jetStart.set(px, py, pz);
      placeJetTrail(this.jetTrail, this.jetStart, dir, h * 0.4, 0.35, Math.max(h * 0.008, size * 0.02), (now * 6) % 16);
      const tip = lance.getObjectByName('core/lance-pilot') as THREE.Mesh | undefined;
      const glow = tip?.material as THREE.MeshStandardNodeMaterial | undefined;
      if (glow) glow.emissiveIntensity = aim.active ? 6 : 1.5;
    }
    const [wx, , wz] = this.solver.effectiveWind;
    const speed = Math.hypot(wx, wz);
    // C208: among the things of a table the air is a draught of the room, not a fan.
    fan.visible = !this.view && speed > 0.02 && !this.flameShadows?.dressed;
    if (fan.visible) {
      const { min, size } = this.solver.bounds;
      const ux = wx / speed, uz = wz / speed;
      const centerX = min.x + size.x / 2, centerZ = min.z + size.z / 2;
      // Upwind, just outside the domain box along the wind direction.
      const reach = Math.abs(ux) * size.x / 2 + Math.abs(uz) * size.z / 2 + h * 0.18;
      const scale = h * 0.55;
      fan.position.set(centerX - ux * reach, min.y, centerZ - uz * reach);
      fan.scale.setScalar(scale);
      fan.lookAt(centerX, min.y, centerZ);
      const rotor = fan.getObjectByName('core/fan-rotor');
      if (rotor) rotor.rotation.z += dt * Math.min(40, 4 + speed * 12);
    }
  }

  /** C213: the eye gets used to the night when the logs are cold: moonlight on the wood, gone once the fire is up. */
  private updateMoon(): void {
    if (!this.preset.burnCurve || !this.foyerSession || !this.hemisphereLight) return;
    const { early, laid } = this.foyerSession.lighting, time = this.solver.simulationTime, level = this.foyerSession.hearthLevel(this.preset, time);
    // It leaves with the first real flames: half of it while the kindling catches, the rest over the priming.
    const moon = early === null ? Math.max(1 - ease(0, 0.2, level), laid ? 0.5 * (1 - ease(0, 5, this.foyerSession.lighting.fireTime(this.foyerSession.clock(time)))) : 0) : 1 - 0.5 * ease(0.05, LIGHTING.full, level);
    if (moon === this.moon) return;
    this.moon = moon;
    const own = this.preset.sceneLight;
    this.hemisphereLight.intensity = (own?.hemisphere ?? 0.25) + MOON.sky * moon;
    this.keyLight.intensity = (own?.key ?? 0.35) + MOON.key * moon;
    this.keyLight.color.setHex(own?.keyColor ?? KEY_LIGHT).lerp(MOON_COLOR, moon);
  }

  /** The Rust export runs `updateFireLight` alone: what C213 adds stays around it. */
  private updateLights(): void {
    this.updateMoon();
    this.updateFireLight();
    const flash = this.keeper?.flash(this.solver.simulationTime) ?? 1;
    if (flash !== 1) this.fireLight.intensity *= flash;
    this.lightMatch();
  }

  /** C213: before there is a fire, the only light is the match. */
  private lightMatch(): void {
    const look = this.kindling;
    if (!look || look.light <= 0 || this.fireLight.intensity > 0) return;
    const t = this.solver.simulationTime;
    this.fireLight.position.copy(look.at);
    this.fireLight.position.y += 0.035;
    this.fireLight.intensity = MATCH_LIGHT_POWER * look.light * (0.88 + 0.08 * Math.sin(t * 13.1) + 0.04 * Math.sin(t * 29.3 + 1));
  }

  /**
   * CPU estimate: emitted fuel power × gain × flicker. No readback.
   * C125: with the light field, the flames of the volume light the scene by
   * themselves; only the pilot of a carried tool (a heat brush, no flame in the
   * volume) keeps this point light, with the estimate it always had.
   */
  private updateFireLight(): void {
    if (this.fireModel === 'field') {
      const pilot = this.carried?.state;
      if (!pilot?.pilot) { this.fireLight.intensity = 0; return; }
      const time = this.solver.simulationTime;
      const waver = 0.82 + 0.1 * Math.sin(time * 11.3) + 0.06 * Math.sin(time * 23.7 + 1.3) + 0.04 * Math.sin(time * 5.1 + 0.4);
      this.fireLight.position.set(pilot.nozzle[0], pilot.nozzle[1] + this.preset.worldHeight * 0.12, pilot.nozzle[2]);
      this.fireLight.intensity = PILOT_LIGHT_POWER * this.preset.lightGain * waver;
      return;
    }
    let power = 0;
    let x = 0, y = 0, z = 0;
    const presetCount = this.preset.brushes.length;
    const jet = this.carried?.jet;
    // C210: once the priming is gone no brush feeds these logs: they shine by their estimated strength, which counts the priming.
    const ownWood = this.preset.burnCurve !== undefined;
    if (ownWood) {
      const hearth = HEARTH_LIGHT_POWER * (this.foyerSession?.hearthLevel(this.preset, this.solver.simulationTime) ?? 0);
      const logs = this.preset.solids, share = hearth / (2 * logs.length);
      power = hearth;
      for (const { a, b } of logs) { x += share * (a[0] + b[0]); y += share * (a[1] + b[1]); z += share * (a[2] + b[2]); }
    }
    for (let i = ownWood ? presetCount : 0; i < presetCount + this.toolBrushes.length; i += 1) {
      const brush = i < presetCount ? (this.wetFuel?.effective(this.recipeBrushes[i]) ?? this.recipeBrushes[i]) : this.toolBrushes[i - presetCount];
      const p = estimateBrushPower(brush);
      if (p <= 0) continue;
      power += p;
      if (brush === jet) {
        // C66: the carried jet burns metres ahead of its emission capsule, and only when lit:
        // cold gas (pilot out) gives no light.
        if (!this.carried!.state.pilot) { power -= p; continue; }
        const light = this.carried!.state.light;
        x += p * light[0]; y += p * light[1]; z += p * light[2];
        continue;
      }
      const end = brush.shape === 'capsule' ? brush.b : brush.a;
      x += p * (brush.a[0] + end[0]) / 2;
      y += p * (brush.a[1] + end[1]) / 2;
      z += p * (brush.a[2] + end[2]) / 2;
    }
    // C66: a lit pilot is a faint light at the nozzle tip (CPU estimate, like the rest).
    const carried = this.carried?.state;
    if (carried?.pilot) {
      power += PILOT_LIGHT_POWER;
      x += PILOT_LIGHT_POWER * carried.nozzle[0]; y += PILOT_LIGHT_POWER * carried.nozzle[1]; z += PILOT_LIGHT_POWER * carried.nozzle[2];
    }
    if (power <= 0) {
      this.fireLight.intensity = 0;
      return;
    }
    const inversePower = 1 / power;
    const t = this.solver.simulationTime;
    const flicker = 0.82 + 0.1 * Math.sin(t * 11.3) + 0.06 * Math.sin(t * 23.7 + 1.3) + 0.04 * Math.sin(t * 5.1 + 0.4);
    this.fireLight.position.set(x * inversePower, y * inversePower + this.preset.worldHeight * 0.12, z * inversePower);
    this.fireLight.intensity = power * this.preset.lightGain * flicker;
  }
}

function createPropMesh(solid: SolidShape, color: string, emissiveHeat: number, model?: PropModel, shared?: THREE.MeshStandardNodeMaterial): THREE.Mesh {
  // C52: a shared log material is built for its geometry (C171.2: createLogMaterial `modelled`).
  const material = shared ?? new THREE.MeshStandardNodeMaterial({
    color: new THREE.Color(color),
    roughness: 0.85,
    metalness: 0,
    emissive: new THREE.Color(0xff4a10),
    emissiveIntensity: emissiveHeat,
  });
  if (solid.shape === 'capsule') {
    const length = Math.hypot(solid.b[0] - solid.a[0], solid.b[1] - solid.a[1], solid.b[2] - solid.a[2]);
    const mesh = new THREE.Mesh(model ? modelGeometry(model) : new THREE.CapsuleGeometry(solid.radius, length, 8, 24), material);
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
    return mesh;
  }
  if (solid.shape === 'sphere') {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(solid.radius, 24, 16), material);
    mesh.position.set(...solid.a);
    return mesh;
  }
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(solid.b[0] * 2, solid.b[1] * 2, solid.b[2] * 2), material);
  mesh.position.set(...solid.a);
  return mesh;
}

/**
 * C66 nozzle held in the view: a plain barrel with a perforated-looking shroud,
 * a tip ring and a pilot tube under it. Original, non-combustible, never in the
 * solver mask. Tip at the origin, barrel along −z (Object3D.lookAt aims +z).
 */
function createNozzleProp(): THREE.Group {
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
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL nodes: @types/three lacks swizzles and operators on Node.
type ShaderNode = any;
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

/** Colour of the key light of a recipe that names none. */
const KEY_LIGHT = 0xfff1e0;

/** C171.4: fixed steps of preheat per displayed frame (one simulated second). */
const PREHEAT_STEPS_PER_FRAME = 60;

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
function createLogMaterial(
  solver: FlameSolver, field: WoodField, color: string, view: CollapseView | null, fall?: LogFall, modelled = false,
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

/** C79: one display frame (also a new renderer frame), or the abort reason. */
function nextDisplayFrame(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const abort = () => { cancelAnimationFrame(handle); reject(signal.reason); };
    const handle = requestAnimationFrame(() => { signal.removeEventListener('abort', abort); resolve(); });
    signal.addEventListener('abort', abort, { once: true });
  });
}

/**
 * C79: a promise, or the abort reason as soon as the signal fires (a lost device may never answer).
 * The promise is always handled, also when it fails after the abort: no rejection is left unhandled.
 */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    promise.then((value) => { signal.removeEventListener('abort', abort); resolve(value); },
      (error) => { signal.removeEventListener('abort', abort); reject(error); });
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
}

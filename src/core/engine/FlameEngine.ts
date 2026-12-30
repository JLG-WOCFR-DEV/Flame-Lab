import type { WindGust } from '../sim/windGust.ts';
/** Public CPU-facing contract. Implementations own their GPU lifecycle. */
import type { EngineDiagnostics } from './diagnostics.ts';
import type { EngineId } from './select.ts';
import type * as THREE from 'three/webgpu';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { DomainSteps, GridSpec, GridTier } from '../sim/gridSpec.ts';
import type { FlameBrush, Vec3 } from '../sim/emitters.ts';
import type { HandInput } from '../fx/handheld.ts';
import type { FlamePreset, PresetId } from '../presets.ts';
import type { FoyerMode } from '../foyer.ts';
import type { LightingPhase } from '../lighting.ts';
import type { RescueView } from '../rescue.ts';
import type { ShowPosition } from '../show/session.ts';
import type { FlameRenderParams } from '../render/flameShading.ts';
import type { CombustionParams } from '../sim/combustion.ts';
import type { FlowParams } from '../sim/FlameSolver.ts';
import type { CarriedState, FirstPersonParams, ToolId, ToolSession } from '../tools.ts';
import type { QualityState } from '../quality.ts';
import type { RenderProfileId } from '../renderProfiles.ts';
import type { SpellAim, SpellId } from '../spells/grimoire.ts';
import type { SpellBookState, SpellCastResult } from '../spells/book.ts';
import type { MetalShape, PaddlePose, ScenePaddle } from '../ScenePaddle.ts';
import type { PreparedFuel } from '../obstacles/contracts.ts';
import type { SurfacePick, WaterAim } from '../pick/surfacePick.ts';

/** 0 render, 1 heat, 2 soot, 3 fuel, 4 combustion, 5 flow speed, 6 vortices, 7 pressure. */
export type FieldView = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface PreparedRecipe {
  readonly preset: FlamePreset;
  readonly grid: GridSpec;
  readonly mask?: Uint8Array;
  readonly fuel?: PreparedFuel;
}

export interface FlameCoreOptions {
  canvas: HTMLCanvasElement;
  tier?: GridTier;
  domainScale?: number;
  domainSteps?: DomainSteps;
  preset?: PresetId;
  preparedRecipe?: PreparedRecipe;
  renderProfile?: RenderProfileId;
  maxPixelRatio?: number;
  onDeviceLost?: (message: string) => void;
  /**
   * C125: forced light model of the fire on the scene (`?fireLight=`, see
   * engine/select.ts). Absent: the render profile and the recipe decide.
   * Engines without the light field ignore it.
   */
  fireLight?: 'point' | 'field';
  /**
   * C126: forced state of the heat haze (`?heatHaze=`, see engine/select.ts).
   * Absent: the render profile and the recipe decide. Engines without the
   * haze ignore it.
   */
  heatHaze?: 'off' | 'on';
  /**
   * C127: forced source of the detail noise of the raymarch (`?detailNoise=`, see
   * engine/select.ts). Absent: the render profile decides. Other engines ignore it.
   */
  detailNoise?: 'volume' | 'lattice';
  /**
   * C167: detail noise carried by the local flow (`?detailFlow=`, see engine/select.ts).
   * Absent or 'off': the uniform rise of before. Other engines ignore it.
   */
  detailFlow?: 'off' | 'on';
  /** C178: sculpted smoke (`?fumee=`, see engine/select.ts). Absent: what the recipe says (`smokeLook` in presets.ts); 'off': the image of before. Other engines ignore it. */
  smokeLook?: 'off' | 'on';
  /** C244: film through a lens (lens.ts). The studio asks for it (`?objectif=off`: not); absent: the image of before. Other engines ignore it. */
  lens?: 'off' | 'on';
  /** `?hdr=`: force or refuse the HDR canvas (render/hdrOutput.ts); without it, the screen decides. */
  hdr?: 'off' | 'on';
  /** C188: luminous sheets (`?nappes=`, see engine/select.ts). Absent: what the recipe says (`flameSheets` in presets.ts); 'off': the image of before. Other engines ignore it. */
  flameSheets?: 'off' | 'on';
  /** C201: décor held on every recipe. Absent: what the recipe says (`ambience` in presets.ts). Other engines ignore it. */
  ambience?: import('../render/ambience.ts').AmbienceId;
  /**
   * C170.3: how the water is drawn (`?jet=`, see engine/select.ts). Absent: `bec`,
   * a spout entering from the side; `seul`, the water alone; `arrosoir`, the can
   * above the aim and its vertical pour of C170. Other engines ignore it.
   */
  waterJet?: 'bec' | 'arrosoir';
  /** C171.1: development variant of Bois (`?foyer=`, see foyer.ts). Other engines ignore it. */
  foyer?: FoyerMode;
  /** C187: drawing of the logs that burn on their own wood (`?bois=`, see engine/select.ts). Other engines ignore it. */
  woodLook?: 'c171' | 'c187';
  /** F01 trial: paper thrown in the Bois fire (`?papier=on`, see engine/select.ts). Other engines ignore it. */
  paper?: 'on';
  /** Cancels initialization too; partially created resources are released. */
  signal?: AbortSignal;
}

/**
 * C66 UI → core first-person view, read on every rendered frame (wall time).
 * `yaw` and `pitch` are pointer offsets (rad) added to the core's heading and
 * pitch; `move` walks along the view (−1…1), `turn` and `tilt` rotate the
 * heading and the pitch at the recipe's turn rate (−1…1). Positive turn is
 * to the right, positive tilt looks up.
 */
export interface FirstPersonInput {
  yaw: number;
  pitch: number;
  move: number;
  turn: number;
  tilt: number;
}

/** UI → core tool state; `point` is a world position from pickWorld(). */
export interface ToolAim {
  tool: ToolId;
  active: boolean;
  point: Vec3;
  cameraForward: Vec3;
}

/** Temporary simulated inputs with their own tool ramps and watering reserve. */
export interface SimulationPlayback {
  readonly tools: ToolSession;
  /** Called before the current fixed step. Null means no held tool. */
  sample(dt: number): ToolAim | null;
  stop(): void;
}

export interface FlameCoreMetrics {
  readonly fps: number;
  readonly frameIntervalMs: number;
  readonly cpuFrameMs: number;
  readonly substeps: number;
  readonly droppedSeconds: number;
  readonly simulationTime: number;
  readonly dispatchesPerStep: number;
  readonly tier: GridTier;
  readonly dims: readonly [number, number, number];
  readonly preset: PresetId;
  readonly quality: Readonly<QualityState>;
  /**
   * CPU activity estimate for audio/UI, no readback. `fire`: emitted fuel
   * power relative to the recipe's own sources (1 = recipe at rest, up to 2
   * with tools); `jet`: 1 while a fuel-projecting tool is held; `soaked`:
   * share of the recipe fuel put out by water (0 to 1, absent on wasm).
   */
  readonly activity: Readonly<{ fire: number; jet: number; soaked?: number }>;
  /**
   * Sound cues of the visual effects (CPU, TSL only): counters that only grow
   * (detonations, backdrafts, trail ignitions, powders) and levels (puddles
   * burning, steam 0–1 from rain or snow on the fire; C216: `breath` and `pour`
   * 0–1, the air and the water that really leave the tool on this step).
   */
  readonly fx?: Readonly<{ blasts: number; backdrafts: number; ignitions: number; powders: number; logs?: number; falls?: number; matches?: number; sparks?: number; saps?: number; trail: number; steam: number; breath?: number; pour?: number; /** C251 */ jets?: number; cuts?: number; pilot?: number }>;
  /** C62 score position; null without a score, absent on the wasm engine. */
  readonly show?: Readonly<ShowPosition> | null;
  /** C66 carried flamethrower (live, borrowed); null outside first-person recipes, absent on wasm. */
  readonly carried?: Readonly<CarriedState> | null;
  /** C67 spell player (live, borrowed); absent on wasm. */
  readonly spells?: Readonly<SpellBookState> | null;
}

/** Camera pose stored in scene documents. */
export interface CameraPose {
  position: Vec3;
  target: Vec3;
  fov: number;
}

/** Explicit overrides of the active recipe (scene documents, Expert panel). */
export interface CoreOverrides {
  combustion?: Partial<CombustionParams>;
  flow?: Partial<FlowParams>;
  render?: Partial<FlameRenderParams>;
}

/**
 * C79: frames on an export clock. Per frame: `stepsPerFrame` normal simulated
 * steps (tools included), then the fire alone in a square RGBA target.
 * `onFrame` borrows the pixels: linear HDR float RGBA, top row first, RGB
 * premultiplied (volume + halo over black), A soot coverage.
 */
export interface FrameExportRequest {
  frames: number;
  stepsPerFrame: number;
  size: number;
  /** 'fit': the whole simulation box in the square, current direction; 'view' (default): the current view. */
  framing?: 'fit' | 'view';
  signal?: AbortSignal;
  /** Packed rows: exactly size × size × 4 floats. */
  onFrame: (pixels: Float32Array, index: number) => void;
  /** Simulated steps run so far by this export, called after every step (also before a cancellation). */
  onSteps?: (steps: number) => void;
}

export interface FlameEngine {
  toolRadiusScales?: Partial<Record<ToolId, number>>;
  /** Optional bench identity/capability; populated from the implementation, never the query. */
  readonly engineId?: EngineId;
  readonly diagnostics?: EngineDiagnostics;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly scene: Pick<THREE.Scene, 'getObjectByName'>;
  readonly startupTimings: Record<string, number>;
  readonly startupPreparationMs: number;
  readonly presetId: PresetId;
  readonly gridTier: GridTier;
  readonly isRunning: boolean;
  readonly isPaused: boolean;
  readonly quality: Readonly<QualityState>;
  readonly solverForTools: {
    readonly grid: GridSpec;
    readonly bounds: { min: THREE.Vector3; size: THREE.Vector3 };
  };
  readonly renderParams: Readonly<FlameRenderParams>;
  readonly combustion: Readonly<CombustionParams>;
  readonly flow: Readonly<FlowParams>;
  warmup(): Promise<void>;
  start(): void;
  stop(): void;
  setPaused(paused: boolean): void;
  /** Simulation speed, simulated seconds per wall second (absent on wasm). */
  timeScale?: number;
  /** While paused: advance one fixed step and render it (absent on wasm). */
  stepOnce?(): void;
  /** Visual detonation at a point (default: the fire), with flash, shock ring and shake (TSL only). */
  detonate?(point?: readonly [number, number, number]): void;
  /** Décor around the fire (null: the one of the recipe) and weather (TSL only, visual). */
  readonly ambienceId?: import('../render/ambience.ts').AmbienceId;
  setAmbience?(choice: import('../render/ambience.ts').AmbienceId | null): void;
  setWeather?(id: import('../render/ambience.ts').WeatherId): void;
  /** Chemical powder thrown in the fire: a coloured flare (TSL only). */
  throwPowder?(id: import('../fx/pyro.ts').PowderId): void;
  /** Gasoline trail painted on the floor, lit by the fire, a spark or the flamethrower (TSL only, visual). */
  pourFuel?(ndcX: number, ndcY: number, start: boolean): boolean;
  endPour?(): void;
  showPourZone?(on: boolean): void;
  clearFuelTrail?(): void;
  /** Reactive props by the fire: canister, glass bell, steel plate (TSL only, visual). */
  /** Put a canister on the floor under the pointer; false when off the floor or three stand. */
  placeBidon?(ndcX: number, ndcY: number): boolean;
  setReactiveProp?(id: import('../sim/reactiveProps.ts').ReactivePropId, on: boolean): void;
  /** C244 (TSL engine): the lens of the camera (lens.ts): on, its background blurred at present, or spared because the machine is too slow. */
  readonly lensLook?: { readonly on: boolean; readonly blurred: boolean; readonly spared: boolean };
  setLens?(on: boolean): void;
  /** TSL engine: SDR image while a photo or a clip reads the canvas. */
  holdSdr?(on: boolean): void;
  /** Slow auto orbit (TSL only, visual). */
  setAutoOrbit?(on: boolean): void;
  readonly workshop?: {
    puddles: number; burning: number; full: boolean;
    /** Canisters standing (0–3) and the hottest one's heat (0–1). */
    bidons: number; bidonHeat: number;
    cloche: 'absent' | 'present' | 'lifting'; smother: number;
    plaque: 'absent' | 'present'; plateHeat: number;
  };
  dispose(): void;
  onMetrics(listener: (metrics: FlameCoreMetrics) => void): () => void;
  setObstacleMask(mask: Uint8Array | null): void;
  setExtraProps(objects: readonly THREE.Object3D[]): void;
  readonly domainScale?: number;
  readonly domainSteps?: DomainSteps;
  setPreset(id: PresetId, domainScale?: number, steps?: DomainSteps): void;
  setTier(tier: GridTier): void;
  /** C84: TSL only. Rebuild once on the current renderer, then call warmup(). */
  setMetalShape?(shape: MetalShape): void;
  configurePaddle?(preset: PresetId, tier: GridTier, enabled: boolean, pose?: PaddlePose | null, domainScale?: number, steps?: DomainSteps): void;
  configurePlacedRecipe?(recipe: PreparedRecipe, enabled: boolean, pose: PaddlePose | null, domainScale: number, steps: DomainSteps): void;
  readonly paddle?: Pick<ScenePaddle, 'mesh' | 'pose' | 'target' | 'targetAngle' | 'depthLimit' | 'setTarget'> | null;
  resetSimulation(): void;
  /** Field view (visual diagnosis); `scale` is the contrast, 1 = reference. */
  setDebugField?(field: FieldView, scale?: number): void;
  renderFrame(): void;
  getCameraPose(): CameraPose;
  setCameraPose(pose: CameraPose): void;
  applyOverrides(overrides: CoreOverrides): void;
  setFramingOffset(fraction: number): void;
  setToolInput(input: ToolAim | null): void;
  /** C206: the tool held on the scene at present. */
  readonly toolInUse?: ToolId | null;
  setSimulationPlayback?(playback: SimulationPlayback | null): void;
  setToolBrushes(brushes: readonly FlameBrush[]): void;
  setRenderParams(patch: Partial<FlameRenderParams>): void;
  setCombustion(patch: Partial<CombustionParams>): void;
  setGust?(gust?: WindGust): void;
  readonly effectiveWind?: [number, number, number];
  setFlow(patch: Partial<FlowParams>): void;
  pickWorld(ndcX: number, ndcY: number, water?: boolean, bellows?: boolean): Vec3 | null;
  /** C170.1: first drawn surface under a viewport position; optional (TSL core), pickWorld stays for the others. */
  pickSurface?(ndcX: number, ndcY: number): SurfacePick | null;
  /** C170: water aim on the drawn surfaces and the first contact of the pour; null when there is nothing to wet. */
  pickWater?(ndcX: number, ndcY: number): WaterAim | null;
  /** C170.1: revision of the built scene, carried by every SurfacePick. */
  readonly surfaceRevision?: number;
  /** C170: true when pickWater applies to this recipe; otherwise pickWorld keeps the aim. */
  readonly waterAimsAtSurfaces?: boolean;
  /** C251: true when the recipe has a weapon to take in hand; absent on wasm. */
  readonly handheld?: boolean;
  /** C251: pointer and trigger of the weapon in hand; null puts it down and gives the camera back. */
  setHandInput?(input: HandInput | null): void;
  /** C66: view parameters of a first-person recipe, null otherwise; absent on wasm (orbit only). */
  readonly firstPerson?: Readonly<FirstPersonParams> | null;
  /** C66: first-person view input; ignored by orbiting recipes. */
  setFirstPersonInput?(input: FirstPersonInput | null): void;
  /** C66: light or put out the carried tool's pilot (lit by default). */
  setCarriedPilot?(lit: boolean): void;
  readonly carriedPilot?: boolean;
  /**
   * C67: cast a spell from the next simulated step (aim: caster and aimed
   * point, world). A refusal carries a French message; absent on wasm.
   */
  castSpell?(id: SpellId, aim: SpellAim): SpellCastResult;
  /** C125 (TSL engine): light model in force, and the hot switch; null gives the choice back to profile and recipe. */
  readonly fireLightModel?: 'point' | 'field';
  setFireLightModel?(model: 'point' | 'field' | null): void;
  /** C126 (TSL engine): gain of the heat haze in force (0: none), and the hot switch; null gives the choice back to profile and recipe. */
  readonly heatHazeGain?: number;
  setHeatHazeMode?(mode: 'off' | 'on' | null): void;
  /** C127 (TSL engine): where the raymarch reads its detail noise, and the hot switch; null gives the choice back to the profile. */
  readonly detailNoise?: 'volume' | 'lattice';
  setDetailNoise?(source: 'volume' | 'lattice' | null): void;
  /** C167 (TSL engine): whether the detail noise follows the local flow, and the hot switch. */
  readonly detailFlow?: boolean;
  setDetailFlow?(on: boolean): void;
  /** C171.5 (TSL engine): the variant of Bois on screen, and the one to use from the next build on. */
  readonly foyerMode?: FoyerMode | null;
  setFoyer?(mode: FoyerMode | null): void;
  /** C176.2 (TSL engine): places for logs added to the fire on screen (null: none), and the drop of one log. */
  readonly logFeed?: { readonly count: number; readonly capacity: number; readonly falling: boolean; readonly lit: boolean } | null;
  addLog?(): boolean;
  /** C177 (TSL engine): speed of the wood against its flames (null: no wood that burns by itself), and the fireplace to watch: slow wood, logs that feed themselves, a camera that hardly moves. */
  readonly woodPace?: number | null;
  setWoodPace?(pace: number): void;
  readonly hearthside?: boolean;
  setHearthside?(on: boolean): boolean;
  /** C213 (TSL engine): where the lighting of the logs stands (null: nothing to light by hand), fresh logs laid cold, and a match to them. */
  readonly hearthLighting?: { readonly phase: LightingPhase; readonly growth: number; readonly damp: boolean } | null;
  layHearth?(): boolean;
  lightHearth?(wait?: number): boolean;
  /** C202 (TSL engine): whether the candle on screen burns (null: no candle), a breath on its wick, and a match. */
  /** C207: `spent` when no wax is left, `left` its share. */
  readonly candle?: { readonly lit: boolean; readonly spent?: boolean; readonly left?: number } | null;
  blowCandle?(): boolean;
  lightCandle?(): boolean;
  /** C203 (TSL engine): a house on screen that can be saved, the rescue under way (null: none), its start, and one count of the house (outside the frame loop). */
  readonly canRescue?: boolean;
  readonly rescue?: RescueView | null;
  startRescue?(): boolean;
  countHouse?(): Promise<void>;
  /** C178 (TSL engine): whether the smoke is sculpted (render/smokeLook.ts), and the hot switch. */
  readonly smokeLook?: boolean;
  setSmokeLook?(choice: boolean | null): void;
  /** C188 (TSL engine): whether the fire is drawn as thin luminous sheets (render/flameSheets.ts; null: not offered on this flame), and the hot switch. */
  readonly flameSheets?: boolean | null;
  setFlameSheets?(choice: boolean | null): void;
  /** F01 trial (TSL engine): sheets alive, or null when the trial is off or the recipe has no logs. */
  readonly paperSheets?: number | null;
  /** F01 trial: throw a sheet on the logs; false when refused (off, three alive, not ready). */
  throwPaper?(): boolean;
  /** Hot-swappable hardware render profile (fluid / balanced / detailed / ultra / approx). */
  readonly renderProfile?: RenderProfileId;
  setRenderProfile?(profile: RenderProfileId): void;
  /**
   * C79: suspend the interactive loop, export frames, then restore it (also on
   * abort or error). Simulated time has advanced afterwards. Absent on wasm.
   */
  exportFrames?(request: FrameExportRequest): Promise<void>;
}

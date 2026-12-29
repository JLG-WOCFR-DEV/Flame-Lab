import type { HandInput } from '../fx/handheld.ts';
import { StagedSources } from '../fx/jet.ts';
import { drawStream, WeaponSprite } from './weaponSprite.ts';
import { windAtTime, type WindGust } from '../sim/windGust.ts';
/**
 * Approximated zero-WebGPU fallback & low-end engine (Canvas 2D + CPU 3D projection).
 * Implements the public FlameEngine contract so modest GPUs, software adapters,
 * battery-saving modes, and browsers without WebGPU still get a smooth, interactive
 * visual fire experience across all recipes, tools, spells and camera modes.
 *
 * All effects are visual. Zero per-frame heap allocations in the simulation/draw loop.
 */
import { coalLayout } from '../render/coalBed.ts';
import { steamImage, steamPose, drawWateringCan, fillWaterSpray, waterSprayVertices } from '../render/waterSpray.ts';
import { FIELD_BUDGETS, FlameField } from './flameField.ts';
import { BackdropPainter } from './BackdropPainter.ts';
import { PropPainter } from './PropPainter.ts';
import { WoodBurnState, type WoodBurnSummary } from './woodBurn.ts';
import type { AmbienceId, WeatherId } from '../render/ambience.ts';
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { BLACKBODY_TEMPERATURE_MAX_K, BLACKBODY_TEMPERATURE_MIN_K, blackbodyChromaticityRec709 } from '../../shared/blackbody.ts';
import { DEFAULT_DOMAIN_STEPS, validateDomainSteps, validateDomainScale, createGridSpec, type GridSpec, type GridTier } from '../sim/gridSpec.ts';
import { DEFAULT_COMBUSTION, type CombustionParams } from '../sim/combustion.ts';
import { DEFAULT_FLOW, type FlowParams } from '../sim/FlameSolver.ts';
import { DEFAULT_RENDER, blackbodyLutCoordinate, type FlameRenderParams } from '../render/flameShading.ts';
import { STEAM_LIFETIME, BED_SIZE, MAX_BRUSHES, WetFuel, estimateBrushPower, type FlameBrush, type Vec3 } from '../sim/emitters.ts';
import { getPreset, type FlamePreset, type PresetId } from '../presets.ts';
import { createShowSession, type ShowPosition, type ShowSession } from '../show/session.ts';
import { showDomain } from '../show/score.ts';
import { createSpellSpace, type SpellAim, type SpellId } from '../spells/grimoire.ts';
import { createSpellBook, scoreOccupancy, type SpellBook, type SpellBookState, type SpellCastResult } from '../spells/book.ts';
import {
  createCarriedSession, createFirstPersonSpace, createToolEar, createToolSession, eyeClearance, moveEye, viewBasis,
  type CarriedInput, type CarriedSession, type FirstPersonSpace, type ToolSession, type ToolSessionInput,
} from '../tools.ts';
import { createQualityState, resetQualityTiming, updateQuality, type QualityState } from '../quality.ts';
import type { RenderProfileId } from '../renderProfiles.ts';
import type {
  CameraPose, CoreOverrides, FirstPersonInput, FlameCoreMetrics, FlameCoreOptions, FlameEngine, SimulationPlayback, ToolAim,
} from '../engine/FlameEngine.ts';

const SIMULATION_DT = 1 / 60;
const MAX_PUFFS = 280;
const MAX_EMBERS = 96;
const IDLE_POINT: Vec3 = [0, 0, 0];
const IDLE_FORWARD: Vec3 = [0, 0, -1];
/** Ember colours by remaining life, dying red to fresh yellow. */
const EMBER_COLOURS = Array.from({ length: 8 }, (_, i) => `rgba(255,${100 + i * 16},${30 + i * 8},${(0.25 + i * 0.09).toFixed(2)})`);
const NO_BRUSHES: readonly FlameBrush[] = [];

type MutableVec3 = [number, number, number];
type MutableCarriedInput = { -readonly [K in keyof CarriedInput]: CarriedInput[K] };
type MutableToolSessionInput = { -readonly [K in keyof ToolSessionInput]: ToolSessionInput[K] };
type MutableMetrics = { -readonly [K in keyof FlameCoreMetrics]: FlameCoreMetrics[K] } & {
  activity: { fire: number; jet: number };
  fx: { -readonly [K in keyof NonNullable<FlameCoreMetrics['fx']>]: NonNullable<FlameCoreMetrics['fx']>[K] };
  show?: ShowPosition | null;
  spells?: Readonly<SpellBookState> | null;
};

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

/** Pure deterministic 32-bit LCG for reproducible approximated puffs & embers. */
export function nextApproxRandom(state: number): [number, number] {
  const next = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return [next, next / 4294967296];
}

/** Map a heat value through the shared blackbody model into display sRGB [0..255]. */
export function approxFlameRgb(heat: number, params: Pick<FlameRenderParams, 'kelvinBase' | 'kelvinPerHeat'>): [number, number, number] {
  const lut = blackbodyLutCoordinate(heat, params);
  const kelvin = BLACKBODY_TEMPERATURE_MIN_K + lut * (BLACKBODY_TEMPERATURE_MAX_K - BLACKBODY_TEMPERATURE_MIN_K);
  const [r, g, b] = blackbodyChromaticityRec709(kelvin);
  const toSrgb = (v: number) => Math.max(0, Math.min(255, Math.round(Math.pow(Math.max(0, v), 1 / 2.2) * 255)));
  return [toSrgb(r), toSrgb(g), toSrgb(b)];
}

export interface ApproxFrameProfile {
  readonly enabled: boolean;
  readonly frames: number;
  readonly updateMs: number;
  readonly projectionMs: number;
  readonly solidsMs: number;
  readonly tonguesMs: number;
  readonly shadeMs: number;
  readonly embersMs: number;
  readonly totalDrawMs: number;
  readonly unaccountedMs: number;
  readonly activePuffs: number;
  readonly activeEmbers: number;
  /** C218: size of the fire’s grid, 0 = finest. */
  readonly fieldLevel: number;
}

export class ApproxFlameEngine implements FlameEngine {
  readonly engineId = 'approx' as const;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
  readonly controls: OrbitControls;
  readonly startupTimings: Record<string, number> = { 'approx-init': 0 };
  startupPreparationMs = 0;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly resizeObserver: ResizeObserver;
  private readonly listeners = new Set<(metrics: FlameCoreMetrics) => void>();

  domainScale = 1;
  domainSteps = DEFAULT_DOMAIN_STEPS;
  private preset!: FlamePreset;
  private tier: GridTier;
  private grid!: GridSpec;
  private boundsMin = new THREE.Vector3();
  private boundsSize = new THREE.Vector3();
  private renderProfileId: RenderProfileId = 'approx';

  private _combustion: CombustionParams = { ...DEFAULT_COMBUSTION };
  private _flow: FlowParams = { ...DEFAULT_FLOW, wind: [...DEFAULT_FLOW.wind] };
  private _render: FlameRenderParams = { ...DEFAULT_RENDER };

  private qualityState: QualityState;
  private metrics: MutableMetrics;
  private gust?: WindGust;
  setGust(gust?: WindGust) { this.gust = gust; }
  get effectiveWind() { return windAtTime(this._flow.wind, this.gust, this.simulationTime); }
  private simulationTime = 0;
  private running = false;
  private paused = false;
  private disposed = false;
  private rafId = 0;
  private accumulator = 0;
  private lastTime = 0;
  private framingOffset = 0;
  private rngState = 0x5eed1234;
  // C186a: opt-in zero-allocation CPU profiling accumulators (no overhead when disabled).
  private profiling = false;
  private profDrawFrames = 0;
  private profUpdateSteps = 0;
  private profUpdateMs = 0;
  private profProjectionMs = 0;
  private profSolidsMs = 0;
  private profTonguesMs = 0;
  private profShadeMs = 0;
  private profEmbersMs = 0;
  private profTotalDrawMs = 0;
  private profActivePuffs = 0;
  private profActiveEmbers = 0;

  // Pre-allocated puff pool (struct-of-arrays, zero allocations in step/draw).
  private readonly puffActive = new Uint8Array(MAX_PUFFS);
  private readonly puffX = new Float32Array(MAX_PUFFS);
  private readonly puffY = new Float32Array(MAX_PUFFS);
  private readonly puffZ = new Float32Array(MAX_PUFFS);
  private readonly puffVx = new Float32Array(MAX_PUFFS);
  private readonly puffVy = new Float32Array(MAX_PUFFS);
  private readonly puffVz = new Float32Array(MAX_PUFFS);
  private readonly puffHeat = new Float32Array(MAX_PUFFS);
  private readonly puffSoot = new Float32Array(MAX_PUFFS);
  private readonly puffReaction = new Float32Array(MAX_PUFFS);
  private readonly puffRadius = new Float32Array(MAX_PUFFS);
  private readonly puffAge = new Float32Array(MAX_PUFFS);
  private readonly puffMaxAge = new Float32Array(MAX_PUFFS);
  private puffCursor = 0;

  // Pre-allocated ember pool.
  private readonly emberActive = new Uint8Array(MAX_EMBERS);
  private readonly emberX = new Float32Array(MAX_EMBERS);
  private readonly emberY = new Float32Array(MAX_EMBERS);
  private readonly emberZ = new Float32Array(MAX_EMBERS);
  private readonly emberVx = new Float32Array(MAX_EMBERS);
  private readonly emberVy = new Float32Array(MAX_EMBERS);
  private readonly emberVz = new Float32Array(MAX_EMBERS);
  private readonly emberAge = new Float32Array(MAX_EMBERS);
  private readonly emberMaxAge = new Float32Array(MAX_EMBERS);
  private emberCursor = 0;

  // Pre-allocated draw list.
  private readonly sortIndices = new Int32Array(MAX_PUFFS);
  private readonly sortDepths = new Float32Array(MAX_PUFFS);
  private readonly projVec = new THREE.Vector3();
  private readonly projVec2 = new THREE.Vector3();
  private readonly pickRaycaster = new THREE.Raycaster();
  private readonly pickNdc = new THREE.Vector2();
  private readonly pickNormal = new THREE.Vector3();
  private readonly pickPlane = new THREE.Plane();
  private readonly pickHit = new THREE.Vector3();
  private readonly pickMax = new THREE.Vector3();
  private readonly lookPoint = new THREE.Vector3();

  // Interactive tools, show, spells, first-person.
  private view: FirstPersonView | null = null;
  private carried: CarriedSession | null = null;
  private carriedPilotLit = true;
  private readonly carriedInput: MutableCarriedInput = {
    eye: IDLE_POINT, forward: IDLE_FORWARD, right: IDLE_FORWARD, up: IDLE_FORWARD, trigger: false, pilot: false, room: 0,
  };
  private coals: ReturnType<typeof coalLayout> = [];
  private wetFuel?: WetFuel;
  private toolBrushes: readonly FlameBrush[] = [];
  private readonly stepBrushes: FlameBrush[] = [];
  private readonly transientBrushes: FlameBrush[] = [];
  private showSession: ShowSession | null = null;
  private showStep = 0;
  private showSlots: Uint8Array | null = null;
  private spellBook: SpellBook | null = null;
  private spellStep = 0;
  toolRadiusScales: Partial<Record<ToolSessionInput['tool'], number>> = {};
  private readonly toolStepInput: MutableToolSessionInput = {
    tool: 'none', active: false, point: IDLE_POINT, cameraForward: IDLE_FORWARD, domainHeight: 1, room: 0,
  };
  private readonly frameIntervals = [0];
  private toolSession: ToolSession = createToolSession();
  /** C216: what the hand sounds like. The other effects have no sound here. */
  private readonly toolEar = createToolEar();
  private sessionBrushes: readonly FlameBrush[] = NO_BRUSHES;
  private playback: SimulationPlayback | null = null;
  private steamImage?: HTMLCanvasElement;
  private readonly sprayPositions = waterSprayVertices();
  // C218: the drawing. Mean flow and centre of the fire feed the noise and the light; they never touch a puff.
  private field: FlameField | null = null;
  private fieldCanvas: HTMLCanvasElement | null = null;
  private fieldImage: ImageData | null = null;
  private fieldLevel = 0;
  private slowFrames = 0;
  private fastFrames = 0;
  private pixelRatio = 1;
  private painter: PropPainter | null = null;
  private backdrop: BackdropPainter | null = null;
  private ambienceChoice: AmbienceId | null = null;
  private activeAmbience: AmbienceId = 'studio';
  private weather: WeatherId = 'aucune';
  private woodBurn: WoodBurnState | null = null;
  private readonly flowDir: MutableVec3 = [0, 1, 0];
  private flowRun = 0;
  private readonly fireCentre: MutableVec3 = [0, 0, 0];
  private firePower = 0;
  private readonly fieldLook = { grain: 1, fold: 0, gaps: 0, dirX: 0, dirY: -1, drift: 0, originX: 0, originY: 0, smoke: 60, warmth: 40, sharpen: 0, depthFeather: 0.04 };
  private toolInput: ToolAim | null = null;

  static async create(options: FlameCoreOptions): Promise<ApproxFlameEngine> {
    options.signal?.throwIfAborted();
    const start = performance.now();
    const engine = new ApproxFlameEngine(options);
    await engine.warmup();
    options.signal?.throwIfAborted();
    engine.startupPreparationMs = performance.now() - start;
    engine.startupTimings['approx-init'] = engine.startupPreparationMs;
    return engine;
  }

  private constructor(options: FlameCoreOptions) {
    this.canvas = options.canvas;
    this.ctx = typeof options.canvas.getContext === 'function' ? options.canvas.getContext('2d') : null;
    this.domainScale = validateDomainScale(options.domainScale ?? 1);
    this.domainSteps = validateDomainSteps(options.domainSteps ?? DEFAULT_DOMAIN_STEPS);
    this.tier = options.tier ?? 'S';
    this.ambienceChoice = options.ambience ?? null;
    this.qualityState = createQualityState(this.tier, { raySteps: 48, renderScale: 0.5, pressureCycles: 1, maxSubsteps: 1 });
    this.controls = new OrbitControls(this.camera, options.canvas);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.495;

    this.metrics = {
      fps: 0, frameIntervalMs: 0, cpuFrameMs: 0, substeps: 0, droppedSeconds: 0, simulationTime: 0,
      dispatchesPerStep: 0, tier: this.tier, dims: [0, 0, 0], preset: options.preset ?? 'bois',
      quality: this.qualityState, activity: { fire: 0, jet: 0 },
      fx: { blasts: 0, backdrafts: 0, ignitions: 0, powders: 0, sparks: 0, trail: 0, steam: 0, breath: 0, pour: 0, jets: 0, cuts: 0, pilot: 0 },
    };
    this.build(getPreset(options.preset ?? 'bois'), true);
    this.resizeObserver = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => this.resize())
      : ({ observe() {}, disconnect() {} } as unknown as ResizeObserver);
    this.resizeObserver.observe(options.canvas);
    this.resize();
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  async warmup(): Promise<void> {
    if (this.disposed) throw new Error('ApproxFlameEngine détruit.');
    // Seed a handful of steps so the flame is immediately visible on first frame.
    if (this.simulationTime === 0) {
      for (let i = 0; i < 18; i += 1) this.stepSimulation();
    }
    this.renderFrame();
  }

  start(): void {
    if (this.running || this.disposed) return;
    this.running = true;
    this.qualityState = resetQualityTiming(this.qualityState);
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.onFrame);
  }

  stop(): void {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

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
    this.disposed = true;
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.listeners.clear();
  }

  onMetrics(listener: (metrics: FlameCoreMetrics) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // ---------------------------------------------------------------------------
  // Getters & scene control
  // ---------------------------------------------------------------------------

  get presetId(): PresetId { return this.preset.id; }
  get gridTier(): GridTier { return this.tier; }
  get isRunning(): boolean { return this.running; }
  get isPaused(): boolean { return this.paused; }
  get quality(): Readonly<QualityState> { return this.qualityState; }
  get renderProfile(): RenderProfileId { return this.renderProfileId; }
  get ambienceId(): AmbienceId { return this.activeAmbience; }
  setAmbience(choice: AmbienceId | null): void {
    this.ambienceChoice = choice;
    if (this.preset) this.activeAmbience = this.resolveAmbience(this.preset);
  }
  setWeather(id: WeatherId): void { this.weather = id; }
  readWoodBurn(): WoodBurnSummary {
    return this.woodBurn?.summary() ?? { count: 0, meanFuel: 0, meanChar: 0, meanEmber: 0, meanWet: 0 };
  }
  get solverForTools(): { readonly grid: GridSpec; readonly bounds: { min: THREE.Vector3; size: THREE.Vector3 } } {
    return { grid: this.grid, bounds: { min: this.boundsMin.clone(), size: this.boundsSize.clone() } };
  }
  get renderParams(): Readonly<FlameRenderParams> { return this._render; }
  get combustion(): Readonly<CombustionParams> { return this._combustion; }
  get flow(): Readonly<FlowParams> { return this._flow; }
  get firstPerson(): FlameEngine['firstPerson'] { return this.preset.firstPerson ?? null; }
  get carriedPilot(): boolean { return this.carriedPilotLit; }

  setObstacleMask(_mask: Uint8Array | null): void { /* Approximated engine uses analytic props only. */ }
  setExtraProps(_objects: readonly THREE.Object3D[]): void { /* No 3D GLB rasterisation in Canvas 2D mode. */ }

  setPreset(id: PresetId, domainScale = 1, steps = DEFAULT_DOMAIN_STEPS): void {
    this.domainScale = validateDomainScale(domainScale);
    this.domainSteps = validateDomainSteps(steps);
    if (this.disposed) throw new Error('ApproxFlameEngine détruit.');
    this.build(getPreset(id), true);
  }

  setTier(tier: GridTier): void {
    if (tier === this.tier) return;
    if (this.disposed) throw new Error('ApproxFlameEngine détruit.');
    this.tier = tier;
    this.build(this.preset, false);
  }

  setRenderProfile(profile: RenderProfileId): void {
    this.renderProfileId = profile;
  }

  resetSimulation(): void {
    this.playback?.stop();
    this.wetFuel = undefined;
    this.woodBurn?.reset();
    this.clearParticles();
    this.simulationTime = 0;
    this.rngState = 0x5eed1234;
    this.showStep = 0;
    this.carried?.reset();
    this.spellBook?.reset();
    this.spellStep = 0;
    if (this.paused || !this.running) this.renderFrame();
  }

  getCameraPose(): CameraPose {
    if (this.staged.resting) return this.staged.resting;
    const p = this.camera.position;
    const t = this.controls.target;
    return { position: [p.x, p.y, p.z], target: [t.x, t.y, t.z], fov: this.camera.fov };
  }

  setCameraPose(pose: CameraPose): void {
    if (this.staged.resting) { this.staged.resting = pose; return; }
    this.camera.position.set(...pose.position);
    this.controls.target.set(...pose.target);
    this.camera.fov = pose.fov;
    this.camera.updateProjectionMatrix();
    if (this.view) this.poseView(this.view);
    else this.controls.update();
  }

  setFirstPersonInput(input: FirstPersonInput | null): void {
    const view = this.view;
    if (!view) return;
    const finite = (value: number | undefined, limit: number) => Number.isFinite(value) ? Math.max(-limit, Math.min(limit, value!)) : 0;
    view.input.yaw = finite(input?.yaw, Math.PI);
    view.input.pitch = finite(input?.pitch, Math.PI / 2);
    view.input.move = finite(input?.move, 1);
    view.input.turn = finite(input?.turn, 1);
    view.input.tilt = finite(input?.tilt, 1);
  }

  setCarriedPilot(lit: boolean): void { this.carriedPilotLit = lit === true; }

  applyOverrides(overrides: CoreOverrides): void {
    if (overrides.combustion) this.setCombustion(overrides.combustion);
    if (overrides.flow) this.setFlow(overrides.flow);
    if (overrides.render) this.setRenderParams(overrides.render);
  }

  setFramingOffset(fraction: number): void {
    this.framingOffset = Math.min(0.4, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
    this.applyFraming();
  }

  setToolInput(input: ToolAim | null): void {
    this.toolInput = input ? { ...input, point: [...input.point], cameraForward: [...input.cameraForward] } : null;
  }

  setSimulationPlayback(playback: SimulationPlayback | null): void {
    if (playback === this.playback) return;
    this.playback = playback;
    if (playback) {
      // A tool the user still holds keeps its input and starts again after the show.
      this.toolSession = createToolSession();
    }
    if (this.sessionBrushes.length === 0) return;
    const previous = this.sessionBrushes;
    this.sessionBrushes = NO_BRUSHES;
    const keep = (brush: FlameBrush) => !previous.includes(brush);
    this.toolBrushes = this.toolBrushes.filter(keep);
    this.stepBrushes.splice(0, this.stepBrushes.length, ...this.stepBrushes.filter(keep));
  }

  setToolBrushes(brushes: readonly FlameBrush[]): void {
    const room = MAX_BRUSHES - this.preset.brushes.length;
    this.sessionBrushes = NO_BRUSHES;
    this.toolBrushes = brushes.slice(0, Math.max(0, room));
  }

  setRenderParams(patch: Partial<FlameRenderParams>): void {
    this._render = { ...this._render, ...patch };
  }

  setCombustion(patch: Partial<CombustionParams>): void {
    this._combustion = { ...this._combustion, ...patch };
  }

  setFlow(patch: Partial<FlowParams>): void {
    this._flow = { ...this._flow, ...patch, wind: [...(patch.wind ?? this._flow.wind)] as [number, number, number] };
  }

  castSpell(id: SpellId, aim: SpellAim): SpellCastResult {
    if (!this.spellBook) throw new Error('Sorts indisponibles avant la construction de la recette.');
    return this.spellBook.cast(id, aim, this.spellStep, (steps) => MAX_BRUSHES - this.preset.brushes.length - this.showPeak(this.showStep, steps));
  }

  pickWorld(ndcX: number, ndcY: number, water = false, bellows = false): Vec3 | null {
    this.pickNdc.set(ndcX, ndcY);
    this.pickRaycaster.setFromCamera(this.pickNdc, this.camera);
    const bed = this.preset?.brushes[0];
    if ((water || bellows) && bed?.id === 'nappe') {
      const { origin, direction } = this.pickRaycaster.ray;
      const t = (bed.a[1] - origin.y) / direction.y;
      const x = origin.x + direction.x*t, z = origin.z + direction.z*t;
      if (t >= 0 && Math.abs(x-bed.a[0]) <= bed.b[0] && Math.abs(z-bed.a[2]) <= bed.b[2]) return [x, bed.a[1], z];
    }
    this.camera.getWorldDirection(this.pickNormal);
    this.pickNormal.y = 0;
    if (this.pickNormal.lengthSq() < 1e-8) this.pickNormal.set(0, 0, -1);
    this.pickNormal.normalize();
    this.pickPlane.setFromNormalAndCoplanarPoint(this.pickNormal, this.controls.target);
    if (!this.pickRaycaster.ray.intersectPlane(this.pickPlane, this.pickHit)) return null;
    this.pickMax.copy(this.boundsMin).add(this.boundsSize);
    this.pickHit.clamp(this.boundsMin, this.pickMax);
    return [this.pickHit.x, this.pickHit.y, this.pickHit.z];
  }

  renderFrame(): void {
    if (this.disposed) return;
    if (this.view) this.placeView();
    else if (!this.staged.look(this, this.paused, 0)) this.controls.update();
    this.draw();
  }

  // ---------------------------------------------------------------------------
  // Internals: build, simulation & Canvas 2D rendering
  // ---------------------------------------------------------------------------

  private resolveAmbience(preset: FlamePreset): AmbienceId {
    return this.ambienceChoice ?? preset.ambience ?? (preset.id === 'bois' || preset.id === 'brasier' ? 'clairiere' : 'studio');
  }

  private build(preset: FlamePreset, applyCamera: boolean): void {
    this.playback?.stop();
    this.wetFuel = undefined;
    this.coals = preset.id === 'brasier' ? coalLayout(preset.brushes[0]) : [];
    this.preset = preset;
    this.woodBurn = new WoodBurnState(preset);
    this.activeAmbience = this.resolveAmbience(preset);
    this.painter = null;
    this.grid = createGridSpec(this.tier, preset.worldHeight * (this.domainScale ?? 1), preset.aspect, this.domainSteps);
    const [wx, wy, wz] = this.grid.worldSize;
    this.boundsMin.set(-wx / 2, 0, -wz / 2);
    this.boundsSize.set(wx, wy, wz);
    this._combustion = { ...DEFAULT_COMBUSTION, ...preset.combustion };
    this._flow = { ...DEFAULT_FLOW, ...preset.flow, wind: [...(preset.flow.wind ?? DEFAULT_FLOW.wind)] };
    this._render = { ...DEFAULT_RENDER, ...preset.render };
    this.clearParticles();
    this.simulationTime = 0;
    this.rngState = 0x5eed1234;
    this.toolBrushes = [];
    this.toolSession = createToolSession();
    this.sessionBrushes = NO_BRUSHES;
    this.showSession = preset.show
      ? createShowSession(preset.show, showDomain(this.grid.worldSize), MAX_BRUSHES - preset.brushes.length, SIMULATION_DT)
      : null;
    this.showStep = 0;
    this.showSlots = preset.show ? scoreOccupancy(preset.show, SIMULATION_DT) : null;
    this.spellBook = createSpellBook(createSpellSpace(showDomain(this.grid.worldSize), preset.solids), SIMULATION_DT);
    this.spellStep = 0;
    this.staged.leave(this);
    const wasFirstPerson = Boolean(this.view);
    this.view = null;
    this.carried = null;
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
      const space = createFirstPersonSpace(
        { min: [this.boundsMin.x, this.boundsMin.y, this.boundsMin.z], max: [this.boundsMin.x + wx, this.boundsMin.y + wy, this.boundsMin.z + wz] },
        preset.solids,
        preset.firstPerson,
      );
      const [ex, ey, ez] = preset.camera.position;
      this.view = {
        space, eye: [ex, ey, ez], heading: 0, pitch: 0, forward: [1, 0, 0], right: [0, 0, 1], up: [0, 1, 0],
        input: { yaw: 0, pitch: 0, move: 0, turn: 0, tilt: 0 },
      };
      this.carried = createCarriedSession(space);
      this.carriedPilotLit = true;
      this.controls.enabled = false;
      this.poseView(this.view);
    } else if (wasFirstPerson) {
      this.controls.enabled = true;
    }
    this.metrics = {
      ...this.metrics,
      carried: this.carried?.state ?? null,
      spells: this.spellBook.state,
      show: this.showSession?.locate(0, { step: 0, beat: 0, tableau: '', ended: false }) ?? null,
      preset: preset.id,
      tier: this.tier,
      dims: this.grid.dims,
      dispatchesPerStep: 0,
      quality: this.qualityState,
    };
  }

  private clearParticles(): void {
    this.flowDir[0] = 0; this.flowDir[1] = 1; this.flowDir[2] = 0;
    this.fireCentre[0] = 0; this.fireCentre[1] = 0; this.fireCentre[2] = 0;
    this.flowRun = 0; this.firePower = 0;
    this.puffActive.fill(0);
    this.emberActive.fill(0);
    this.puffCursor = 0;
    this.emberCursor = 0;
  }

  private rand(): number {
    const [next, value] = nextApproxRandom(this.rngState);
    this.rngState = next;
    return value;
  }

  private showPeak(from: number, count: number): number {
    const slots = this.showSlots;
    if (!slots) return 0;
    let peak = 0;
    for (let step = from, end = Math.min(slots.length, from + count); step < end; step += 1) peak = Math.max(peak, slots[step]);
    return peak;
  }

  private readonly onFrame = (now: number): void => {
    if (!this.running || this.disposed) return;
    const started = performance.now();
    const rawIntervalMs = now - this.lastTime;
    this.lastTime = now;
    if ((typeof document !== 'undefined' && document.hidden) || rawIntervalMs > 250) {
      this.qualityState = resetQualityTiming(this.qualityState);
      this.accumulator = 0;
      this.rafId = requestAnimationFrame(this.onFrame);
      return;
    }
    const interval = Math.min(0.1, Math.max(0, rawIntervalMs / 1000));
    this.frameIntervals[0] = rawIntervalMs;
    this.qualityState = updateQuality(this.qualityState, this.frameIntervals);
    this.accumulator = this.paused ? 0 : this.accumulator + interval;
    let substeps = 0;
    if (this.view) this.advanceView(interval);
    while (this.accumulator >= SIMULATION_DT && substeps < 1) {
      this.stepSimulation();
      this.accumulator -= SIMULATION_DT;
      substeps += 1;
    }
    let dropped = 0;
    if (this.accumulator >= SIMULATION_DT) {
      dropped = this.accumulator;
      this.accumulator %= SIMULATION_DT;
    }
    if (!this.view && !this.staged.look(this, this.paused, this.accumulator)) this.controls.update();
    this.draw();

    const cpu = performance.now() - started;
    const m = this.metrics;
    const intervalMs = interval * 1000;
    m.frameIntervalMs = m.frameIntervalMs === 0 ? intervalMs : m.frameIntervalMs + (intervalMs - m.frameIntervalMs) * 0.08;
    m.cpuFrameMs += (cpu - m.cpuFrameMs) * 0.08;
    this.watchCost(m.cpuFrameMs);
    m.substeps = substeps;
    m.droppedSeconds += dropped;
    m.simulationTime = this.simulationTime;
    m.quality = this.qualityState;
    if (this.showSession && m.show) this.showSession.locate(this.showStep, m.show);
    this.updateActivity();
    m.fps = m.frameIntervalMs > 0 ? 1000 / m.frameIntervalMs : 0;
    for (const listener of this.listeners) listener(m);
    this.rafId = requestAnimationFrame(this.onFrame);
  };

  private advanceTools(dt: number): readonly FlameBrush[] {
    const scriptedAim = this.playback?.sample(dt);
    const playback = this.playback;
    const aim = playback ? scriptedAim : this.toolInput;
    const input = this.toolStepInput;
    input.tool = aim?.tool ?? 'none';
    input.radiusScale = playback ? undefined : this.toolRadiusScales?.[input.tool];
    input.active = aim?.active ?? false;
    input.point = aim?.point ?? IDLE_POINT;
    input.cameraForward = aim?.cameraForward ?? IDLE_FORWARD;
    input.domainHeight = this.preset.worldHeight;
    const show = this.showSession ? this.showSession.sample(this.showStep) : NO_BRUSHES;
    if (this.showSession && this.showStep < this.showSession.totalSteps) this.showStep += 1;
    const spells = this.spellBook ? this.spellBook.sample(this.spellStep++) : NO_BRUSHES;
    const carried = this.advanceCarried(dt, MAX_BRUSHES - this.preset.brushes.length - show.length - spells.length);
    input.room = MAX_BRUSHES - this.preset.brushes.length - show.length - spells.length - carried.length;
    const brushes = (playback?.tools ?? this.toolSession).updateReused(dt, input);
    this.toolEar(this.metrics.fx, brushes, input.domainHeight);
    this.sessionBrushes = brushes;
    const merged = this.transientBrushes;
    let slot = 0;
    for (let i = 0; i < show.length; i += 1) merged[slot++] = show[i];
    for (let i = 0; i < spells.length; i += 1) merged[slot++] = spells[i];
    for (let i = 0; i < carried.length; i += 1) merged[slot++] = carried[i];
    for (let i = 0; i < brushes.length; i += 1) merged[slot++] = brushes[i];
    merged.length = slot;
    this.toolBrushes = merged;
    const combined = this.stepBrushes;
    let count = 0;
    if (!this.wetFuel && brushes.some(b => b.kind === 'quench')) this.wetFuel = new WetFuel();
    const { stream } = this.preset;
    for (const source of stream ? this.staged.standIn(stream, this.simulationTime, dt) : this.preset.brushes) {
      combined[count++] = this.wetFuel?.apply(source, brushes, this.preset.worldHeight, dt, this.simulationTime) ?? source;
    }
    for (let i = 0; i < merged.length; i += 1) combined[count++] = merged[i];
    combined.length = count;
    return combined;
  }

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

  /** C186a: enable or disable opt-in CPU profiling (zero allocations during step/draw). */
  setProfiling(enabled: boolean): void {
    this.profiling = Boolean(enabled);
    this.profDrawFrames = 0;
    this.profUpdateSteps = 0;
    this.profUpdateMs = 0;
    this.profProjectionMs = 0;
    this.profSolidsMs = 0;
    this.profTonguesMs = 0;
    this.profShadeMs = 0;
    this.profEmbersMs = 0;
    this.profTotalDrawMs = 0;
    this.profActivePuffs = 0;
    this.profActiveEmbers = 0;
  }

  /** C186a: snapshot averaged per-step/per-frame CPU timings and counts. */
  readProfile(): ApproxFrameProfile {
    const df = this.profDrawFrames;
    const us = this.profUpdateSteps;
    const updateMs = us > 0 ? this.profUpdateMs / us : 0;
    const projectionMs = df > 0 ? this.profProjectionMs / df : 0;
    const solidsMs = df > 0 ? this.profSolidsMs / df : 0;
    const tonguesMs = df > 0 ? this.profTonguesMs / df : 0;
    const shadeMs = df > 0 ? this.profShadeMs / df : 0;
    const embersMs = df > 0 ? this.profEmbersMs / df : 0;
    const totalDrawMs = df > 0 ? this.profTotalDrawMs / df : 0;
    const unaccountedMs = Math.max(0, totalDrawMs - (projectionMs + solidsMs + tonguesMs + shadeMs + embersMs));
    return {
      enabled: this.profiling,
      frames: df,
      updateMs,
      projectionMs,
      solidsMs,
      tonguesMs,
      shadeMs,
      embersMs,
      totalDrawMs,
      unaccountedMs,
      activePuffs: df > 0 ? this.profActivePuffs / df : 0,
      activeEmbers: df > 0 ? this.profActiveEmbers / df : 0,
      fieldLevel: this.fieldLevel,
    };
  }

  private stepSimulation(): void {
    const profT0 = this.profiling ? performance.now() : 0;
    const dt = SIMULATION_DT;
    const brushes = this.advanceTools(dt);
    const hScale = this.preset.worldHeight;
    this.woodBurn?.step(dt, brushes, hScale, this.wetFuel, this.simulationTime);
    const flow = this._flow;
    const comb = this._combustion;

    // 1. Spawn flame puffs and embers from active brushes.
    for (let b = 0; b < brushes.length; b += 1) {
      const brush = brushes[b];
      if (!brush.enabled) continue;
      if (brush.kind === 'fuel' || brush.kind === 'heat') {
        const propIdx = this.woodBurn ? this.woodBurn.propForBrush(b) : -1;
        const burnScale = propIdx >= 0 && this.woodBurn ? this.woodBurn.fireScale(propIdx) : 1;
        const spawnCount = brush.kind === 'fuel' ? (brushes.length > 3 ? 2 : 3) : 1;
        for (let s = 0; s < spawnCount; s += 1) this.spawnPuff(brush, hScale, burnScale);
        if (this.preset.embers?.rate && this.rand() < 0.35) this.spawnEmber(brush, hScale);
      }
    }

    // 2. Integrate thermal puffs with buoyancy, wind, turbulence, cooling, quench & force brushes.
    const dragFactor = Math.exp(-Math.max(0, flow.drag) * dt);
    const linearCool = Math.exp(-Math.max(0.2, comb.linearCooling * 0.45) * dt);
    const sootDecay = Math.exp(-Math.max(0.1, comb.sootDissipation * 0.6) * dt);
    const t = this.simulationTime;
    const wind = this.effectiveWind;
    const maxY = this.boundsMin.y + this.boundsSize.y;

    for (let i = 0; i < MAX_PUFFS; i += 1) {
      if (!this.puffActive[i]) continue;
      const age = this.puffAge[i] + dt;
      if (age >= this.puffMaxAge[i]) { this.puffActive[i] = 0; continue; }
      this.puffAge[i] = age;

      let px = this.puffX[i], py = this.puffY[i], pz = this.puffZ[i];
      let vx = this.puffVx[i], vy = this.puffVy[i], vz = this.puffVz[i];
      let heat = this.puffHeat[i], soot = this.puffSoot[i];

      // Analytic swirl turbulence.
      const freq = Math.max(0.5, flow.turbulenceScale * 0.45);
      const turb = flow.turbulence * 0.14 * hScale * 0.45;
      const ax = wind[0] + Math.sin(py * freq - t * 4.2 + i * 0.7) * turb;
      const ay = wind[1] + heat * flow.buoyancy * 0.32 - soot * flow.sootWeight * 0.2;
      const az = wind[2] + Math.cos(py * freq - t * 3.7 + i * 1.1) * turb;

      vx = (vx + ax * dt) * dragFactor;
      vy = (vy + ay * dt) * dragFactor;
      vz = (vz + az * dt) * dragFactor;

      // Apply interactive force and quench brushes directly on nearby puffs.
      for (let b = 0; b < brushes.length; b += 1) {
        const brush = brushes[b];
        if (!brush.enabled || (brush.kind !== 'quench' && brush.kind !== 'force')) continue;
        const dx = px - brush.a[0], dy = py - brush.a[1], dz = pz - brush.a[2];
        const reach = Math.max(brush.radius + brush.softness, hScale * 0.12);
        const dist2 = dx * dx + dy * dy + dz * dz;
        if (dist2 > reach * reach) continue;
        const falloff = 1 - Math.sqrt(dist2) / reach;
        if (brush.kind === 'quench') {
          heat *= Math.max(0, 1 - falloff * 12 * dt);
          soot = Math.min(2, soot + falloff * 0.6 * dt);
        } else {
          // C186a: outil-souffle puts its force in brush.strength (speed === 0).
          const forceScale = brush.strength > 0 ? brush.strength * 0.25 : brush.speed * 6;
          vx += brush.direction[0] * forceScale * falloff * dt;
          vy += brush.direction[1] * forceScale * falloff * dt;
          vz += brush.direction[2] * forceScale * falloff * dt;
          if (brush.id === 'outil-souffle' && heat > 0.25) {
            heat = Math.min(2.2, heat + falloff * 0.65 * dt);
          }
        }
      }

      px += vx * dt; py += vy * dt; pz += vz * dt;
      if (py < 0) { py = 0; vy = Math.max(0, vy); }
      if (py > maxY * 1.15) { this.puffActive[i] = 0; continue; }

      const prevHeat = heat;
      heat *= linearCool;
      // Radiative cooling + soot growth as flame cools into smoke.
      heat = heat / Math.pow(1 + 3 * comb.radiativeCooling * 0.18 * heat * heat * heat * dt, 1 / 3);
      soot = soot * sootDecay + Math.max(0, prevHeat - heat) * comb.sootYield * 0.85;

      this.puffX[i] = px; this.puffY[i] = py; this.puffZ[i] = pz;
      this.puffVx[i] = vx; this.puffVy[i] = vy; this.puffVz[i] = vz;
      this.puffHeat[i] = heat;
      this.puffSoot[i] = soot;
      this.puffReaction[i] *= Math.exp(-8 * dt);
      this.puffRadius[i] += hScale * 0.055 * dt;
    }

    this.readFlow(dt);

    // 3. Integrate rising glowing embers.
    for (let i = 0; i < MAX_EMBERS; i += 1) {
      if (!this.emberActive[i]) continue;
      const age = this.emberAge[i] + dt;
      if (age >= this.emberMaxAge[i]) { this.emberActive[i] = 0; continue; }
      this.emberAge[i] = age;
      this.emberVx[i] += (wind[0] + Math.sin(t * 9 + i) * flow.turbulence * 0.12) * dt;
      this.emberVy[i] += (flow.buoyancy * 0.14 - 0.18) * dt;
      this.emberVz[i] += (wind[2] + Math.cos(t * 8.3 + i) * flow.turbulence * 0.12) * dt;
      this.emberX[i] += this.emberVx[i] * dt;
      this.emberY[i] += this.emberVy[i] * dt;
      this.emberZ[i] += this.emberVz[i] * dt;
      if (this.emberY[i] < 0) { this.emberY[i] = 0; this.emberActive[i] = 0; }
    }

    this.simulationTime += dt;
    if (this.profiling) {
      this.profUpdateMs += performance.now() - profT0;
      this.profUpdateSteps += 1;
    }
  }

  /** C218: mean course and centre of the hot gas, smoothed over a third of a second. Reads the puffs only. */
  private readFlow(dt: number): void {
    let sum = 0, vx = 0, vy = 0, vz = 0, x = 0, y = 0, z = 0;
    for (let i = 0; i < MAX_PUFFS; i += 1) {
      if (!this.puffActive[i]) continue;
      const heat = this.puffHeat[i];
      sum += heat;
      vx += this.puffVx[i] * heat; vy += this.puffVy[i] * heat; vz += this.puffVz[i] * heat;
      x += this.puffX[i] * heat; y += this.puffY[i] * heat; z += this.puffZ[i] * heat;
    }
    const ease = 1 - Math.exp(-3 * dt), power = Math.min(1, sum / 60);
    this.firePower += (power - this.firePower) * ease;
    if (sum <= 0) return;
    const speed = Math.max(1e-6, Math.hypot(vx, vy, vz)), dir = this.flowDir, centre = this.fireCentre;
    // The pattern slides a little slower than the gas: folds stay readable.
    this.flowRun += speed / sum * 0.8 * dt;
    dir[0] += (vx / speed - dir[0]) * ease; dir[1] += (vy / speed - dir[1]) * ease; dir[2] += (vz / speed - dir[2]) * ease;
    const jump = this.simulationTime < 0.05 ? 1 : ease;
    centre[0] += (x / sum - centre[0]) * jump; centre[1] += (y / sum - centre[1]) * jump; centre[2] += (z / sum - centre[2]) * jump;
  }

  private spawnPuff(brush: FlameBrush, hScale: number, burnScale = 1): void {
    const slot = this.puffCursor;
    this.puffCursor = (this.puffCursor + 1) % MAX_PUFFS;
    let x = brush.a[0], y = brush.a[1], z = brush.a[2];
    if (brush.shape === 'capsule') {
      const u = this.rand();
      x = brush.a[0] + (brush.b[0] - brush.a[0]) * u;
      y = brush.a[1] + (brush.b[1] - brush.a[1]) * u;
      z = brush.a[2] + (brush.b[2] - brush.a[2]) * u;
    } else if (brush.shape === 'box') {
      x += (this.rand() * 2 - 1) * brush.b[0];
      y += (this.rand() * 2 - 1) * brush.b[1];
      z += (this.rand() * 2 - 1) * brush.b[2];
    }
    if (brush.id === 'nappe' && this.wetFuel?.revision) {
      const cell = (value: number, axis: 0 | 2) => Math.min(BED_SIZE - 1, Math.max(0,
        Math.floor(((value - brush.a[axis]) / brush.b[axis] + 1) * BED_SIZE / 2)));
      if (this.rand() * 255 >= this.wetFuel.bed[cell(z, 2) * BED_SIZE + cell(x, 0)]) return;
    }
    const spread = Math.max(brush.radius, hScale * 0.015);
    x += (this.rand() * 2 - 1) * spread;
    y += (this.rand() - 0.3) * spread * 0.6;
    z += (this.rand() * 2 - 1) * spread;

    this.puffActive[slot] = 1;
    this.puffX[slot] = x; this.puffY[slot] = Math.max(0, y); this.puffZ[slot] = z;
    const speed = brush.speed || 0;
    this.puffVx[slot] = brush.direction[0] * speed * 0.45 + (this.rand() - 0.5) * hScale * 0.2;
    this.puffVy[slot] = brush.direction[1] * speed * 0.45 + hScale * (0.18 + this.rand() * 0.25);
    this.puffVz[slot] = brush.direction[2] * speed * 0.45 + (this.rand() - 0.5) * hScale * 0.2;
    const flicker = 1 + (this.rand() - 0.5) * (brush.flicker ?? 0.4);
    const heatScale = burnScale >= 0.999 ? 1 : 0.72 + 0.28 * burnScale;
    const radiusScale = burnScale >= 0.999 ? 1 : 0.8 + 0.2 * burnScale;
    this.puffHeat[slot] = Math.max(0.4, (brush.heat ?? 0.85) * 1.45 * flicker * heatScale);
    this.puffSoot[slot] = 0.04 + this._combustion.sootYield * 0.15;
    this.puffReaction[slot] = brush.kind === 'fuel' ? 1 : 0;
    this.puffRadius[slot] = Math.max(brush.radius * 1.25, hScale * 0.045) * radiusScale;
    this.puffAge[slot] = 0;
    this.puffMaxAge[slot] = 0.55 + this.rand() * 0.85;
  }

  private spawnEmber(brush: FlameBrush, hScale: number): void {
    const slot = this.emberCursor;
    this.emberCursor = (this.emberCursor + 1) % MAX_EMBERS;
    const u = this.rand();
    const end = brush.shape === 'capsule' ? brush.b : brush.a;
    this.emberActive[slot] = 1;
    this.emberX[slot] = brush.a[0] + (end[0] - brush.a[0]) * u + (this.rand() - 0.5) * brush.radius;
    this.emberY[slot] = Math.max(0.01, brush.a[1] + (end[1] - brush.a[1]) * u);
    this.emberZ[slot] = brush.a[2] + (end[2] - brush.a[2]) * u + (this.rand() - 0.5) * brush.radius;
    this.emberVx[slot] = (this.rand() - 0.5) * hScale * 0.35;
    this.emberVy[slot] = hScale * (0.45 + this.rand() * 0.6);
    this.emberVz[slot] = (this.rand() - 0.5) * hScale * 0.35;
    this.emberAge[slot] = 0;
    this.emberMaxAge[slot] = 0.9 + this.rand() * 1.5;
  }

  /** C218: a weak machine gets a coarser fire, not a slower one. `ms` is the smoothed time of a frame. Two thresholds far apart: it never flutters. */
  private watchCost(ms: number): void {
    this.slowFrames = ms > 11 ? this.slowFrames + 1 : 0;
    this.fastFrames = ms < 4 ? this.fastFrames + 1 : 0;
    const level = this.slowFrames > 90 ? this.fieldLevel + 1 : this.fastFrames > 480 ? this.fieldLevel - 1 : this.fieldLevel;
    if (level === this.fieldLevel) return;
    this.slowFrames = 0; this.fastFrames = 0;
    if (level < 0 || level >= FIELD_BUDGETS.length) return;
    this.fieldLevel = level;
    this.resize();
  }

  private openField(w: number, h: number): FlameField {
    let field = this.field;
    if (field && field.screenWidth === w && field.screenHeight === h) return field;
    field = this.field = new FlameField(w, h, FIELD_BUDGETS[this.fieldLevel]);
    const canvas = this.fieldCanvas ??= document.createElement('canvas');
    canvas.width = field.maxWidth; canvas.height = field.maxHeight;
    this.fieldImage = null;
    return field;
  }

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.canvas.width, h = this.canvas.height;
    if (w <= 0 || h <= 0) return;

    const prof = this.profiling;
    const drawStart = prof ? performance.now() : 0;
    let activeEmbers = 0;

    this.camera.updateMatrixWorld();
    this.camera.updateProjectionMatrix();
    const focalPx = (h * 0.5) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const flicker = 0.88 + 0.08 * Math.sin(this.simulationTime * 11.3) + 0.04 * Math.sin(this.simulationTime * 23.1);

    // 1. Pre-project puffs to size the field grid (so solids can write occlusion depth in one pass).
    const field = this.openField(w, h), rParams = this._render, floor = rParams.heatFloor;
    const e = this.camera.matrixWorldInverse.elements, p = this.camera.projectionMatrix.elements;
    const { sortIndices: list, sortDepths: depths } = this;
    let count = 0, area = 0;
    for (let i = 0; i < MAX_PUFFS; i += 1) {
      if (!this.puffActive[i]) continue;
      const depth = -(e[2] * this.puffX[i] + e[6] * this.puffY[i] + e[10] * this.puffZ[i] + e[14]);
      if (depth <= this.camera.near) continue;
      const rad = Math.min(w * 0.3, this.puffRadius[i] * focalPx / depth);
      list[count] = i; depths[count] = depth; count += 1;
      const speed = Math.hypot(this.puffVx[i], this.puffVy[i], this.puffVz[i]);
      area += rad * rad * (5 * (1 + Math.min(2.2, speed * 0.16 / this.puffRadius[i])) + (this.puffSoot[i] > 0.03 ? 6 : 0));
    }
    field.begin(area);
    const projectedEnd = prof ? performance.now() : 0;

    // 2. Multi-plane parallax backdrop, ground and solids (filling the coarse occlusion depth buffer).
    const backdrop = this.backdrop ??= new BackdropPainter();
    backdrop.paint(ctx, this.camera, w, h, focalPx, this.activeAmbience, this.preset, this.fireCentre, this.firePower * flicker, this.fieldLevel);
    const painter = this.painter ??= new PropPainter(this.preset);
    painter.paint(ctx, this.camera, w, h, focalPx, this.fireCentre, this.firePower * flicker, this.coals, this.wetFuel, this.simulationTime, field, this.woodBurn, false);
    const solidsEnd = prof ? performance.now() : 0;

    // 3. Every puff becomes a depth-tested tongue in the field.
    const candle = Boolean(this.preset.candle), bed = this.preset.brushes[0]?.shape === 'box';
    const smokeGain = rParams.sootExtinction * (candle ? 0.004 : 0.03);
    // A wide bed spreads the same puffs thin.
    const fireGain = candle ? 0.2 : bed ? 0.62 : 0.2;
    const root = this.preset.props.some((prop) => prop.emissiveHeat) ? 0.62 : candle ? 0.5 : 0.28;
    const curl = Math.min(1, this._flow.turbulence / 5);
    const minFeather = this.preset.worldHeight * 0.006;
    const maxFeather = this.preset.worldHeight * 0.04;
    // A candle has one flame: its puffs close up on the line from the wick through the heart of the fire, wherever a breath bends it.
    let wickX = 0, wickY = 0, lean = 0;
    if (candle) {
      const wick = this.preset.brushes[this.preset.brushes.length - 1].b, c = this.fireCentre;
      this.projVec.set(wick[0], wick[1], wick[2]).project(this.camera); this.projVec2.set(c[0], c[1], c[2]).project(this.camera);
      wickX = (this.projVec.x * 0.5 + 0.5) * w; wickY = (0.5 - this.projVec.y * 0.5) * h;
      const rise = (this.projVec2.y - this.projVec.y) * 0.5 * h;
      lean = rise > 1 ? (this.projVec2.x - this.projVec.x) * 0.5 * w / rise : 0;
    }
    for (let k = 0; k < count; k += 1) {
      const i = list[k], depth = depths[k], x = this.puffX[i], y = this.puffY[i], z = this.puffZ[i];
      const cx = e[0] * x + e[4] * y + e[8] * z + e[12], cy = e[1] * x + e[5] * y + e[9] * z + e[13];
      let sx = ((p[0] * cx - p[8] * depth) / depth * 0.5 + 0.5) * w; const sy = (0.5 - (p[5] * cy - p[9] * depth) / depth * 0.5) * h;
      if (candle) { const line = wickX + lean * Math.max(0, wickY - sy); sx = line + (sx - line) * 0.35; }
      const rad = Math.min(w * 0.3, Math.max(2, this.puffRadius[i] * focalPx / depth));
      const age = this.puffAge[i], life = 1 - age / this.puffMaxAge[i], heat = this.puffHeat[i], soot = this.puffSoot[i];
      const feather = Math.min(maxFeather, Math.max(minFeather, this.puffRadius[i] * 0.65));
      if (soot > 0.03) {
        const amount = Math.min(0.6, soot * smokeGain * life);
        if (amount > 0.01) field.puff(sx, sy, Math.min(w * 0.35, rad * 1.45), amount, depth, feather);
      }
      const young = age < 0.14 ? this.puffReaction[i] * rParams.blueStrength * (1 - age / 0.14) : 0;
      const cold = Math.min(candle ? 0.02 : 0.12, young * 0.03);
      const over = heat - floor * 0.65;
      const fire = over > 0 ? Math.min(1.1, Math.pow(over, 1.35) * rParams.exposure * fireGain * life) : 0;
      if (fire < 0.01 && cold < 0.01) continue;
      // The course of this puff on the screen: its velocity without the part along the view.
      const vx = this.puffVx[i], vy = this.puffVy[i], vz = this.puffVz[i];
      const ux = e[0] * vx + e[4] * vy + e[8] * vz, uy = -(e[1] * vx + e[5] * vy + e[9] * vz);
      const speed = Math.hypot(ux, uy), stretch = Math.min(2.2, speed * 0.16 / this.puffRadius[i]);
      const dx = speed > 1e-6 ? ux / speed : 0, dy = speed > 1e-6 ? uy / speed : -1;
      const wide = rad * (0.42 + 0.5 * life) * (bed ? 1.3 : 1), long = rad * (1 + stretch);
      const side = i & 1 ? 1 : -1;
      // The puff is the foot of its tongue: nothing burns under the wood or the floor.
      const lift = long * root;
      field.tongue(sx + dx * lift, sy + dy * lift, dx, dy, long, wide, side * curl * (0.35 + 0.4 * (1 - life)), fire, 0, depth, feather);
      // The blue cup stays at the foot.
      if (cold > 0.01) field.tongue(sx + dx * rad * 0.3, sy + dy * rad * 0.3, dx, dy, rad * 0.8, rad * 0.75, 0, 0, cold, depth, feather);
    }
    const splatEnd = prof ? performance.now() : 0;

    // 4. Folds, gaps, colours, RCAS edge-adaptive sharpen, then one image on the canvas.
    if (field.x1 > field.x0) {
      const target = this.controls.target;
      const reach = Math.max(0.05, this.view ? 2 : this.camera.position.distanceTo(target));
      const grain = Math.max(field.cell * 3, this.preset.worldHeight * 0.075 * focalPx / reach);
      const dir = this.flowDir;
      const ux = e[0] * dir[0] + e[4] * dir[1] + e[8] * dir[2], uy = -(e[1] * dir[0] + e[5] * dir[1] + e[9] * dir[2]);
      const speed = Math.hypot(ux, uy);
      const calm = Math.min(1, this._flow.turbulence / 5);
      const anchor = this.projVec.set(target.x, target.y, target.z).project(this.camera);
      const look = this.fieldLook;
      look.grain = grain; look.fold = grain * 0.5 * calm; look.gaps = 0.8 * calm;
      look.dirX = speed > 1e-3 ? ux / speed : 0; look.dirY = speed > 1e-3 ? uy / speed : -1;
      look.drift = this.flowRun * focalPx / reach;
      look.originX = (anchor.x * 0.5 + 0.5) * w; look.originY = (0.5 - anchor.y * 0.5) * h;
      look.smoke = 26 + rParams.smokeAlbedo * 60; look.warmth = 40 + Math.min(80, rParams.fireGlow * 160);
      look.sharpen = candle ? 0.45 : (this.fieldLevel > 0 ? 0.8 : 0.62);
      look.depthFeather = Math.max(this.preset.worldHeight * 0.008, this.preset.worldHeight * 0.028);
      field.shade(rParams, rParams.blueColor, look);
      const screen = this.fieldCanvas!.getContext('2d')!;
      // The buffer is as wide as the frame under way; a new view on it only when the grid changes size.
      let image = this.fieldImage;
      if (!image || image.width !== field.width || image.height !== field.height) {
        image = this.fieldImage = new ImageData(field.pixels.subarray(0, field.width * field.height * 4), field.width, field.height);
      }
      const { x0, y0 } = field, bw = field.x1 - x0, bh = field.y1 - y0;
      screen.clearRect(0, 0, this.fieldCanvas!.width, this.fieldCanvas!.height);
      screen.putImageData(image, 0, 0, x0, y0, bw, bh);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.fieldCanvas!, 0, 0, field.width, field.height, 0, 0, field.width * field.cell, field.height * field.cell);
    }
    const jet = this.preset.stream && this.staged.pose(this.simulationTime);
    if (jet) { drawStream(ctx, this.camera, w, h, focalPx, this.staged.stream!); this.weaponSprite.draw(ctx, this.camera, w, h, jet); }
    const shadeEnd = prof ? performance.now() : 0;

    // 5. Embers: short streaks along their flight, hidden behind foreground solids.
    const emberMargin = this.preset.worldHeight * 0.006;
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let i = 0; i < MAX_EMBERS; i += 1) {
      if (!this.emberActive[i]) continue;
      activeEmbers += 1;
      const x = this.emberX[i], y = this.emberY[i], z = this.emberZ[i];
      const emberDepth = -(e[2] * x + e[6] * y + e[10] * z + e[14]);
      const head = this.projVec.set(x, y, z).project(this.camera);
      const tail = this.projVec2.set(x - this.emberVx[i] * 0.013, y - this.emberVy[i] * 0.013, z - this.emberVz[i] * 0.013).project(this.camera);
      if (Math.abs(head.z) > 1 || Math.abs(tail.z) > 1) continue;
      const headSx = (head.x + 1) * w / 2, headSy = (1 - head.y) * h / 2;
      if (field.isOccluded(headSx, headSy, emberDepth, emberMargin)) continue;
      const life = 1 - this.emberAge[i] / this.emberMaxAge[i];
      ctx.strokeStyle = EMBER_COLOURS[Math.min(EMBER_COLOURS.length - 1, Math.floor(life * EMBER_COLOURS.length))];
      ctx.lineWidth = (0.7 + life * 0.9) * this.pixelRatio;
      ctx.beginPath();
      ctx.moveTo((tail.x + 1) * w / 2, (1 - tail.y) * h / 2);
      ctx.lineTo(headSx, headSy);
      ctx.stroke();
    }
    if (prof) {
      const end = performance.now();
      this.profSolidsMs += solidsEnd - projectedEnd;
      this.profProjectionMs += projectedEnd - drawStart;
      this.profTonguesMs += splatEnd - solidsEnd;
      this.profShadeMs += shadeEnd - splatEnd;
      this.profEmbersMs += end - shadeEnd;
      this.profTotalDrawMs += end - drawStart;
      this.profActivePuffs += count;
      this.profActiveEmbers += activeEmbers;
      this.profDrawFrames += 1;
    }
    ctx.globalCompositeOperation = 'source-over';
    if (this.weather !== 'aucune') {
      const fireProj = this.projVec.set(this.fireCentre[0], this.fireCentre[1], this.fireCentre[2]).project(this.camera);
      backdrop.paintWeather(ctx, w, h, this.weather, this.simulationTime, this.effectiveWind[0], (fireProj.x + 1) * w * 0.5, (1 - fireProj.y) * h * 0.5, this.firePower * flicker);
    }
    for (const puff of this.wetFuel?.steam ?? []) {
      if (this.simulationTime-puff.born >= STEAM_LIFETIME) continue;
      const pose = steamPose(puff, this.simulationTime);
      const point = this.projVec.set(pose.x,pose.y,pose.z);
      const distance = -this.projVec2.copy(point).applyMatrix4(this.camera.matrixWorldInverse).z;
      point.project(this.camera);
      if (distance <= 0 || Math.abs(point.z)>1) continue;
      const size = pose.size*h*this.camera.projectionMatrix.elements[5]/(2*distance);
      ctx.globalAlpha = pose.opacity;
      ctx.drawImage(this.steamImage ??= steamImage(), (point.x+1)*w/2-size/2,(1-point.y)*h/2-size/2,size,size);
    }
    ctx.globalAlpha = 1;
    const water = this.toolBrushes.find(brush => brush.id === 'outil-eau');
    if (water) {
      fillWaterSpray(this.sprayPositions, water, this.preset.worldHeight, this.simulationTime);
      ctx.strokeStyle = 'rgba(198,222,233,0.48)';
      ctx.lineWidth = this.pixelRatio;
      ctx.beginPath();
      for (let i = 0; i < this.sprayPositions.length; i += 6) {
        const a = this.projVec.fromArray(this.sprayPositions, i).project(this.camera);
        const b = this.projVec2.fromArray(this.sprayPositions, i + 3).project(this.camera);
        if (Math.abs(a.z) > 1 || Math.abs(b.z) > 1) continue;
        ctx.moveTo((a.x + 1)*w/2, (1-a.y)*h/2);
        ctx.lineTo((b.x + 1)*w/2, (1-b.y)*h/2);
      }
      ctx.stroke();
      const rose = this.projVec.set(water.a[0],water.a[1]+this.preset.worldHeight*0.31,water.a[2]);
      const depth = -this.projVec2.copy(rose).applyMatrix4(this.camera.matrixWorldInverse).z;
      rose.project(this.camera);
      if (depth>0 && Math.abs(rose.z)<=1) drawWateringCan(ctx,(rose.x+1)*w/2,(1-rose.y)*h/2,
        this.preset.worldHeight*focalPx/depth,water.strength/14);
    }
  }

  private resize(): void {
    const width = Math.max(1, this.canvas.clientWidth || this.canvas.width || 1);
    const height = Math.max(1, this.canvas.clientHeight || this.canvas.height || 1);
    // C218: sharp solids on a dense screen; a struggling machine goes back to one pixel per point.
    this.pixelRatio = this.fieldLevel > 0 || !this.canvas.clientWidth ? 1 : Math.min(1.5, Math.max(1, globalThis.devicePixelRatio || 1));
    this.canvas.width = Math.round(width * this.pixelRatio);
    this.canvas.height = Math.round(height * this.pixelRatio);
    this.camera.aspect = width / height;
    this.applyFraming();
  }

  private applyFraming(): void {
    const width = Math.max(1, this.canvas.clientWidth || this.canvas.width || 1);
    const height = Math.max(1, this.canvas.clientHeight || this.canvas.height || 1);
    if (this.framingOffset > 0) this.camera.setViewOffset(width, height, 0, height * this.framingOffset, width, height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  private poseView(view: FirstPersonView): void {
    const p = this.camera.position, t = this.controls.target;
    const eye: MutableVec3 = [p.x, p.y, p.z];
    if (eyeClearance(view.space, eye) >= view.space.params.radius) { view.eye[0] = eye[0]; view.eye[1] = eye[1]; view.eye[2] = eye[2]; }
    const dx = t.x - p.x, dy = t.y - p.y, dz = t.z - p.z;
    const horizontal = Math.hypot(dx, dz);
    const yaw = horizontal > 1e-9 ? Math.atan2(dz, dx) : view.heading + view.input.yaw;
    const pitch = Math.atan2(dy, Math.max(1e-9, horizontal));
    view.heading = yaw - view.input.yaw;
    view.pitch = pitch - view.input.pitch;
    this.placeView();
  }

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
  }

  /** C250, C251: the stream of a recipe that throws one, and the hands that hold it. */
  private readonly staged = new StagedSources();
  private readonly weaponSprite = new WeaponSprite();
  get handheld(): boolean { return Boolean(this.preset.stream); }
  setHandInput(input: HandInput | null): void {
    if (this.disposed) return;
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.staged.take(input, this.preset, [this.boundsSize.x / 2, this.boundsSize.z / 2], still, this);
  }

  private updateActivity(): void {
    let rest = 0, tools = 0;
    for (let i = 0; i < this.preset.brushes.length; i += 1) rest += estimateBrushPower(this.preset.brushes[i]);
    for (let i = 0; i < this.toolBrushes.length; i += 1) tools += estimateBrushPower(this.toolBrushes[i]);
    const burning = this.wetFuel ? this.preset.brushes.reduce((sum, b) =>
      sum + estimateBrushPower(this.wetFuel!.effective(b)), 0) : rest;
    const fire = rest > 0 ? Math.min(2, (burning + tools) / rest) : Math.min(2, tools > 0 ? 1 : 0);
    const held = (this.toolInput?.active === true && (this.toolInput.tool === 'lance' || this.toolInput.tool === 'gaz'))
      || this.carried?.state.firing === true;
    this.metrics.activity.fire = Number.isFinite(fire) ? fire : 0;
    this.metrics.activity.jet = held ? 1 : 0;
    // C250: as in FlameCore.
    if (this.preset.stream) { const push = this.staged.pressure ?? 0; this.metrics.activity.jet = Math.max(this.metrics.activity.jet, push); this.metrics.activity.fire = 0.15 + 0.85 * push; }
    Object.assign(this.metrics.fx, this.staged.ear);
    // C216: water that hisses on the fire.
    this.metrics.fx.steam = this.metrics.fx.pour && this.wetFuel && this.simulationTime - this.wetFuel.lastSteam < 0.15 ? 2 : 0;
  }
}

/**
 * Flame Core v2 wasm façade: one Rust WebGPU device, a fixed-step clock, the solver,
 * the volume renderer, a minimal studio scene and a CPU-driven fire light.
 * UI layers (React or not) talk only to this class; no GPU resource ever
 * leaves it and no field is read back.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createGridSpec, type GridSpec, type GridTier } from '../sim/gridSpec.ts';
import { MAX_BRUSHES, estimateBrushPower, type FlameBrush, type Vec3 } from '../sim/emitters.ts';
import type { SolidShape } from '../sim/solids.ts';
import { getPreset, type FlamePreset, type PresetId, type PropModelId } from '../presets.ts';
import { BUCHE, type PropModel } from '../props/buche.ts';
import { frozenRenderParams, type FlameRenderParams } from '../render/flameShading.ts';
import { frozenCombustionParams, type CombustionParams } from '../sim/combustion.ts';
import { frozenFlowParams } from '../sim/plumeFreedom.ts';
import type { FlowParams } from '../sim/FlameSolver.ts';
import { createToolSession, type ToolSession, type ToolSessionInput } from '../tools.ts';
import { createQualityState, resetQualityTiming, updateQuality, type QualityState } from '../quality.ts';

export const SIMULATION_DT = 1 / 60;
export const MAX_SUBSTEPS = 2;

import type { FlameEngine, FlameCoreOptions, FlameCoreMetrics, CameraPose, CoreOverrides, ToolAim } from '../engine/FlameEngine.ts';
import { loadWasm } from 'virtual:flame-wasm';
import type { EngineDiagnostics, DiagnosticRange } from '../engine/diagnostics.ts';
import { assertWasmRecipe } from '../engine/select.ts';
import type { NativeEngine, NativeSettings } from './bindings.ts';
import { snapshotProps } from './props.ts';

type MutableMetrics = { -readonly [K in keyof FlameCoreMetrics]: FlameCoreMetrics[K] } & {
  activity: { fire: number; jet: number };
};
type MutableToolSessionInput = { -readonly [K in keyof ToolSessionInput]: ToolSessionInput[K] };
const IDLE_POINT: Vec3 = [0, 0, 0];
const IDLE_FORWARD: Vec3 = [0, 0, -1];

let instanceSequence = 0;

export class WasmFlameEngine implements FlameEngine {
  readonly engineId = 'wasm' as const;
  private tracePixelRatio?: number;
  /** The bench explicitly opts in; the normal studio never opens a trace. */
  get diagnostics(): EngineDiagnostics {
    return {
      supported: this.native.trace_supported(),
      reset: () => this.native.trace_reset(),
      beginFrame: index => this.native.trace_begin_frame(index),
      endFrame: () => this.native.trace_end_frame(),
      read: async () => JSON.parse(await this.native.trace_read()) as DiagnosticRange[],
      resize: (_width, _height, dpr) => { this.tracePixelRatio = dpr; this.resize(); },
      setSubmitMode: mode => this.native.set_submit_mode(mode),
      readField: async () => ({ scalars: await this.native.read_scalars(), occupancy: await this.native.read_occupancy() }),
      restoreField: (scalars, simulationTime) => this.native.restore_scalars(scalars, Math.round(simulationTime / SIMULATION_DT)),
      dispose: () => { this.native.trace_cancel(); this.native.set_submit_mode('base'); this.tracePixelRatio = undefined; },
    };
  }
  private readonly native: NativeEngine;
  private animation = 0;
  private readonly options: FlameCoreOptions;
  private floorVisible = true;
  private floor!: THREE.Mesh;
  private readonly view = new Float64Array(12);
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
  readonly controls: OrbitControls;

  private solver!: CpuSimulation;
  private volume!: CpuVolume;
  private preset!: FlamePreset;
  private tier: GridTier;
  private readonly propGroup = new THREE.Group();
  private readonly extraProps = new THREE.Group();
  private readonly fireLight = new THREE.PointLight(0xff9a4a, 0, 0, 2);
  private readonly keyLight = new THREE.DirectionalLight(0xfff1e0, 0.35);
  private readonly filterToolBrushProfile = (key: string, value: unknown) =>
    key === 'fuelEdgeNoise' || key === 'fuelFalloff' || key === 'fuelFalloffCompensation' ? undefined : value;
  private toolBrushes: readonly FlameBrush[] = [];
  private readonly toolStepInput: MutableToolSessionInput = {
    tool: 'none', active: false, point: IDLE_POINT, cameraForward: IDLE_FORWARD, domainHeight: 1, room: 0,
  };
  private readonly frameIntervals = [0];
  private toolSession: ToolSession = createToolSession();
  private toolInput: ToolAim | null = null;
  private running = false;
  private paused = false;
  private accumulator = 0;
  private lastTime = 0;
  private disposed = false;
  private failed = false;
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
  private framingOffset = 0;

  static async create(options: FlameCoreOptions): Promise<WasmFlameEngine> {
    if (!('gpu' in navigator)) throw new Error('WebGPU indisponible dans ce navigateur.');
    options.signal?.throwIfAborted();
    assertWasmRecipe(options.preset ?? 'bois');
    let native: NativeEngine | undefined;
    let core: WasmFlameEngine | undefined;
    const abort = () => core?.dispose();
    const start = performance.now();
    try {
      const bindings = await loadWasm();
      options.signal?.throwIfAborted();
      native = await bindings.create_engine(options.canvas, options.preset ?? 'bois', options.tier ?? 'M', options.signal);
      options.signal?.throwIfAborted();
      core = new WasmFlameEngine(native, options);
      core.startupTimings['renderer-init'] = performance.now() - start;
      options.signal?.addEventListener('abort', abort, { once: true });
      await core.warmup();
      options.signal?.throwIfAborted();
      return core;
    } catch (error) {
      if (core) core.dispose();
      else if (native) { native.dispose(); native.free(); }
      if (options.signal?.aborted) options.signal.throwIfAborted();
      throw error instanceof Error ? error : new Error(String(error));
    } finally { options.signal?.removeEventListener('abort', abort); }
  }

  private constructor(native: NativeEngine, options: FlameCoreOptions) {
    this.native = native;
    this.options = options;
    this.canvas = options.canvas;
    this.tier = options.tier ?? 'M';
    this.qualityState = createQualityState(this.tier);
    this.camera.coordinateSystem = THREE.WebGPUCoordinateSystem;
    this.controls = new OrbitControls(this.camera, options.canvas);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(12, 64),
      new THREE.MeshStandardMaterial({ color: 0x1d1a18, roughness: 0.92, metalness: 0 }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.name = 'core/floor';
    this.scene.add(this.floor, this.propGroup);
    this.metrics = {
      fps: 0, frameIntervalMs: 0, cpuFrameMs: 0, substeps: 0, droppedSeconds: 0, simulationTime: 0,
      dispatchesPerStep: 0, tier: this.tier, dims: [0, 0, 0], preset: options.preset ?? 'bois', quality: this.qualityState, activity: { fire: 0, jet: 0 },
    };
    this.build(getPreset(options.preset ?? 'bois'));
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(options.canvas);
    this.resize();
    void native.device_lost().then(message => this.reportFailure(message));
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

  private async preparePipelines(): Promise<void> {
    const start = performance.now();
    // Native pipelines are created synchronously; drain submissions before release.
    await this.measureStartup('render-pipeline', async () => {
      this.solver.reset();
      this.solver.step(SIMULATION_DT);
      this.updateFireLight();
      this.renderVolume();
      await this.native.finish();
    });
    await this.measureStartup('seed-frame', async () => {
      this.solver.reset();
      this.solver.step(SIMULATION_DT);
      this.updateFireLight();
      this.renderVolume();
      await this.native.finish();
    });
    this.startupPreparationMs = performance.now() - start;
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

  start(): void {
    if (this.running || this.disposed || this.warming) return;
    this.running = true;
    this.qualityState = resetQualityTiming(this.qualityState);
    this.lastTime = performance.now();
    const tick = (time: number) => {
      if (!this.running) return;
      try { this.frame(time); }
      catch (error) {
        this.reportFailure(error instanceof Error ? error.message : String(error));
        return;
      }
      if (this.running) this.animation = requestAnimationFrame(tick);
    };
    this.animation = requestAnimationFrame(tick);
  }

  private reportFailure(message: string): void {
    if (this.disposed || this.failed) return;
    this.failed = true;
    this.stop();
    this.options.onDeviceLost?.(message);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.animation);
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
    this.stop();
    this.disposed = true;
    // Async compilation still owns these resources until its last await.
    if (!this.warming) this.releaseResources();
  }

  private releaseResources(): void {
    if (this.released) return;
    this.released = true;
    this.resizeObserver.disconnect();
    this.controls.dispose();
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
    this.listeners.clear();
    this.native.dispose();
    this.native.free();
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
  get quality(): Readonly<QualityState> { return this.qualityState; }
  get solverForTools(): FlameEngine['solverForTools'] { return this.solver; }

  /**
   * Replace the obstacle occupancy with an external mask (e.g. from
   * obstacles/buildObstacleMask on GLB meshes), merged with the recipe's
   * analytic solids. Length must match the current grid; rebuilds the
   * multigrid solid hierarchy on the next step only. A preset or tier
   * change discards it: rebuild the mask for the new grid.
   */
  setObstacleMask(mask: Uint8Array | null): void {
    // Scene-session cleanup runs before host disposal, including after device loss.
    if ((this.failed || this.disposed) && mask === null) return;
    if (mask && mask.length !== this.solver.grid.cellCount) throw new RangeError(`Masque d'obstacles : ${mask.length} valeurs pour ${this.solver.grid.cellCount} cellules.`);
    this.native.set_obstacle_mask(mask ?? new Uint8Array());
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
    this.syncProps();
  }

  /** Rebuild the solver for another recipe (domain size changes). */
  setPreset(id: PresetId): void {
    assertWasmRecipe(id);
    this.build(getPreset(id), true);
  }

  /** Rebuild at another grid tier, keeping the recipe and camera. */
  setTier(tier: GridTier): void {
    if (tier === this.tier) return;
    if (this.disposed || this.warming) throw new Error('Changement de grille indisponible pendant le préchauffage ou après destruction.');
    this.tier = tier;
    this.build(this.preset, false);
  }

  resetSimulation(): void {
    this.solver.reset();
    if ((this.paused || !this.running) && !this.warming && !this.disposed) {
      if (!this.running) this.renderFrame();
    }
  }

  /**
   * Render one composed frame now (photo, paused view). Advances nothing;
   * call after warmup(). Used with persistence/captureStill().
   */
  renderFrame(): void {
    if (this.disposed || this.warming) throw new Error('Rendu ponctuel indisponible pendant le préchauffage ou après destruction.');
    this.controls.update();
    this.updateFireLight();
    this.renderVolume();
  }

  getCameraPose(): CameraPose {
    const p = this.camera.position;
    const t = this.controls.target;
    return { position: [p.x, p.y, p.z], target: [t.x, t.y, t.z], fov: this.camera.fov };
  }

  setCameraPose(pose: CameraPose): void {
    this.camera.position.set(...pose.position);
    this.controls.target.set(...pose.target);
    this.camera.fov = pose.fov;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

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
  setToolInput(input: ToolAim | null): void {
    this.toolInput = input ? { ...input, point: [...input.point], cameraForward: [...input.cameraForward] } : null;
  }

  /** Transient brushes from tools (lance-flammes, eau, souffle…), replaced as a set. */
  setToolBrushes(brushes: readonly FlameBrush[]): void {
    const room = MAX_BRUSHES - this.preset.brushes.length;
    this.toolBrushes = brushes.slice(0, Math.max(0, room));
    this.syncBrushes();
  }

  setRenderParams(patch: Partial<FlameRenderParams>): void {
    this.volume.setParams(patch);
    if (patch.raySteps !== undefined || patch.renderScale !== undefined) {
      this.qualityState = createQualityState(this.tier, {
        ...this.qualityState.ceiling,
        raySteps: patch.raySteps ?? this.qualityState.ceiling.raySteps,
        renderScale: patch.renderScale ?? this.qualityState.ceiling.renderScale,
      });
      this.applyQuality();
    }
    if (patch.lightDirection) this.updateKeyLight();
  }

  setCombustion(patch: Partial<CombustionParams>): void { this.solver.setCombustion(patch); }
  setFlow(patch: Partial<FlowParams>): void { this.solver.setFlow(patch); }
  get renderParams(): Readonly<FlameRenderParams> { return this.volume.params; }
  get combustion(): Readonly<CombustionParams> { return this.solver.combustion; }
  get flow(): Readonly<FlowParams> { return this.solver.flow; }

  /**
   * World point under a viewport position (normalised device coords) on the
   * vertical plane through the orbit target facing the camera; used to aim
   * tools. Returns null when the ray misses the domain.
   */
  pickWorld(ndcX: number, ndcY: number): Vec3 | null {
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const normal = new THREE.Vector3();
    this.camera.getWorldDirection(normal);
    normal.y = 0;
    if (normal.lengthSq() < 1e-8) normal.set(0, 0, -1);
    normal.normalize();
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, this.controls.target);
    const hit = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
    if (!hit) return null;
    const { min, size } = this.solver.bounds;
    const max = min.clone().add(size);
    hit.clamp(min, max);
    return [hit.x, hit.y, hit.z];
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private build(preset: FlamePreset, applyCamera = true): void {
    if (this.disposed || this.warming) throw new Error('Reconstruction indisponible pendant le préchauffage ou après destruction.');
    this.warmupPromise = undefined;
    if (this.solver) this.native.reconfigure(preset.id, this.tier);
    this.preset = preset;
    const grid = createGridSpec(this.tier, preset.worldHeight, preset.aspect);
    const settings = JSON.parse(this.native.settings()) as NativeSettings;
    this.solver = new CpuSimulation(this.native, grid, settings);
    this.volume = new CpuVolume(this.native, settings);
    this.qualityState = createQualityState(this.tier, {
      raySteps: this.volume.params.raySteps, renderScale: this.volume.params.renderScale,
      pressureCycles: this.solver.pressureCycles >= 2 ? 2 : 1,
    });
    this.applyQuality();
    this.toolBrushes = [];
    this.toolSession = createToolSession();
    this.syncBrushes();
    this.extraProps.clear();
    this.buildProps(preset);
    this.syncProps();
    this.updateKeyLight();
    if (applyCamera) {
      this.camera.position.set(...preset.camera.position);
      this.camera.fov = preset.camera.fov;
      this.controls.target.set(...preset.camera.target);
      this.camera.near = preset.worldHeight / 200;
      this.camera.far = preset.worldHeight * 60;
      this.camera.updateProjectionMatrix();
      this.controls.update();
    }
    this.accumulator = 0;
    this.metrics = { ...this.metrics, preset: preset.id, tier: this.tier, dims: grid.dims, dispatchesPerStep: this.solver.dispatchesPerStep, quality: this.qualityState };
  }

  private advanceTools(dt: number): void {
    const aim = this.toolInput;
    const input = this.toolStepInput;
    input.tool = aim?.tool ?? 'none';
    input.active = aim?.active ?? false;
    input.point = aim?.point ?? IDLE_POINT;
    input.cameraForward = aim?.cameraForward ?? IDLE_FORWARD;
    input.domainHeight = this.preset.worldHeight;
    input.room = MAX_BRUSHES - this.preset.brushes.length;
    // Remember the old count before the borrowed session buffer is overwritten:
    // the last release step must remove stale tool slots from the solver too.
    const previousCount = this.toolBrushes.length;
    const brushes = this.toolSession.updateReused(dt, input);
    if (brushes.length === 0 && previousCount === 0) return;
    this.toolBrushes = brushes;
    this.native.set_tool_brushes(JSON.stringify(brushes, this.filterToolBrushProfile));
  }

  private syncBrushes(): void {
    this.native.set_tool_brushes(JSON.stringify(this.toolBrushes, this.filterToolBrushProfile));
  }

  private clearProps(): void {
    for (const child of [...this.propGroup.children]) {
      const mesh = child as THREE.Mesh;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      this.propGroup.remove(mesh);
    }
  }

  private buildProps(preset: FlamePreset): void {
    this.clearProps();
    for (const prop of preset.props) {
      const mesh = createPropMesh(prop.solid, prop.color, prop.emissiveHeat ?? 0, propModel(prop.model));
      this.propGroup.add(mesh);
    }
  }

  private updateKeyLight(): void {
    const [x, y, z] = this.volume.params.lightDirection;
    const scale = this.preset.worldHeight * 4;
    this.keyLight.position.set(x * scale, y * scale, z * scale);
  }

  private resize(): void {
    const width = Math.max(1, this.canvas.clientWidth);
    const height = Math.max(1, this.canvas.clientHeight);
    const ratio = this.tracePixelRatio ?? Math.min(window.devicePixelRatio || 1, this.options.maxPixelRatio ?? 1.5);
    this.canvas.width = Math.max(1, Math.floor(width * ratio));
    this.canvas.height = Math.max(1, Math.floor(height * ratio));
    this.native.resize(this.canvas.width, this.canvas.height);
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
    if (document.hidden || rawIntervalMs > 250) {
      this.qualityState = resetQualityTiming(this.qualityState);
      this.accumulator = 0;
      return;
    }
    const interval = Math.min(0.1, Math.max(0, rawIntervalMs / 1000));
    const previousQuality = this.qualityState;
    this.frameIntervals[0] = rawIntervalMs;
    this.qualityState = updateQuality(previousQuality, this.frameIntervals);
    if (previousQuality.raySteps !== this.qualityState.raySteps
      || previousQuality.renderScale !== this.qualityState.renderScale
      || previousQuality.pressureCycles !== this.qualityState.pressureCycles) this.applyQuality();
    // A paused frame still renders and feeds the governor, but accumulates
    // no simulation debt and never advances the solver or tool session.
    this.accumulator = this.paused ? 0 : this.accumulator + interval;
    let substeps = 0;
    // The governor may lower the catch-up budget to 1: the simulation then
    // runs slower than real time instead of locking the display at 30 fps.
    const substepBudget = Math.min(MAX_SUBSTEPS, this.qualityState.maxSubsteps);
    while (this.accumulator >= SIMULATION_DT && substeps < substepBudget) {
      this.advanceTools(SIMULATION_DT);
      this.solver.step(SIMULATION_DT);
      this.accumulator -= SIMULATION_DT;
      substeps += 1;
    }
    let dropped = 0;
    if (this.accumulator >= SIMULATION_DT) {
      dropped = this.accumulator;
      this.accumulator %= SIMULATION_DT;
    }
    this.controls.update();
    this.updateFireLight();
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
    this.activity();
    m.fps = m.frameIntervalMs > 0 ? 1000 / m.frameIntervalMs : 0;
    for (const listener of this.listeners) listener(m);
  }

  private applyQuality(): void {
    const { raySteps, renderScale, pressureCycles } = this.qualityState;
    this.volume.setParams({ raySteps, renderScale });
    this.solver.pressureCycles = pressureCycles;
  }

  private syncProps(): void {
    if (this.failed || this.disposed) return;
    this.native.set_props(JSON.stringify(snapshotProps([this.scene])));
    this.floorVisible = this.floor.visible;
  }

  private renderVolume(): void {
    // Studio decor changes the CPU floor visibility after setExtraProps().
    // Upload only on that structural edge, never traverse/voxelize every frame.
    if (this.floor.visible !== this.floorVisible) this.syncProps();
    const pose = this.getCameraPose();
    this.view.set(pose.position, 0); this.view.set(pose.target, 3);
    this.view[6] = pose.fov; this.view[7] = this.framingOffset;
    this.view[8] = this.fireLight.position.x; this.view[9] = this.fireLight.position.y; this.view[10] = this.fireLight.position.z;
    this.view[11] = this.fireLight.intensity;
    this.native.set_view(this.view);
    this.native.render(this.motionPreference.matches);
  }

  private activity(): void {
    let rest = 0, tools = 0;
    for (let i = 0; i < this.preset.brushes.length; i += 1) rest += estimateBrushPower(this.preset.brushes[i]);
    for (let i = 0; i < this.toolBrushes.length; i += 1) tools += estimateBrushPower(this.toolBrushes[i]);
    const fire = rest > 0 ? Math.min(2, (rest + tools) / rest) : Math.min(2, tools > 0 ? 1 : 0);
    const held = this.toolInput?.active === true && (this.toolInput.tool === 'lance' || this.toolInput.tool === 'gaz');
    this.metrics.activity.fire = Number.isFinite(fire) ? fire : 0;
    this.metrics.activity.jet = held ? 1 : 0;
  }

  /** CPU estimate: emitted fuel power × gain × flicker. No readback. */
  private updateFireLight(): void {
    let power = 0;
    let x = 0, y = 0, z = 0;
    const presetCount = this.preset.brushes.length;
    for (let i = 0; i < presetCount + this.toolBrushes.length; i += 1) {
      const brush = i < presetCount ? this.preset.brushes[i] : this.toolBrushes[i - presetCount];
      const p = estimateBrushPower(brush);
      if (p <= 0) continue;
      power += p;
      const end = brush.shape === 'capsule' ? brush.b : brush.a;
      x += p * (brush.a[0] + end[0]) / 2;
      y += p * (brush.a[1] + end[1]) / 2;
      z += p * (brush.a[2] + end[2]) / 2;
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

/** C55: same resolution as FlameCore (call time, never a module-level table). */
function propModel(id: PropModelId | undefined): PropModel | undefined {
  return id === 'buche' ? BUCHE : undefined;
}

/** CPU mirror of FlameCore's createPropMesh, snapshotted for the Rust scene pass. */
function createPropMesh(solid: SolidShape, color: string, emissiveHeat: number, model?: PropModel): THREE.Mesh {
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness: 0.85,
    metalness: 0,
    emissive: new THREE.Color(0xff4a10),
    emissiveIntensity: emissiveHeat,
  });
  if (solid.shape === 'capsule') {
    const a = new THREE.Vector3(...solid.a);
    const b = new THREE.Vector3(...solid.b);
    const length = a.distanceTo(b);
    const mesh = new THREE.Mesh(model ? modelGeometry(model) : new THREE.CapsuleGeometry(solid.radius, length, 8, 24), material);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    if (length > 1e-6) mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    if (model) {
      // Same transform and glow gain as FlameCore; snapshotProps puts the ember mask in colour alpha.
      mesh.scale.set(solid.radius, (length + solid.radius) / 2, solid.radius);
      mesh.rotateY((a.x * 13.7 + a.z * 7.3 + b.y * 3.1) % (2 * Math.PI));
      material.color.set(0xffffff);
      material.roughness = 0.95;
      material.vertexColors = true;
      material.emissiveIntensity = emissiveHeat * model.emberGain;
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

function modelGeometry(model: PropModel): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(model.positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(model.normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(model.colors, 3));
  geometry.setAttribute('ember', new THREE.Float32BufferAttribute(model.ember, 1));
  geometry.setIndex([...model.indices]);
  return geometry;
}

/** CPU mirrors of settings/geometry only. GPU resources remain opaque in Rust. */
class CpuSimulation {
  readonly native: NativeEngine;
  readonly grid: GridSpec;
  combustion: CombustionParams;
  flow: FlowParams;
  private cycles = 1;
  constructor(native: NativeEngine, grid: GridSpec, settings: NativeSettings) {
    this.native = native; this.grid = grid; this.combustion = settings.combustion; this.flow = settings.flow;
  }
  get bounds() { return { min: new THREE.Vector3(-this.grid.worldSize[0]/2, 0, -this.grid.worldSize[2]/2), size: new THREE.Vector3(...this.grid.worldSize) }; }
  get simulationTime() { return this.native.simulation_time(); }
  get dispatchesPerStep() { return this.native.dispatches(); }
  get pressureCycles() { return this.cycles; }
  set pressureCycles(value: number) { this.native.set_pressure_cycles(value); this.cycles = value; }
  step(_dt: number) { this.native.step(); }
  reset() { this.native.reset(); }
  setCombustion(patch: Partial<CombustionParams>) {
    // C81 keys are TSL only: the frozen Rust contract refuses them, and every scene document carries them.
    const frozen = frozenCombustionParams(patch);
    this.native.set_simulation_params(JSON.stringify({ combustion: frozen }));
    this.combustion = { ...this.combustion, ...frozen };
  }
  setFlow(patch: Partial<FlowParams>) {
    // C221 keys are TSL only: the frozen Rust contract refuses them.
    const frozen = frozenFlowParams(patch);
    this.native.set_simulation_params(JSON.stringify({ flow: frozen }));
    this.flow = { ...this.flow, ...frozen, wind: [...(frozen.wind ?? this.flow.wind)] };
  }
}
class CpuVolume {
  readonly native: NativeEngine;
  params: FlameRenderParams;
  constructor(native: NativeEngine, settings: NativeSettings) { this.native = native; this.params = settings.render; }
  setParams(patch: Partial<FlameRenderParams>) {
    // C75/C76 keys are TSL only: the frozen Rust contract refuses them, and every scene document carries them.
    const frozen = frozenRenderParams(patch);
    this.native.set_render_params(JSON.stringify(frozen));
    this.params = { ...this.params, ...frozen };
  }
}

/**
 * Flame Core v2 façade: one WebGPU renderer, a fixed-step clock, the solver,
 * the volume renderer, a minimal studio scene and a CPU-driven fire light.
 * UI layers (React or not) talk only to this class; no GPU resource ever
 * leaves it and no field is read back.
 */
import * as THREE from 'three/webgpu';
import {
  cos, cross, float, floor, ivec3, mix, modelWorldMatrix, modelWorldMatrixInverse, normalWorld, positionGeometry, positionWorld,
  select, sin, smoothstep, texture3D, varying, vec3, vec4,
} from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FlameSolver, type CollapseView, type WoodField } from './sim/FlameSolver.ts';
import { FlameVolumeRenderer } from './render/FlameVolumeRenderer.ts';
import { createGridSpec, type GridTier } from './sim/gridSpec.ts';
import { MAX_BRUSHES, estimateBrushPower, type FlameBrush, type Vec3 } from './sim/emitters.ts';
import { rasterizeCombustible, rasterizeSolids, type SolidShape } from './sim/solids.ts';
import { DEFAULT_SOLID_FUEL, woodBoxOf } from './sim/solidFuel.ts';
import { COLLAPSE_FALL_SECONDS, buildCollapseLayout, type CollapseGroup } from './sim/collapse.ts';
import { getPreset, type FlamePreset, type PresetId, type PropModelId } from './presets.ts';
import { BUCHE, type PropModel } from './props/buche.ts';
import type { FlameRenderParams } from './render/flameShading.ts';
import type { CombustionParams } from './sim/combustion.ts';
import type { FlowParams } from './sim/FlameSolver.ts';
import { createShowSession, type ShowPosition, type ShowSession } from './show/session.ts';
import { showDomain } from './show/score.ts';
import { createToolSession, type ToolSession, type ToolSessionInput } from './tools.ts';
import { createQualityState, resetQualityTiming, updateQuality, type QualityState } from './quality.ts';

export const SIMULATION_DT = 1 / 60;
export const MAX_SUBSTEPS = 2;

import type { FlameEngine, FlameCoreOptions, FlameCoreMetrics, CameraPose, CoreOverrides, ToolAim } from './engine/FlameEngine.ts';
export type { FlameCoreOptions, FlameCoreMetrics, CameraPose, CoreOverrides, ToolAim } from './engine/FlameEngine.ts';

/** C55: authored visual meshes for capsule props (Blender, scripts/props). Resolved at call
 * time: a module-level table would capture BUCHE before its chunk initialises. */
function propModel(id: PropModelId | undefined): PropModel | undefined {
  return id === 'buche' ? BUCHE : undefined;
}

type MutableMetrics = { -readonly [K in keyof FlameCoreMetrics]: FlameCoreMetrics[K] } & {
  activity: { fire: number; jet: number };
  show?: ShowPosition | null;
};
type MutableToolSessionInput = { -readonly [K in keyof ToolSessionInput]: ToolSessionInput[K] };
const IDLE_POINT: Vec3 = [0, 0, 0];
const IDLE_FORWARD: Vec3 = [0, 0, -1];
const NO_BRUSHES: readonly FlameBrush[] = [];

let instanceSequence = 0;

export class FlameCore implements FlameEngine {
  readonly renderer: THREE.WebGPURenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
  readonly controls: OrbitControls;

  private solver!: FlameSolver;
  private volume!: FlameVolumeRenderer;
  private preset!: FlamePreset;
  private tier: GridTier;
  private readonly propGroup = new THREE.Group();
  private readonly extraProps = new THREE.Group();
  private readonly fireLight = new THREE.PointLight(0xff9a4a, 0, 0, 2);
  private readonly keyLight = new THREE.DirectionalLight(0xfff1e0, 0.35);
  private toolBrushes: readonly FlameBrush[] = [];
  private readonly stepBrushes: FlameBrush[] = [];
  private readonly transientBrushes: FlameBrush[] = [];
  private showSession: ShowSession | null = null;
  private showStep = 0;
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
    this.tier = options.tier ?? 'M';
    this.qualityState = createQualityState(this.tier);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, options.maxPixelRatio ?? 1.5));
    // ACES keeps saturated fire oranges; AgX drifted them toward salmon.
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    // Passes clear to transparent; the scene pass draws the background.
    renderer.setClearColor(0x000000, 0);
    const deviceLost = (renderer as unknown as { onDeviceLost?: (info: { message?: string }) => void });
    deviceLost.onDeviceLost = (info) => {
      this.stop();
      options.onDeviceLost?.(info?.message ?? 'Device WebGPU perdu.');
    };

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
    this.scene.add(floor);
    this.scene.add(new THREE.HemisphereLight(0x8899aa, 0x1a1410, 0.25));
    this.scene.add(this.keyLight);
    this.scene.add(this.fireLight);
    this.scene.add(this.propGroup);

    this.metrics = {
      fps: 0, frameIntervalMs: 0, cpuFrameMs: 0, substeps: 0, droppedSeconds: 0, simulationTime: 0,
      dispatchesPerStep: 0, tier: this.tier, dims: [0, 0, 0], preset: options.preset ?? 'bois', quality: this.qualityState, activity: { fire: 0, jet: 0 },
    };
    this.build(getPreset(options.preset ?? 'bois'));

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

  private async preparePipelines(): Promise<void> {
    const preparationStart = performance.now();
    this.updateFireLight();
    // r185 computeAsync encodes synchronously, then the queue fence can
    // overlap async render compilation. Keep render compilations sequential:
    // they use the same renderer's render-object/node caches.
    // Drain BOTH branches even on failure before warmup releases resources.
    const prepared = await Promise.allSettled([
      this.measureStartup('solver-compute', async () => {
        const passes = this.solver.warmupPasses(SIMULATION_DT);
        // C65: compile every compute pipeline asynchronously and in parallel
        // (createComputePipelineAsync), yielding to the page between frames;
        // computeAsync then only encodes the warmup dispatches.
        await this.renderer.compileComputeAsync([...passes, this.volume.lightComputePass] as unknown as Parameters<THREE.WebGPURenderer['compileComputeAsync']>[0]);
        await this.renderer.computeAsync(passes);
        await this.waitForSubmission();
      }),
      (async () => {
        await this.measureStartup('scene-compile', () => this.renderer.compileAsync(this.scene, this.camera));
        await this.measureStartup('volume-compile', () => this.renderer.compileAsync(this.volume.volumeScene, this.camera));
      })(),
    ]);
    for (const result of prepared) if (result.status === 'rejected') throw result.reason;
    // Individual phase durations overlap; this measure is elapsed wall time.
    performance.measure(`${this.performancePrefix}:parallel-preparation`, { start: preparationStart, end: performance.now() });
    await this.measureStartup('render-pipeline', async () => {
      await this.renderer.computeAsync(this.volume.lightComputePass);
      this.renderVolume();
      await this.waitForSubmission();
    });
    // Discard scratch warmup fields. Seed exactly one normal fixed step so
    // the first live frame already contains the recipe's visual sources.
    await this.measureStartup('seed-frame', async () => {
      this.solver.reset();
      this.solver.step(SIMULATION_DT);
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
    if (this.running || this.disposed || this.warming) return;
    this.running = true;
    this.qualityState = resetQualityTiming(this.qualityState);
    this.lastTime = performance.now();
    void this.renderer.setAnimationLoop((time: number) => this.frame(time));
  }

  stop(): void {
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
    this.volume.dispose();
    this.solver.dispose();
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
  get quality(): Readonly<QualityState> { return this.qualityState; }
  get solverForTools(): Pick<FlameSolver, 'bounds' | 'grid'> { return this.solver; }

  /**
   * Replace the obstacle occupancy with an external mask (e.g. from
   * obstacles/buildObstacleMask on GLB meshes), merged with the recipe's
   * analytic solids. Length must match the current grid; rebuilds the
   * multigrid solid hierarchy on the next step only. A preset or tier
   * change discards it: rebuild the mask for the new grid.
   */
  setObstacleMask(mask: Uint8Array | null): void {
    const grid = this.solver.grid;
    const base = rasterizeSolids(grid, [0, 0, 0], this.preset.solids);
    if (mask) {
      if (mask.length !== grid.cellCount) throw new RangeError(`Masque d'obstacles : ${mask.length} valeurs pour ${grid.cellCount} cellules.`);
      for (let i = 0; i < base.length; i += 1) base[i] = Math.max(base[i], mask[i]);
    }
    this.solver.setSolidMask(base);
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
  }

  /** Rebuild the solver for another recipe (domain size changes). */
  setPreset(id: PresetId): void {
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
    this.showStep = 0;
    if ((this.paused || !this.running) && !this.warming && !this.disposed) {
      this.solver.clearNow();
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
    const grid = createGridSpec(this.tier, preset.worldHeight, preset.aspect);
    // C62: an invalid score throws here, before anything is released or allocated.
    const showSession = preset.show
      ? createShowSession(preset.show, showDomain(grid.worldSize), MAX_BRUSHES - preset.brushes.length, SIMULATION_DT)
      : null;
    this.warmupPromise = undefined;
    this.volume?.dispose();
    this.solver?.dispose();
    this.preset = preset;
    // C52: only recipes with combustible solids get a wood box (and its passes).
    // C53: collapse groups bring their own layout, whose box includes the debris.
    const layout = preset.solidFuel && preset.collapse
      ? buildCollapseLayout(grid, preset.solids, preset.collapse, { ...DEFAULT_SOLID_FUEL, ...preset.solidFuel }.woodLoad)
      : null;
    const woodBox = layout ? layout.box : preset.solids.some((solid) => solid.combustible)
      ? woodBoxOf(grid.dims, rasterizeCombustible(grid, [0, 0, 0], preset.solids))
      : null;
    const collapse = layout && preset.collapse ? { layout, groups: preset.collapse } : null;
    this.solver = new FlameSolver({ renderer: this.renderer, grid, boundary: preset.boundary, woodBox, collapse });
    this.solver.setCombustion(preset.combustion);
    this.solver.setFlow(preset.flow);
    if (preset.solidFuel) this.solver.setSolidFuel(preset.solidFuel);
    this.solver.setSolidMask(rasterizeSolids(grid, [0, 0, 0], preset.solids));
    this.volume = new FlameVolumeRenderer({
      renderer: this.renderer,
      solver: this.solver,
      scene: this.scene,
      camera: this.camera,
      params: preset.render,
    });
    this.qualityState = createQualityState(this.tier, {
      raySteps: this.volume.params.raySteps, renderScale: this.volume.params.renderScale,
      pressureCycles: this.solver.pressureCycles >= 2 ? 2 : 1,
    });
    this.applyQuality();
    this.toolBrushes = [];
    this.toolSession = createToolSession();
    this.showSession = showSession;
    this.showStep = 0;
    this.syncBrushes();
    this.extraProps.clear();
    this.buildProps(preset);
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
    this.metrics = { ...this.metrics, show: showSession?.locate(0, { step: 0, beat: 0, tableau: '', ended: false }) ?? null, preset: preset.id, tier: this.tier, dims: grid.dims, dispatchesPerStep: this.solver.dispatchesPerStep, quality: this.qualityState };
  }

  private advanceTools(dt: number): void {
    const aim = this.toolInput;
    const input = this.toolStepInput;
    input.tool = aim?.tool ?? 'none';
    input.active = aim?.active ?? false;
    input.point = aim?.point ?? IDLE_POINT;
    input.cameraForward = aim?.cameraForward ?? IDLE_FORWARD;
    input.domainHeight = this.preset.worldHeight;
    // C62: the score goes first; tools get what it leaves on this step.
    const show = this.advanceShow();
    input.room = MAX_BRUSHES - this.preset.brushes.length - show.length;
    // Remember the old count before the borrowed session buffer is overwritten:
    // the last release step must remove stale tool slots from the solver too.
    const previousCount = this.toolBrushes.length;
    const brushes = this.toolSession.updateReused(dt, input);
    if (brushes.length === 0 && show.length === 0 && previousCount === 0) return;
    let transient = brushes;
    if (show.length > 0) {
      // Light and activity read toolBrushes: the score counts as transient brushes.
      const merged = this.transientBrushes;
      let slot = 0;
      for (let i = 0; i < show.length; i += 1) merged[slot++] = show[i];
      for (let i = 0; i < brushes.length; i += 1) merged[slot++] = brushes[i];
      merged.length = slot;
      transient = merged;
    }
    this.toolBrushes = transient;
    const combined = this.stepBrushes;
    let count = 0;
    for (let i = 0; i < this.preset.brushes.length; i += 1) combined[count++] = this.preset.brushes[i];
    for (let i = 0; i < transient.length; i += 1) combined[count++] = transient[i];
    combined.length = count;
    this.solver.setBrushes(combined);
  }

  /** One score step, counted in simulated steps only. Pause and dropped time hold it back. */
  private advanceShow(): readonly FlameBrush[] {
    const session = this.showSession;
    if (!session) return NO_BRUSHES;
    const brushes = session.sample(this.showStep);
    if (this.showStep < session.totalSteps) this.showStep += 1;
    return brushes;
  }

  private syncBrushes(): void {
    this.solver.setBrushes([...this.preset.brushes, ...this.toolBrushes]);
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
    // C52: one shared material reads the wood field for every combustible log;
    // C53: one per collapse group for its members, one per group for its debris.
    const field = this.solver.woodField;
    const view = this.solver.collapseView;
    const groups = preset.collapse ?? [];
    const materials = new Map<string, THREE.MeshStandardNodeMaterial>();
    const logMaterial = (color: string, fall?: LogFall) => {
      const key = fall ? `${fall.kind}:${fall.index}` : 'log';
      let material = materials.get(key);
      if (!material) { material = createLogMaterial(this.solver, field!, color, view, fall); materials.set(key, material); }
      return material;
    };
    for (const prop of preset.props) {
      if (field && prop.solid.combustible) {
        const index = view ? groups.findIndex((group) => prop.solid.tag !== undefined && group.members.includes(prop.solid.tag)) : -1;
        const fall = index >= 0 ? { kind: 'member' as const, index, group: groups[index] } : undefined;
        this.propGroup.add(createPropMesh(prop.solid, prop.color, 0, undefined, logMaterial(prop.color, fall)));
      } else this.propGroup.add(createPropMesh(prop.solid, prop.color, prop.emissiveHeat ?? 0, propModel(prop.model)));
    }
    if (field && view) {
      const color = preset.props.find((prop) => prop.solid.combustible)?.color ?? '#7a5a3a';
      groups.forEach((group, index) => {
        for (const solid of group.debris) this.propGroup.add(createPropMesh(solid, color, 0, undefined, logMaterial(color, { kind: 'debris', index, group })));
      });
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
    if (this.showSession && m.show) this.showSession.locate(this.showStep, m.show);
    this.activity();
    m.fps = m.frameIntervalMs > 0 ? 1000 / m.frameIntervalMs : 0;
    for (const listener of this.listeners) listener(m);
  }

  private applyQuality(): void {
    const { raySteps, renderScale, pressureCycles } = this.qualityState;
    this.volume.setParams({ raySteps, renderScale });
    this.solver.pressureCycles = pressureCycles;
  }

  private renderVolume(): void {
    this.volume.jitterFrozen = this.motionPreference.matches;
    this.volume.render(this.solver.simulationTime);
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

function createPropMesh(solid: SolidShape, color: string, emissiveHeat: number, model?: PropModel, shared?: THREE.MeshStandardNodeMaterial): THREE.Mesh {
  // C52: a shared log material is never combined with an authored model (C55).
  const material = shared ?? new THREE.MeshStandardNodeMaterial({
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
      // C55: unit log (radius 1, half-length 1 on +Y); its sawn ends stay inside the capsule caps.
      // Vertex colours carry the albedo; a roll derived from the endpoints varies the three instances.
      mesh.scale.set(solid.radius, (length + solid.radius) / 2, solid.radius);
      mesh.rotateY((a.x * 13.7 + a.z * 7.3 + b.y * 3.1) % (2 * Math.PI));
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

function modelGeometry(model: PropModel): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(model.positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(model.normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(model.colors, 3));
  geometry.setAttribute('ember', new THREE.Float32BufferAttribute(model.ember, 1));
  geometry.setIndex([...model.indices]);
  return geometry;
}

/** C53: how a log takes part in a collapse group. */
interface LogFall {
  readonly kind: 'member' | 'debris';
  readonly index: number;
  readonly group: CollapseGroup;
}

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
  solver: FlameSolver, field: WoodField, color: string, view: CollapseView | null, fall?: LogFall,
): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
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
  const outer = texture3D(field.texture).load(outerCell).level(float(0));
  const inner = texture3D(field.texture).load(innerCell).level(float(0));
  const charred = smoothstep(0, 0.8, outer.w.max(inner.w));
  material.colorNode = mix(vec3(...new THREE.Color(color).toArray()), vec3(0.03, 0.026, 0.024), charred);
  // Embers follow the wood actually released (per open face, solidFuel.ts).
  const release = outer.z.max(inner.z);
  const vein = texture3D(solver.noise, positionWorld.mul(14), 0).x.sub(0.5).abs();
  const cracks = float(1).sub(smoothstep(0.015, 0.07, vein));
  const glow = smoothstep(0, 0.0025, release).mul(charred).mul(float(0.25).add(cracks.mul(0.75)));
  material.emissiveNode = vec3(1, 0.27, 0.04).mul(glow).mul(0.9);
  if (!view) return material;

  // Erosion: cut where the outer layer and the one behind it are spent wood.
  const initAt = (cell: typeof outerCell) => texture3D(field.init).load(cell).level(float(0)).r.greaterThan(0.5);
  const outerGone = initAt(outerCell).and(outer.x.lessThanEqual(view.erosionThreshold));
  const innerGone = initAt(innerCell).not().or(inner.x.lessThanEqual(view.erosionThreshold));
  material.opacityNode = select(outerGone.and(innerGone), float(0), float(1));
  material.alphaTest = 0.5;
  if (!fall) return material;

  // Fall (collapse.ts fallProgress): quadratic rotation around the pivot axis plus a drop.
  const state = texture3D(view.state).load(ivec3(fall.index, 0, 0)).level(float(0));
  const fallen = state.x.greaterThan(0.5);
  const t = view.time.sub(state.y).div(COLLAPSE_FALL_SECONDS).clamp(0, 1);
  const done = fallen.and(t.greaterThanEqual(1));
  if (fall.kind === 'debris') {
    material.positionNode = select(done, positionGeometry, vec3(0));
    return material;
  }
  const { pivot, axis, angle, drop } = fall.group;
  const length = Math.hypot(...axis) || 1;
  const k = vec3(axis[0] / length, axis[1] / length, axis[2] / length);
  const progress = t.mul(t);
  const theta = progress.mul(angle);
  const v = restWorld.sub(vec3(...pivot));
  const rotated = v.mul(cos(theta)).add(cross(k, v).mul(sin(theta))).add(k.mul(k.dot(v)).mul(float(1).sub(cos(theta))))
    .add(vec3(...pivot)).sub(vec3(0, progress.mul(drop), 0));
  const moved = modelWorldMatrixInverse.mul(vec4(select(fallen, rotated, restWorld), 1)).xyz;
  material.positionNode = select(done, vec3(0), moved);
  return material;
}

/**
 * Flame Core v2 façade: one WebGPU renderer, a fixed-step clock, the solver,
 * the volume renderer, a minimal studio scene and a CPU-driven fire light.
 * UI layers (React or not) talk only to this class; no GPU resource ever
 * leaves it and no field is read back.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FlameSolver } from './sim/FlameSolver.ts';
import { FlameVolumeRenderer } from './render/FlameVolumeRenderer.ts';
import { createGridSpec, type GridTier } from './sim/gridSpec.ts';
import { MAX_BRUSHES, estimateBrushPower, type FlameBrush, type Vec3 } from './sim/emitters.ts';
import { rasterizeSolids, type SolidShape } from './sim/solids.ts';
import { getPreset, type FlamePreset, type PresetId } from './presets.ts';
import type { FlameRenderParams } from './render/flameShading.ts';
import type { CombustionParams } from './sim/combustion.ts';
import type { FlowParams } from './sim/FlameSolver.ts';

export const SIMULATION_DT = 1 / 60;
export const MAX_SUBSTEPS = 2;

export interface FlameCoreOptions {
  canvas: HTMLCanvasElement;
  tier?: GridTier;
  preset?: PresetId;
  maxPixelRatio?: number;
  onDeviceLost?: (message: string) => void;
}

export interface FlameCoreMetrics {
  fps: number;
  frameIntervalMs: number;
  cpuFrameMs: number;
  substeps: number;
  droppedSeconds: number;
  simulationTime: number;
  dispatchesPerStep: number;
  tier: GridTier;
  dims: readonly [number, number, number];
  preset: PresetId;
}

export class FlameCore {
  readonly renderer: THREE.WebGPURenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
  readonly controls: OrbitControls;

  private solver!: FlameSolver;
  private volume!: FlameVolumeRenderer;
  private preset!: FlamePreset;
  private tier: GridTier;
  private readonly propGroup = new THREE.Group();
  private readonly fireLight = new THREE.PointLight(0xff9a4a, 0, 0, 2);
  private readonly keyLight = new THREE.DirectionalLight(0xfff1e0, 0.35);
  private toolBrushes: FlameBrush[] = [];
  private running = false;
  private accumulator = 0;
  private lastTime = 0;
  private disposed = false;
  private readonly listeners = new Set<(metrics: FlameCoreMetrics) => void>();
  private metrics: FlameCoreMetrics;
  private readonly resizeObserver: ResizeObserver;
  private readonly canvas: HTMLCanvasElement;

  static async create(options: FlameCoreOptions): Promise<FlameCore> {
    if (!('gpu' in navigator)) throw new Error('WebGPU indisponible dans ce navigateur.');
    const renderer = new THREE.WebGPURenderer({ canvas: options.canvas, antialias: false, alpha: false });
    await renderer.init();
    return new FlameCore(renderer, options);
  }

  private constructor(renderer: THREE.WebGPURenderer, options: FlameCoreOptions) {
    this.renderer = renderer;
    this.canvas = options.canvas;
    this.tier = options.tier ?? 'M';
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
      dispatchesPerStep: 0, tier: this.tier, dims: [0, 0, 0], preset: options.preset ?? 'bois',
    };
    this.build(getPreset(options.preset ?? 'bois'));

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(options.canvas);
    this.resize();
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  start(): void {
    if (this.running || this.disposed) return;
    this.running = true;
    this.lastTime = performance.now();
    void this.renderer.setAnimationLoop((time: number) => this.frame(time));
  }

  stop(): void {
    this.running = false;
    void this.renderer.setAnimationLoop(null);
  }

  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.volume.dispose();
    this.solver.dispose();
    this.clearProps();
    this.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      mesh.geometry?.dispose?.();
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
      for (const entry of Array.isArray(material) ? material : material ? [material] : []) entry.dispose();
    });
    this.listeners.clear();
    this.renderer.dispose();
  }

  onMetrics(listener: (metrics: FlameCoreMetrics) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // ---------------------------------------------------------------------------
  // Scene control
  // ---------------------------------------------------------------------------

  get presetId(): PresetId { return this.preset.id; }
  get gridTier(): GridTier { return this.tier; }
  get solverForTools(): Pick<FlameSolver, 'bounds' | 'grid'> { return this.solver; }

  /** Rebuild the solver for another recipe (domain size changes). */
  setPreset(id: PresetId): void {
    this.build(getPreset(id), true);
  }

  /** Rebuild at another grid tier, keeping the recipe and camera. */
  setTier(tier: GridTier): void {
    if (tier === this.tier) return;
    this.tier = tier;
    this.build(this.preset, false);
  }

  resetSimulation(): void {
    this.solver.reset();
  }

  /** Transient brushes from tools (lance-flammes, eau, souffle…), replaced as a set. */
  setToolBrushes(brushes: readonly FlameBrush[]): void {
    const room = MAX_BRUSHES - this.preset.brushes.length;
    this.toolBrushes = brushes.slice(0, Math.max(0, room));
    this.syncBrushes();
  }

  setRenderParams(patch: Partial<FlameRenderParams>): void {
    this.volume.setParams(patch);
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
    this.volume?.dispose();
    this.solver?.dispose();
    this.preset = preset;
    const grid = createGridSpec(this.tier, preset.worldHeight, preset.aspect);
    this.solver = new FlameSolver({ renderer: this.renderer, grid, boundary: preset.boundary });
    this.solver.setCombustion(preset.combustion);
    this.solver.setFlow(preset.flow);
    this.solver.setSolidMask(rasterizeSolids(grid, [0, 0, 0], preset.solids));
    this.volume = new FlameVolumeRenderer({
      renderer: this.renderer,
      solver: this.solver,
      scene: this.scene,
      camera: this.camera,
      params: preset.render,
    });
    this.toolBrushes = [];
    this.syncBrushes();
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
    this.metrics = { ...this.metrics, preset: preset.id, tier: this.tier, dims: grid.dims, dispatchesPerStep: this.solver.dispatchesPerStep };
  }

  private syncBrushes(): void {
    this.solver.setBrushes([...this.preset.brushes, ...this.toolBrushes]);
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
      const mesh = createPropMesh(prop.solid, prop.color, prop.emissiveHeat ?? 0);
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
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private frame(now: number): void {
    if (!this.running) return;
    const started = performance.now();
    const interval = Math.min(0.1, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.accumulator += interval;
    let substeps = 0;
    while (this.accumulator >= SIMULATION_DT && substeps < MAX_SUBSTEPS) {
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
    this.volume.render(this.solver.simulationTime);

    const cpu = performance.now() - started;
    const blend = 0.08;
    const m = this.metrics;
    const intervalMs = interval * 1000;
    this.metrics = {
      ...m,
      frameIntervalMs: m.frameIntervalMs === 0 ? intervalMs : m.frameIntervalMs + (intervalMs - m.frameIntervalMs) * blend,
      cpuFrameMs: m.cpuFrameMs + (cpu - m.cpuFrameMs) * blend,
      substeps,
      droppedSeconds: m.droppedSeconds + dropped,
      simulationTime: this.solver.simulationTime,
      dispatchesPerStep: this.solver.dispatchesPerStep,
    };
    this.metrics.fps = this.metrics.frameIntervalMs > 0 ? 1000 / this.metrics.frameIntervalMs : 0;
    for (const listener of this.listeners) listener(this.metrics);
  }

  /** CPU estimate: emitted fuel power × gain × flicker. No readback. */
  private updateFireLight(): void {
    const brushes = [...this.preset.brushes, ...this.toolBrushes];
    let power = 0;
    const centroid = new THREE.Vector3();
    for (const brush of brushes) {
      const p = estimateBrushPower(brush);
      if (p <= 0) continue;
      power += p;
      const end = brush.shape === 'capsule' ? brush.b : brush.a;
      centroid.x += p * (brush.a[0] + end[0]) / 2;
      centroid.y += p * (brush.a[1] + end[1]) / 2;
      centroid.z += p * (brush.a[2] + end[2]) / 2;
    }
    if (power <= 0) {
      this.fireLight.intensity = 0;
      return;
    }
    centroid.divideScalar(power);
    const t = this.solver.simulationTime;
    const flicker = 0.82 + 0.1 * Math.sin(t * 11.3) + 0.06 * Math.sin(t * 23.7 + 1.3) + 0.04 * Math.sin(t * 5.1 + 0.4);
    this.fireLight.position.set(centroid.x, centroid.y + this.preset.worldHeight * 0.12, centroid.z);
    this.fireLight.intensity = power * this.preset.lightGain * flicker;
  }
}

function createPropMesh(solid: SolidShape, color: string, emissiveHeat: number): THREE.Mesh {
  const material = new THREE.MeshStandardNodeMaterial({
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
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(solid.radius, length, 8, 24), material);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    if (length > 1e-6) mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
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

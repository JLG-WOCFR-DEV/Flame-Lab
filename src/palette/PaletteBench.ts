import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FlameSolver } from '../core/sim/FlameSolver.ts';
import { FlameVolumeRenderer } from '../core/render/FlameVolumeRenderer.ts';
import { createGridSpec } from '../core/sim/gridSpec.ts';
import { getPreset } from '../core/presets.ts';
import { createBrush, type Vec3 } from '../core/sim/emitters.ts';
import { rasterizeSolids, type SolidShape } from '../core/sim/solids.ts';
import { FlameEmbers } from '../core/embers/FlameEmbers.ts';
import { MovingObstacleNodes } from '../core/sim/movingObstacleNodes.ts';
import type { MovingObstacle } from '../core/sim/movingObstacle.ts';
import { createPaddleMotion, stepPaddle, type MutableVec3 } from '../core/paddleMotion.ts';
import { bindHeatedMetal, createPaddleHeat } from '../core/render/heatedMetal.ts';
import { createPaddleMesh } from '../core/ScenePaddle.ts';

const DT = 1 / 60;
export const PALETTE_QUALITY = {
  fluid: { renderScale: 0.45, raySteps: 64, pixelRatio: 1, description: 'Image plus douce, priorité aux mouvements.' },
  balanced: { renderScale: 0.65, raySteps: 96, pixelRatio: 1.5, description: 'Le compromis du prototype : détails et réactivité.' },
  detailed: { renderScale: 1, raySteps: 144, pixelRatio: 1.5, description: 'Contours plus fins, plus exigeant pour le GPU.' },
} as const;
export type PaletteQuality = keyof typeof PALETTE_QUALITY;
/** Dedicated C74 host: one renderer/device, no React, no persistent scene format. */
export class PaletteBench {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 1, 0.02, 30);
  readonly controls: OrbitControls;
  readonly solver: FlameSolver;
  readonly volume: FlameVolumeRenderer;
  /** C77 embers of the brazier; they also meet the blade. */
  readonly embers: FlameEmbers;
  private readonly blade = new MovingObstacleNodes();
  private readonly paddleHeat: ReturnType<typeof createPaddleHeat>;
  readonly paddle: ReturnType<typeof createPaddleMesh>;
  readonly motion = createPaddleMotion();
  readonly renderer: THREE.WebGPURenderer;
  paused = false;
  coupled = true;
  ready = false;
  fps = 0;
  dragging = false;
  quality: PaletteQuality = 'balanced';
  private readonly light = new THREE.PointLight(0xffa359, 3, 8, 2);
  private readonly resizeObserver: ResizeObserver;
  private readonly raycaster = new THREE.Raycaster();
  private readonly plane = new THREE.Plane();
  private readonly pointer = new THREE.Vector2();
  private readonly hit = new THREE.Vector3();
  private readonly dragOffset = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private pointerId: number | null = null;
  private previous = 0;
  private accumulator = 0;
  private disposed = false;
  private released = false;
  private warming = true;
  private frameId = 0;
  private readonly events = new AbortController();

  static async create(canvas: HTMLCanvasElement, signal: AbortSignal, onFailure: (message: string) => void): Promise<PaletteBench> {
    signal.throwIfAborted();
    if (!navigator.gpu) throw new Error('WebGPU est nécessaire pour ce prototype. Ouvrez-le dans un navigateur compatible.');
    const renderer = new THREE.WebGPURenderer({ canvas, antialias: false });
    let bench: PaletteBench | undefined;
    const abort = () => bench?.dispose();
    try {
      await renderer.init();
      signal.throwIfAborted();
      bench = new PaletteBench(canvas, renderer, onFailure);
      renderer.onDeviceLost = info => { bench?.dispose(); onFailure(info.message || 'Connexion au GPU perdue. Rechargez la page.'); };
      signal.addEventListener('abort', abort, { once: true });
      await renderer.computeAsync([...bench.solver.warmupPasses(DT), ...bench.embers.warmupPasses(DT)]);
      signal.throwIfAborted();
      await renderer.compileAsync(bench.scene, bench.camera);
      await renderer.compileAsync(bench.volume.volumeScene, bench.camera);
      await renderer.compileAsync(bench.embers.scene, bench.camera);
      bench.solver.reset();
      bench.embers.reset();
      bench.advance();
      bench.embers.setExtinction(bench.volume.params.sootExtinction);
      bench.volume.render(DT);
      await (renderer.backend as unknown as { device: GPUDevice }).device.queue.onSubmittedWorkDone();
      signal.throwIfAborted();
      if (bench.disposed) throw new Error('Initialisation du prototype interrompue.');
      bench.warming = false;
      bench.ready = true;
      bench.start();
      return bench;
    } catch (error) {
      if (bench) { bench.warming = false; bench.dispose(); } else renderer.dispose();
      throw error;
    } finally {
      signal.removeEventListener('abort', abort);
      if (bench?.disposed) { bench.warming = false; bench.release(); }
    }
  }

  private constructor(private readonly canvas: HTMLCanvasElement, renderer: THREE.WebGPURenderer, private readonly onFailure: (message: string) => void) {
    this.renderer = renderer;
    renderer.setPixelRatio(Math.min(devicePixelRatio, PALETTE_QUALITY[this.quality].pixelRatio));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.setClearColor(0, 0);
    this.scene.background = new THREE.Color(0x0b0b0e);
    this.scene.add(new THREE.HemisphereLight(0xb1b5c4, 0x30251b, 1.2));
    const key = new THREE.DirectionalLight(0xffeee0, 2.5);
    key.position.set(-2, 4, 3);
    this.scene.add(key, this.light);
    this.light.position.set(0, 0.6, 0.1);
    this.camera.position.set(2.3, 1.65, 3.5);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 0.85, 0);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.minDistance = 2;
    this.controls.maxDistance = 7;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.update();

    const metal = new THREE.MeshStandardNodeMaterial({ color: 0x686b70, metalness: 0.65, roughness: 0.38 });
    const dark = new THREE.MeshStandardNodeMaterial({ color: 0x28292c, metalness: 0.5, roughness: 0.7 });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 80), new THREE.MeshStandardNodeMaterial({ color: 0x242124, roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.01;
    this.scene.add(floor);
    // Original procedural brazier; collision is its base and twelve rim capsules.
    const profile = [[0.24, 0.12], [0.26, 0.15], [0.45, 0.29], [0.45, 0.32], [0.42, 0.32], [0.25, 0.18]];
    const bowl = new THREE.Mesh(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 48), dark);
    this.scene.add(bowl);
    for (const angle of [0, 2 * Math.PI / 3, 4 * Math.PI / 3]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.16, 12), dark);
      leg.position.set(Math.cos(angle) * 0.23, 0.08, Math.sin(angle) * 0.23);
      this.scene.add(leg);
    }
    const base: SolidShape = { shape: 'box', a: [0, 0.18, 0], b: [0.27, 0.035, 0.27], radius: 0 };
    const solids: SolidShape[] = [base];
    this.scene.add(shapeMesh(base, dark));
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6, b = (i + 1) * Math.PI / 6;
      const rim: SolidShape = { shape: 'capsule', a: [0.435 * Math.cos(a), 0.3, 0.435 * Math.sin(a)],
        b: [0.435 * Math.cos(b), 0.3, 0.435 * Math.sin(b)], radius: 0.022 };
      solids.push(rim);
      this.scene.add(shapeMesh(rim, metal));
    }
    const preset = getPreset('bois');
    const logs = preset.solids.map(s => ({ ...s, a: [s.a[0], s.a[1] + 0.21, s.a[2]] as Vec3, b: [s.b[0], s.b[1] + 0.21, s.b[2]] as Vec3 }));
    const wood = new THREE.MeshStandardNodeMaterial({ color: 0x38251c, roughness: 0.96, emissive: 0xff3608, emissiveIntensity: 0.16 });
    for (const log of logs) { this.scene.add(shapeMesh(log, wood)); solids.push(log); }

    this.paddle = createPaddleMesh(this.motion.halfSize, dark);
    this.scene.add(this.paddle);
    this.syncMesh();

    const grid = createGridSpec('M', 2.4, [1, 1.2, 1]);
    this.solver = new FlameSolver({ renderer, grid, movingObstacle: true });
    bowl.material = dark.clone();
    bindHeatedMetal(bowl.material, this.solver);
    bindHeatedMetal(metal, this.solver);
    const blade = this.paddle.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardNodeMaterial>;
    this.paddleHeat = createPaddleHeat(blade.material, this.solver, renderer, this.motion, DT);
    this.solver.setCombustion(preset.combustion);
    this.solver.setFlow({ ...preset.flow, spongeSide: 3, spongeTop: 3 });
    this.solver.setSolidMask(rasterizeSolids(grid, [0, 0, 0], solids));
    const brushes = logs.map((log, i) => createBrush(`brasero-${i}`, {
      kind: 'fuel', shape: 'capsule', a: log.a, b: log.b, radius: log.radius + 0.035,
      softness: 0.04, fuelRate: 6, heat: 0.9, flicker: 0.55,
    }));
    this.solver.setBrushes(brushes);
    this.setBlade(this.motion);
    this.embers = new FlameEmbers({ renderer, solver: this.solver, brushes, params: { rate: 45 }, obstacle: this.blade });
    this.volume = new FlameVolumeRenderer({ renderer, solver: this.solver, scene: this.scene, camera: this.camera,
      extraRadiance: (context) => this.embers.radiance(context),
      params: { ...preset.render, renderScale: 0.65, temporalBlend: 0, detailAmplitude: 0.35 } });
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
    const options = { signal: this.events.signal, capture: true };
    canvas.addEventListener('pointerdown', this.down, options);
    canvas.addEventListener('pointermove', this.move, options);
    canvas.addEventListener('pointerup', this.up, options);
    canvas.addEventListener('pointercancel', this.up, options);
    canvas.addEventListener('lostpointercapture', this.up, options);
    canvas.addEventListener('keydown', this.key, { signal: this.events.signal });
    window.addEventListener('blur', this.cancelDrag, { signal: this.events.signal });
    document.addEventListener('visibilitychange', this.cancelDrag, { signal: this.events.signal });
  }

  private resize(): void {
    const width = Math.max(1, this.canvas.clientWidth), height = Math.max(1, this.canvas.clientHeight);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // Give the model the free space beside/before the controls.
    this.camera.setViewOffset(width, height, width > 700 ? width * 0.1 : 0, width > 700 ? 0 : height * 0.12, width, height);
    this.camera.updateProjectionMatrix();
  }
  private point(event: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }
  private readonly down = (event: PointerEvent): void => {
    if (event.button !== 0 || this.pointerId !== null || !this.ready || this.paused) return;
    this.point(event);
    if (!this.raycaster.intersectObject(this.paddle, true).length) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    this.canvas.focus({ preventScroll: true });
    this.controls.enabled = false;
    this.dragging = true;
    this.pointerId = event.pointerId;
    this.camera.getWorldDirection(this.direction);
    this.plane.setFromNormalAndCoplanarPoint(this.direction, this.paddle.position);
    if (this.raycaster.ray.intersectPlane(this.plane, this.hit)) this.dragOffset.copy(this.paddle.position).sub(this.hit);
    this.canvas.setPointerCapture(event.pointerId);
    this.canvas.style.cursor = 'grabbing';
  };
  private readonly move = (event: PointerEvent): void => {
    this.point(event);
    if (this.pointerId === event.pointerId) {
      event.stopImmediatePropagation();
      if (this.raycaster.ray.intersectPlane(this.plane, this.hit)) {
        this.hit.add(this.dragOffset);
        this.motion.target = this.hit.toArray() as MutableVec3;
      }
    } else if (this.pointerId === null) {
      this.canvas.style.cursor = this.raycaster.intersectObject(this.paddle, true).length ? 'grab' : 'default';
    }
  };
  private readonly up = (event: PointerEvent): void => {
    if (this.pointerId !== event.pointerId) return;
    event.stopImmediatePropagation();
    this.cancelDrag();
  };
  private readonly cancelDrag = (): void => {
    const id = this.pointerId;
    this.pointerId = null;
    this.dragging = false;
    this.controls.enabled = true;
    this.motion.target = [...this.motion.center];
    this.motion.velocity.fill(0);
    this.motion.angularVelocity = 0;
    if (id !== null && this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
    this.canvas.style.cursor = 'default';
  };
  private readonly key = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') { this.cancelDrag(); return; }
    if (!this.ready || this.paused) return;
    const keys: Record<string, [number, number]> = { ArrowLeft: [0, -0.06], ArrowRight: [0, 0.06], ArrowUp: [1, 0.06], ArrowDown: [1, -0.06], PageUp: [2, -0.06], PageDown: [2, 0.06] };
    const delta = keys[event.key];
    if (delta) this.motion.target[delta[0]] += delta[1];
    else if (event.key.toLowerCase() === 'q') this.motion.targetAngle += 0.1;
    else if (event.key.toLowerCase() === 'e') this.motion.targetAngle -= 0.1;
    else return;
    event.preventDefault();
  };

  setPaused(value: boolean): void { this.cancelDrag(); this.paused = value; this.accumulator = 0; }
  /** Render-only presets: keep the live simulation, blade pose and fixed step. */
  setQuality(value: PaletteQuality): void {
    if (this.disposed) throw new Error('Prototype fermé.');
    if (!Object.hasOwn(PALETTE_QUALITY, value)) throw new RangeError('Qualité inconnue.');
    if (value === this.quality) return;
    const profile = PALETTE_QUALITY[value];
    this.volume.setParams({ renderScale: profile.renderScale, raySteps: profile.raySteps });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, profile.pixelRatio));
    this.quality = value;
    this.resize();
  }
  setCoupled(value: boolean): void { this.coupled = value; this.setBlade(value ? { ...this.motion, velocity: [0, 0, 0], angularVelocity: 0 } : null); }
  reset(): void {
    this.cancelDrag();
    Object.assign(this.motion, createPaddleMotion());
    this.syncMesh();
    this.setBlade(this.coupled ? this.motion : null);
    this.solver.reset();
    this.solver.clearNow();
    this.paddleHeat.reset();
    this.embers.clearNow();
    this.volume.resetSequence();
    this.accumulator = 0;
  }
  /** Same wall for the gas and the embers. */
  private setBlade(body: MovingObstacle | null): void {
    this.solver.setMovingObstacle(body);
    this.blade.set(body, this.solver.grid.cellSize);
  }
  private advance(): void { this.solver.step(DT); this.paddleHeat.step(); this.embers.step(DT); }
  private syncMesh(): void { this.paddle.position.set(...this.motion.center); this.paddle.rotation.z = this.motion.angle; this.paddle.updateMatrixWorld(true); }

  /** Exposed for deterministic bench checks; never reads GPU data. */
  step(count = 1): void {
    if (!Number.isInteger(count) || count < 0 || count > 600) throw new RangeError('Nombre de pas hors bornes.');
    for (let i = 0; i < count; i++) {
      stepPaddle(this.motion, DT, this.solver.grid.cellSize);
      this.setBlade(this.coupled ? this.motion : null);
      this.advance();
    }
    this.syncMesh();
  }
  render(): void {
    this.controls.update();
    this.light.intensity = 3.5 + 0.4 * Math.sin(this.solver.simulationTime * 12.3);
    this.embers.setExtinction(this.volume.params.sootExtinction);
    this.volume.render(this.solver.simulationTime);
  }
  stop(): void { cancelAnimationFrame(this.frameId); this.frameId = 0; this.previous = 0; this.accumulator = 0; }
  start(): void {
    if (!this.ready || this.disposed || this.frameId) return;
    this.previous = performance.now();
    this.frameId = requestAnimationFrame(this.frame);
  }
  private readonly frame = (now: number): void => {
    if (this.disposed) return;
    try { this.advanceFrame(now); }
    catch (error) { this.dispose(); this.onFailure(error instanceof Error ? error.message : String(error)); }
  };
  private advanceFrame(now: number): void {
    const elapsed = (now - this.previous) / 1000;
    this.previous = now;
    if (!document.hidden && elapsed < 0.25) {
      if (elapsed > 0) this.fps += (1 / elapsed - this.fps) * 0.08;
      this.accumulator = this.paused ? 0 : this.accumulator + elapsed;
      let steps = 0;
      // Interactive budget: never double the GPU work to catch up a late frame.
      while (this.accumulator >= DT && steps < 1) { this.step(); this.accumulator -= DT; steps++; }
      if (this.accumulator >= DT) this.accumulator %= DT;
      this.render();
    } else this.accumulator = 0;
    this.frameId = requestAnimationFrame(this.frame);
  }
  dispose(): void {
    this.disposed = true;
    this.ready = false;
    this.stop();
    if (!this.warming) this.release();
  }
  private release(): void {
    if (this.released) return;
    this.released = true;
    this.cancelDrag();
    this.events.abort();
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.volume.dispose();
    this.embers.dispose();
    this.paddleHeat.dispose();
    this.solver.dispose();
    const materials = new Set<THREE.Material>();
    this.scene.traverse(object => {
      if (object instanceof THREE.Mesh) { object.geometry.dispose(); for (const m of Array.isArray(object.material) ? object.material : [object.material]) materials.add(m); }
    });
    materials.forEach(m => m.dispose());
    this.renderer.dispose();
  }
}

function shapeMesh(shape: SolidShape, material: THREE.Material): THREE.Mesh {
  if (shape.shape === 'box') {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(shape.b[0] * 2, shape.b[1] * 2, shape.b[2] * 2), material);
    mesh.position.set(...shape.a);
    return mesh;
  }
  const a = new THREE.Vector3(...shape.a), b = new THREE.Vector3(...shape.b);
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(shape.radius, a.distanceTo(b), 6, 16), material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
  return mesh;
}

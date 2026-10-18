import { LiquidVisualRenderer, type LiquidDisplayMode } from './LiquidVisualRenderer';
import type { LiquidCommand } from './commands';
import { parseLiquidScene, type LiquidScene } from './scene';
import {
  LIQUID_FIELDS, LIQUID_META, LIQUID_META_BYTES,
  liquidComputeWgsl, liquidRenderWgsl, liquidThermalForceSamplingWgsl,
  type LiquidField,
} from './shaders/LiquidKernels';
import {
  THERMAL_ENTRIES, THERMAL_FIELDS, THERMAL_META, THERMAL_META_COUNT,
  THERMAL_POST_TRANSPORT, liquidThermalWgsl,
} from './shaders/LiquidThermalKernels';
import { liquidThermalForcesWgsl } from './shaders/LiquidThermalForces';
import { liquidVelocityAdvectionWgsl, VELOCITY_ADVECTION_ENTRIES } from './shaders/LiquidVelocityAdvection';

export type LiquidVelocityAdvection = 'semi-lagrangian-v1' | 'maccormack-bounded-v1';

export interface LiquidThermalSnapshot {
  mode: 'reactive-v1';
  fields: {
    waterEnergyJ: Float32Array;
    fuelEnergyJ: Float32Array;
    fuelVapourKg: Float32Array;
    oxygenKg: Float32Array;
    productsKg: Float32Array;
    steamKg: Float32Array;
    inertKg: Float32Array;
    gasEnergyJ: Float32Array;
  };
  ledger: Record<string, number>;
  diagnostics: {
    massResidualKg: number;
    energyResidualJ: number;
    maxTemperatureK: number;
    maxGasRatio: number;
    maxVapourRatio: number;
    gasLimiterActivations: number;
    failureStage: number;
    failureReason: number;
    failureCell: number;
    failureValue: number;
    failureLimit: number;
    failureAlpha1: number;
    failureAlpha2: number;
    failureEnergy1: number;
    failureEnergy2: number;
    failureFluxL: number;
    failureFluxR: number;
    failureFluxB: number;
    failureFluxT: number;
    failureEnergyFluxL: number;
    failureEnergyFluxR: number;
    failureEnergyFluxB: number;
    failureEnergyFluxT: number;
  };
}

export interface LiquidSnapshot {
  velocityAdvection: LiquidVelocityAdvection;
  width: number;
  height: number;
  dx: number;
  dy: number;
  depth: number;
  time: number;
  steps: number;
  alphaW: Float32Array;
  alphaF: Float32Array;
  u: Float32Array;
  v: Float32Array;
  solid: Uint8Array;
  ledger: {
    initialWaterM3: number;
    initialFuelM3: number;
    requestedWaterM3: number;
    requestedFuelM3: number;
    acceptedWaterM3: number;
    acceptedFuelM3: number;
    rejectedWaterM3: number;
    rejectedFuelM3: number;
    outWaterM3: number;
    outFuelM3: number;
    evaporatedWaterM3: number;
    evaporatedFuelM3: number;
    presentWaterM3: number;
    presentFuelM3: number;
    residualWaterM3: number;
    residualFuelM3: number;
    displacedAirKg: number;
  };
  diagnostics: {
    flag: number;
    halt: boolean;
    effectiveDt: number;
    maxRate: number;
    maxCfl: number;
    maxDivergenceDt: number;
    maximumFractionViolation: number;
    pressureResidual2: number;
    pressureInitialResidual2: number;
    pressureIterations: number;
    pressureFailure: number;
    correctedFaces: number;
    limitedFaces: number;
    fluxRepairAttempts: number;
    fluxRepairIterations: number;
    fluxRepairLimitedFaces: number;
    fluxRepairFailure: number;
  };
  capabilities: {
    maxComputeWorkgroupSizeX: number;
    maxComputeWorkgroupSizeY: number;
    maxComputeInvocationsPerWorkgroup: number;
    maxComputeWorkgroupStorageSize: number;
    allocatedBytes: number;
    pressureLanes: 64 | 256;
  };
  thermal: LiquidThermalSnapshot | null;
}

const MAX_COMMANDS = 32;
const MEMORY_CAP_BYTES = 32 * 1024 * 1024;
const FLOAT_BYTES = 4;
const THERMAL_CHANNELS = ['EW0', 'EF0', 'GF0', 'GO0', 'GP0', 'GS0', 'GN0', 'EG0'] as const;
const align16 = (bytes: number): number => Math.ceil(bytes / 16) * 16;
const ENTRIES = [
  'beginFrame', 'beginStep', 'rate', 'freezeDt', 'inject', 'advectU', 'advectV',
  'pressure', 'projectU', 'projectV', 'reconstruct', 'fluxX', 'fluxY',
  'lowAndBudgets', 'limitX', 'limitY', 'gatherValidate',
  'beginFluxRepair', 'repairFlux', 'commit', 'ledger',
] as const;
type Entry = typeof ENTRIES[number];

function floatBits(value: number): number {
  const view = new DataView(new ArrayBuffer(4));
  view.setFloat32(0, value, true);
  return view.getUint32(0, true);
}
function bitsFloat(value: number): number {
  const view = new DataView(new ArrayBuffer(4));
  view.setUint32(0, value, true);
  return view.getFloat32(0, true);
}
function assertSupportedScene(scene: LiquidScene): void {
  const { nx, ny, width, height } = scene.domain;
  if (!Number.isInteger(nx) || !Number.isInteger(ny) || nx < 32 || ny < 32
    || nx > 256 || ny > 256 || nx % 8 || ny % 8 || !Number.isFinite(width)
    || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('Grille liquide hors des limites de ce solveur.');
  }
}

/** An explicit f32 GPU candidate. No mutable simulation buffer is placed in
 * React state and no readback occurs in encodeFrame or render. Callers submit
 * each encoder before calling encodeFrame again so the command upload stays
 * ordered with that frame; snapshot is an explicit, asynchronous diagnostic.
 */
export class LiquidGpuSolver {
  readonly scene: LiquidScene;
  readonly allocatedBytes: number;
  readonly fieldStride: number;
  readonly pressureLanes: 64 | 256;
  readonly thermalMode: 'cold' | 'reactive-v1';
  readonly velocityAdvection: LiquidVelocityAdvection;
  private readonly device: GPUDevice;
  private readonly slab: GPUBuffer;
  private readonly meta: GPUBuffer;
  private readonly commandBuffer: GPUBuffer;
  private readonly computeBindGroup: GPUBindGroup;
  private readonly renderBindGroup: GPUBindGroup;
  private readonly pipelines: Record<string, GPUComputePipeline>;
  private readonly metaBytes: number;
  private readonly renderPipeline: GPURenderPipeline;
  private readonly visualRenderer: LiquidVisualRenderer;
  private readonly solidSeed: Uint8Array;
  private disposed = false;

  private constructor(args: {
    device: GPUDevice; scene: LiquidScene; slab: GPUBuffer; meta: GPUBuffer;
    commandBuffer: GPUBuffer; computeBindGroup: GPUBindGroup;
    renderBindGroup: GPUBindGroup; pipelines: Record<string, GPUComputePipeline>;
    renderPipeline: GPURenderPipeline; visualRenderer: LiquidVisualRenderer; fieldStride: number;
    allocatedBytes: number; solidSeed: Uint8Array; pressureLanes: 64 | 256;
    thermalMode: 'cold' | 'reactive-v1'; velocityAdvection: LiquidVelocityAdvection; metaBytes: number;
  }) {
    this.device = args.device;
    this.scene = args.scene;
    this.slab = args.slab;
    this.meta = args.meta;
    this.commandBuffer = args.commandBuffer;
    this.computeBindGroup = args.computeBindGroup;
    this.renderBindGroup = args.renderBindGroup;
    this.pipelines = args.pipelines;
    this.renderPipeline = args.renderPipeline;
    this.visualRenderer = args.visualRenderer;
    this.fieldStride = args.fieldStride;
    this.allocatedBytes = args.allocatedBytes;
    this.pressureLanes = args.pressureLanes;
    this.thermalMode = args.thermalMode;
    this.velocityAdvection = args.velocityAdvection;
    this.metaBytes = args.metaBytes;
    this.solidSeed = args.solidSeed;
  }

  static async create(device: GPUDevice, inputScene: LiquidScene, format: GPUTextureFormat,
    options: { velocityAdvection?: LiquidVelocityAdvection } = {}): Promise<LiquidGpuSolver> {
    const scene = parseLiquidScene(inputScene);
    assertSupportedScene(scene);
    const thermalMode = scene.thermalMode;
    const thermal = thermalMode === 'reactive-v1';
    const { nx, ny, width, height, depth } = scene.domain;
    const velocityAdvection = options.velocityAdvection ?? 'semi-lagrangian-v1';
    if (velocityAdvection !== 'semi-lagrangian-v1' && velocityAdvection !== 'maccormack-bounded-v1') {
      throw new Error('Mode de transport MAC liquide inconnu.');
    }
    const correctedVelocity = velocityAdvection === 'maccormack-bounded-v1';
    if (correctedVelocity && (!thermal || nx !== 64 || ny !== 48)) {
      throw new Error('Le transport MAC corrigé est limité aux scènes reactive-v1 en 64 × 48.');
    }
    if (device.limits.maxComputeWorkgroupSizeX < 8 || device.limits.maxComputeWorkgroupSizeY < 8
      || device.limits.maxComputeInvocationsPerWorkgroup < 64) {
      throw new Error('Limites de workgroup WebGPU insuffisantes pour le liquide.');
    }
    const pressureLanes: 64 | 256 = device.limits.maxComputeWorkgroupSizeX >= 16
      && device.limits.maxComputeWorkgroupSizeY >= 16
      && device.limits.maxComputeInvocationsPerWorkgroup >= 256
      && device.limits.maxComputeWorkgroupStorageSize >= 4096 ? 256 : 64;
    const cells = nx * ny;
    const uCount = (nx + 1) * ny;
    const vCount = nx * (ny + 1);
    const stride = Math.max(cells, uCount, vCount);
    // Optional forward and reverse U/V fields: exactly two MAC scratch pairs.
    const scratchFieldOffset = LIQUID_FIELDS.length + (thermal ? THERMAL_FIELDS.length : 0);
    const slabBytes = (scratchFieldOffset + (correctedVelocity ? 4 : 0)) * stride * FLOAT_BYTES;
    const metaBytes = thermal ? align16((Object.keys(LIQUID_META).length + THERMAL_META_COUNT) * FLOAT_BYTES) : LIQUID_META_BYTES;
    const commandBytes = MAX_COMMANDS * 8 * FLOAT_BYTES;
    const visualBytes = nx * 4 * ny * 4 * 8 * 4;
    const allocatedBytes = slabBytes + metaBytes + commandBytes + visualBytes;
    if (allocatedBytes > MEMORY_CAP_BYTES || slabBytes > device.limits.maxStorageBufferBindingSize
      || slabBytes > device.limits.maxBufferSize) {
      throw new Error(`Budget GPU liquide dépassé (${allocatedBytes} octets).`);
    }
    const dx = width / nx;
    const dy = height / ny;
    const cellVolume = dx * dy * depth;
    const seed = new Float32Array(slabBytes / FLOAT_BYTES);
    const offset = (field: LiquidField): number => LIQUID_FIELDS.indexOf(field) * stride;
    const thermalOffset = (field: string): number => (LIQUID_FIELDS.length + THERMAL_FIELDS.indexOf(field)) * stride;
    const solid = new Uint8Array(cells);
    const initialWaterHeat = thermal ? new Float64Array(cells) : null;
    const initialFuelHeat = thermal ? new Float64Array(cells) : null;
    for (const rectangle of scene.solids) {
      const x0 = Math.round(rectangle.x / dx);
      const x1 = Math.round((rectangle.x + rectangle.width) / dx);
      const y0 = Math.round(rectangle.y / dy);
      const y1 = Math.round((rectangle.y + rectangle.height) / dy);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = y * nx + x;
        solid[i] = 1;
        seed[offset('SOLID') + i] = 1;
      }
    }
    for (const rectangle of scene.initial) {
      const xmin = Math.max(0, Math.floor(rectangle.x / dx));
      const xmax = Math.min(nx, Math.ceil((rectangle.x + rectangle.width) / dx));
      const ymin = Math.max(0, Math.floor(rectangle.y / dy));
      const ymax = Math.min(ny, Math.ceil((rectangle.y + rectangle.height) / dy));
      const field = rectangle.material === 'water' ? 'W0' : 'F0';
      for (let y = ymin; y < ymax; y++) for (let x = xmin; x < xmax; x++) {
        const overlapX = Math.max(0, Math.min((x + 1) * dx, rectangle.x + rectangle.width)
          - Math.max(x * dx, rectangle.x));
        const overlapY = Math.max(0, Math.min((y + 1) * dy, rectangle.y + rectangle.height)
          - Math.max(y * dy, rectangle.y));
        const fraction = overlapX * overlapY / (dx * dy);
        const i = y * nx + x;
        if (solid[i] && fraction > 1e-10) throw new Error('Volume initial dans une paroi.');
        seed[offset(field) + i] += fraction;
        if (initialWaterHeat && initialFuelHeat) {
          (rectangle.material === 'water' ? initialWaterHeat : initialFuelHeat)[i] += fraction * rectangle.temperature;
        }
      }
    }
    let initialWater = 0;
    let initialFuel = 0;
    for (let i = 0; i < cells; i++) {
      if (seed[offset('W0') + i] + seed[offset('F0') + i] > 1 + 1e-6) {
        throw new Error('Volumes liquides initiaux superposés sur la grille.');
      }
      initialWater += seed[offset('W0') + i] * cellVolume;
      initialFuel += seed[offset('F0') + i] * cellVolume;
      if (thermal) {
        const w = seed[offset('W0') + i], f = seed[offset('F0') + i];
        seed[thermalOffset('INITIAL_W_K') + i] = w > 0 ? initialWaterHeat![i] / w : scene.ambientTemperature;
        seed[thermalOffset('INITIAL_F_K') + i] = f > 0 ? initialFuelHeat![i] / f : scene.ambientTemperature;
      }
    }
    // The open top gives the pressure matrix a Dirichlet connection. A sealed
    // component would be singular; refuse it instead of hiding a gauge change.
    const connected = new Uint8Array(cells);
    const stack: number[] = [];
    for (let x = 0; x < nx; x++) {
      const i = (ny - 1) * nx + x;
      if (!solid[i]) { connected[i] = 1; stack.push(i); }
    }
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % nx;
      const y = Math.floor(i / nx);
      const next = [x > 0 ? i - 1 : -1, x + 1 < nx ? i + 1 : -1,
        y > 0 ? i - nx : -1, y + 1 < ny ? i + nx : -1];
      for (const j of next) if (j >= 0 && !solid[j] && !connected[j]) {
        connected[j] = 1;
        stack.push(j);
      }
    }
    for (let i = 0; i < cells; i++) if (!solid[i] && !connected[i]) {
      throw new Error('Composante liquide fermée : jauge de pression non prise en charge par le candidat GPU.');
    }

    let slab: GPUBuffer | undefined;
    let meta: GPUBuffer | undefined;
    let commandBuffer: GPUBuffer | undefined;
    let visualRenderer: LiquidVisualRenderer | undefined;
    try {
      slab = device.createBuffer({ label: 'Liquid f32 state slab', size: slabBytes,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
      meta = device.createBuffer({ label: 'Liquid f32 ledger and validation', size: metaBytes,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
      commandBuffer = device.createBuffer({ label: 'Liquid held commands', size: commandBytes,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(slab, 0, seed);
      const metaSeed = new Uint32Array(metaBytes / 4);
      metaSeed[LIQUID_META.initialWater] = floatBits(initialWater);
      metaSeed[LIQUID_META.initialFuel] = floatBits(initialFuel);
      device.queue.writeBuffer(meta, 0, metaSeed);
      const computeLayout = device.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      ] });
      const computeBindGroup = device.createBindGroup({ layout: computeLayout, entries: [
        { binding: 0, resource: { buffer: slab } },
        { binding: 1, resource: { buffer: meta } },
        { binding: 2, resource: { buffer: commandBuffer } },
      ] });
      const renderLayout = device.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
      ] });
      const renderBindGroup = device.createBindGroup({ layout: renderLayout, entries: [
        { binding: 0, resource: { buffer: slab } },
        { binding: 1, resource: { buffer: meta } },
      ] });
      const computeModule = device.createShaderModule({ label: thermal ? 'Liquid reactive kernels' : 'Liquid cold kernels',
        code: liquidComputeWgsl(nx, ny, dx, dy, depth, stride, pressureLanes, thermal)
          + (thermal ? liquidThermalWgsl({ stride, fieldOffset: LIQUID_FIELDS.length,
            metaOffset: Object.keys(LIQUID_META).length, ambientK: scene.ambientTemperature })
            + liquidThermalForcesWgsl({ ambientK: scene.ambientTemperature })
            + liquidThermalForceSamplingWgsl() : '')
          + (correctedVelocity ? liquidVelocityAdvectionWgsl(stride, scratchFieldOffset) : '') });
      const renderModule = device.createShaderModule({ label: thermal ? 'Liquid reactive render' : 'Liquid cold render',
        code: liquidRenderWgsl(nx, ny, stride, thermal ? { cellVolume,
          thermalFieldIndices: THERMAL_CHANNELS.map(field => LIQUID_FIELDS.length + THERMAL_FIELDS.indexOf(field)),
        } : undefined) });
      const computePipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [computeLayout] });
      const pipelinePairs = await Promise.all([...ENTRIES, ...(thermal ? THERMAL_ENTRIES : []),
        ...(correctedVelocity ? VELOCITY_ADVECTION_ENTRIES : [])].map(async entry => [entry,
        await device.createComputePipelineAsync({ label: `Liquid ${entry}`,
          layout: computePipelineLayout, compute: { module: computeModule, entryPoint: entry } }),
      ] as const));
      const pipelines = Object.fromEntries(pipelinePairs) as Record<string, GPUComputePipeline>;
      const renderPipeline = await device.createRenderPipelineAsync({ label: thermal ? 'Liquid reactive display' : 'Liquid cold display',
        layout: device.createPipelineLayout({ bindGroupLayouts: [renderLayout] }),
        vertex: { module: renderModule, entryPoint: 'vs' },
        fragment: { module: renderModule, entryPoint: 'fs', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
      visualRenderer = await LiquidVisualRenderer.create(device, format, {
        nx, ny, stride, solidField: LIQUID_FIELDS.indexOf('SOLID'), cellVolume,
        thermalFields: thermal ? THERMAL_CHANNELS.map(field => LIQUID_FIELDS.length + THERMAL_FIELDS.indexOf(field)) : undefined,
      }, renderLayout, renderBindGroup, meta, LIQUID_META.flag);
      if (thermal) {
        const initializer = device.createCommandEncoder({ label: 'Liquid reactive inventory initialization' });
        const pass = initializer.beginComputePass();
        pass.setBindGroup(0, computeBindGroup);
        pass.setPipeline(pipelines.th_initialize);
        pass.dispatchWorkgroups(Math.ceil(cells / 64));
        pass.end();
        device.queue.submit([initializer.finish()]);
      }
      return new LiquidGpuSolver({ device, scene, slab, meta, commandBuffer,
        computeBindGroup, renderBindGroup, pipelines, renderPipeline, visualRenderer,
        fieldStride: stride, allocatedBytes, solidSeed: solid, pressureLanes,
        thermalMode, velocityAdvection, metaBytes });
    } catch (error) {
      visualRenderer?.dispose();
      commandBuffer?.destroy(); meta?.destroy(); slab?.destroy();
      throw error;
    }
  }

  /** Records up to four GPU substeps. An invalid candidate never reaches the
   * committed buffers. A later substep in this frame sees halt and does nothing.
   * Pressure and validation are deliberately not read back here.
   */
  encodeFrame(encoder: GPUCommandEncoder, commands: readonly LiquidCommand[],
    options: { paused: boolean; substeps?: number }): void {
    this.ensureAlive();
    if (options.paused) return;
    const substeps = options.substeps ?? 2;
    if (!Number.isInteger(substeps) || substeps < 0 || substeps > 4) {
      throw new RangeError('Le nombre de sous-pas liquides doit être compris entre 0 et 4.');
    }
    if (substeps === 0) return;
    if (commands.length > MAX_COMMANDS) throw new RangeError('Maximum 32 commandes liquides.');
    const { nx, ny, width, height } = this.scene.domain;
    const dx = width / nx, dy = height / ny;
    const data = new Float32Array(MAX_COMMANDS * 8);
    for (let k = 0; k < commands.length; k++) {
      const command = commands[k];
      if (!Number.isFinite(command.x) || !Number.isFinite(command.y)
        || !Number.isFinite(command.radius) || !Number.isFinite(command.litresPerSecond)
        || !Number.isFinite(command.ignitionWatts) || command.ignitionWatts < 0
        || command.ignitionWatts > 5000 || command.radius <= 0 || command.litresPerSecond < 0
        || !['water', 'fuel', 'ignite'].includes(command.tool)) {
        throw new Error('Commande liquide invalide.');
      }
      const material = command.tool === 'water' ? 0 : command.tool === 'fuel' ? 1 : 2;
      const sigma = Math.max(command.radius * 0.5, Math.max(dx, dy) * 0.7);
      const limit = 3 * sigma;
      const xmin = Math.max(0, Math.floor((command.x - limit) / dx - 0.5));
      const xmax = Math.min(nx - 1, Math.ceil((command.x + limit) / dx - 0.5));
      const ymin = Math.max(0, Math.floor((command.y - limit) / dy - 0.5));
      const ymax = Math.min(ny - 1, Math.ceil((command.y + limit) / dy - 0.5));
      let sumWeight = 0;
      for (let y = ymin; y <= ymax; y++) for (let x = xmin; x <= xmax; x++) {
        const i = y * nx + x;
        if (this.solidSeed[i]) continue;
        const d = Math.hypot((x + 0.5) * dx - command.x, (y + 0.5) * dy - command.y);
        if (d <= limit) sumWeight += Math.exp(-0.5 * (d / sigma) ** 2);
      }
      const base = 8 * k;
      data[base] = material;
      data[base + 1] = command.x;
      data[base + 2] = command.y;
      data[base + 3] = command.radius;
      data[base + 4] = material === 2 ? 0 : command.litresPerSecond;
      // Reserve two ppm against independent f32 exponential/accumulation
      // rounding. This remainder is an explicit rejected dose, never a mass
      // correction to already committed cells.
      data[base + 5] = sumWeight > 0 ? (1 - 2e-6) / sumWeight : 0;
      data[base + 6] = this.thermalMode === 'reactive-v1' && material === 2 ? command.ignitionWatts : 0;
      data[base + 7] = this.scene.ambientTemperature;
    }
    this.device.queue.writeBuffer(this.commandBuffer, 0, data);
    this.device.queue.writeBuffer(this.meta, LIQUID_META.commandCount * 4,
      new Uint32Array([commands.length]));
    const pass = encoder.beginComputePass({ label: this.thermalMode === 'cold'
      ? 'Liquid cold substeps' : 'Liquid reactive substeps' });
    pass.setBindGroup(0, this.computeBindGroup);
    const run = (entry: Entry | typeof THERMAL_ENTRIES[number] | typeof VELOCITY_ADVECTION_ENTRIES[number], count: number): void => {
      pass.setPipeline(this.pipelines[entry]);
      pass.dispatchWorkgroups(Math.max(1, Math.ceil(count / 64)));
    };
    run('beginFrame', 1);
    const cells = nx * ny;
    const uCount = (nx + 1) * ny;
    const vCount = nx * (ny + 1);
    for (let step = 0; step < substeps; step++) {
      run('beginStep', 1);
      run('rate', cells);
      run('freezeDt', 1);
      run('inject', cells);
      if (this.thermalMode === 'reactive-v1') run('th_prepare', cells);
      if (this.velocityAdvection === 'maccormack-bounded-v1') {
        run('macForwardU', uCount);
        run('macForwardV', vCount);
        run('macReverseU', uCount);
        run('macReverseV', vCount);
        run('macCorrectU', uCount);
        run('macCorrectV', vCount);
      } else {
        run('advectU', uCount);
        run('advectV', vCount);
      }
      run('pressure', 1);
      run('projectU', uCount);
      run('projectV', vCount);
      run('reconstruct', cells);
      run('fluxX', uCount);
      run('fluxY', vCount);
      run('lowAndBudgets', cells);
      run('limitX', uCount);
      run('limitY', vCount);
      run('gatherValidate', cells);
      run('beginFluxRepair', 1);
      run('repairFlux', 1);
      run('gatherValidate', cells);
      if (this.thermalMode === 'reactive-v1') {
        for (const entry of THERMAL_POST_TRANSPORT) {
          run(entry, entry === 'th_balance' ? 1 : entry.endsWith('X') ? uCount
            : entry.endsWith('Y') ? vCount : cells);
        }
        run('th_commit', cells);
      }
      run('commit', this.fieldStride);
      run('ledger', 1);
      if (this.thermalMode === 'reactive-v1') run('th_ledger', 1);
    }
    pass.end();
  }

  /** Draws committed fields only. A failed GPU validation paints a red border. */
  render(encoder: GPUCommandEncoder, target: GPUTextureView, width: number, height: number, mode: LiquidDisplayMode = 'diagnostic'): void {
    this.ensureAlive();
    if (width <= 0 || height <= 0) return;
    if (mode === 'visual') {
      this.visualRenderer.render(encoder, target, width, height, this.scene.domain.width / this.scene.domain.height);
      return;
    }
    const pass = encoder.beginRenderPass({ label: this.thermalMode === 'cold' ? 'Liquid cold display' : 'Liquid reactive display', colorAttachments: [{
      view: target, loadOp: 'clear', storeOp: 'store',
      clearValue: { r: 0.025, g: 0.035, b: 0.05, a: 1 },
    }] });
    const aspect = this.scene.domain.width / this.scene.domain.height;
    const fittedWidth = Math.min(width, height * aspect);
    const fittedHeight = Math.min(height, width / aspect);
    pass.setViewport((width - fittedWidth) / 2, (height - fittedHeight) / 2,
      fittedWidth, fittedHeight, 0, 1);
    pass.setPipeline(this.renderPipeline);
    pass.setBindGroup(0, this.renderBindGroup);
    pass.draw(3);
    pass.end();
  }

  /** Explicit diagnostic, never part of the render loop. Caller must submit
   * the latest simulation encoder before invoking this method. */
  async snapshot(): Promise<LiquidSnapshot> {
    this.ensureAlive();
    const { nx, ny, width, height, depth } = this.scene.domain;
    const strideBytes = this.fieldStride * FLOAT_BYTES;
    const thermal = this.thermalMode === 'reactive-v1';
    const copiedFields = 4 + (thermal ? THERMAL_CHANNELS.length : 0);
    const metaOffsetBytes = strideBytes * copiedFields;
    const copyBytes = metaOffsetBytes + this.metaBytes;
    const staging = this.device.createBuffer({ label: 'Liquid explicit diagnostic readback',
      size: copyBytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    try {
      const encoder = this.device.createCommandEncoder({ label: 'Liquid explicit diagnostic copy' });
      for (const [index, field] of (['W0', 'F0', 'U0', 'V0'] as const).entries()) {
        encoder.copyBufferToBuffer(this.slab, LIQUID_FIELDS.indexOf(field) * strideBytes,
          staging, index * strideBytes, strideBytes);
      }
      if (thermal) for (const [index, field] of THERMAL_CHANNELS.entries()) {
        encoder.copyBufferToBuffer(this.slab,
          (LIQUID_FIELDS.length + THERMAL_FIELDS.indexOf(field)) * strideBytes,
          staging, (4 + index) * strideBytes, strideBytes);
      }
      encoder.copyBufferToBuffer(this.meta, 0, staging, metaOffsetBytes, this.metaBytes);
      this.device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const mapped = staging.getMappedRange();
      const floats = new Float32Array(mapped.slice(0, metaOffsetBytes));
      const meta = new Uint32Array(mapped.slice(metaOffsetBytes));
      const field = (index: number, length: number): Float32Array =>
        floats.slice(index * this.fieldStride, index * this.fieldStride + length);
      const alphaW = field(0, nx * ny), alphaF = field(1, nx * ny);
      const u = field(2, (nx + 1) * ny), v = field(3, nx * (ny + 1));
      const getFloat = (key: keyof typeof LIQUID_META): number => bitsFloat(meta[LIQUID_META[key]]);
      const presentWater = alphaW.reduce((sum, fraction) => sum + fraction, 0) * width / nx * height / ny * depth;
      const presentFuel = alphaF.reduce((sum, fraction) => sum + fraction, 0) * width / nx * height / ny * depth;
      const initialWater = getFloat('initialWater'), initialFuel = getFloat('initialFuel');
      const acceptedWater = getFloat('acceptedWater'), acceptedFuel = getFloat('acceptedFuel');
      const outWater = getFloat('outWater'), outFuel = getFloat('outFuel');
      const thermalIndex = (key: string): number => LIQUID_META_BYTES / FLOAT_BYTES + THERMAL_META[key];
      const thermalFloat = (key: string): number => bitsFloat(meta[thermalIndex(key)]);
      const evaporatedWaterM3 = thermal ? thermalFloat('evaporatedWater') / 1000 : 0;
      const evaporatedFuelM3 = thermal ? thermalFloat('evaporatedFuel') / 750 : 0;
      let thermalSnapshot: LiquidThermalSnapshot | null = null;
      if (thermal) {
        const ledger: Record<string, number> = {};
        for (const key of Object.keys(THERMAL_META)) {
          if (['massResidual', 'energyResidual', 'maxTemperature', 'maxGasRatio',
            'maxVapourRatio', 'gasLimiterActivations', 'failureStage', 'failureReason',
            'failureCell', 'failureValue', 'failureLimit', 'failureAlpha1', 'failureAlpha2',
            'failureEnergy1', 'failureEnergy2', 'failureFluxL', 'failureFluxR',
            'failureFluxB', 'failureFluxT', 'failureEnergyFluxL', 'failureEnergyFluxR',
            'failureEnergyFluxB', 'failureEnergyFluxT'].includes(key)) continue;
          ledger[key] = thermalFloat(key);
        }
        thermalSnapshot = {
          mode: 'reactive-v1',
          fields: {
            waterEnergyJ: field(4, nx * ny), fuelEnergyJ: field(5, nx * ny),
            fuelVapourKg: field(6, nx * ny), oxygenKg: field(7, nx * ny),
            productsKg: field(8, nx * ny), steamKg: field(9, nx * ny),
            inertKg: field(10, nx * ny), gasEnergyJ: field(11, nx * ny),
          },
          ledger,
          diagnostics: {
            massResidualKg: thermalFloat('massResidual'),
            energyResidualJ: thermalFloat('energyResidual'),
            maxTemperatureK: thermalFloat('maxTemperature'),
            maxGasRatio: thermalFloat('maxGasRatio'),
            maxVapourRatio: thermalFloat('maxVapourRatio'),
            gasLimiterActivations: meta[thermalIndex('gasLimiterActivations')],
            failureStage: meta[thermalIndex('failureStage')],
            failureReason: meta[thermalIndex('failureReason')],
            failureCell: meta[thermalIndex('failureCell')],
            failureValue: thermalFloat('failureValue'),
            failureLimit: thermalFloat('failureLimit'),
            failureAlpha1: thermalFloat('failureAlpha1'),
            failureAlpha2: thermalFloat('failureAlpha2'),
            failureEnergy1: thermalFloat('failureEnergy1'),
            failureEnergy2: thermalFloat('failureEnergy2'),
            failureFluxL: thermalFloat('failureFluxL'),
            failureFluxR: thermalFloat('failureFluxR'),
            failureFluxB: thermalFloat('failureFluxB'),
            failureFluxT: thermalFloat('failureFluxT'),
            failureEnergyFluxL: thermalFloat('failureEnergyFluxL'),
            failureEnergyFluxR: thermalFloat('failureEnergyFluxR'),
            failureEnergyFluxB: thermalFloat('failureEnergyFluxB'),
            failureEnergyFluxT: thermalFloat('failureEnergyFluxT'),
          },
        };
      }
      return {
        velocityAdvection: this.velocityAdvection,
        width: nx, height: ny, dx: width / nx, dy: height / ny, depth,
        time: getFloat('time'), steps: meta[LIQUID_META.steps],
        alphaW, alphaF, u, v, solid: new Uint8Array(this.solidSeed),
        ledger: {
          initialWaterM3: initialWater, initialFuelM3: initialFuel,
          requestedWaterM3: getFloat('requestedWater'), requestedFuelM3: getFloat('requestedFuel'),
          acceptedWaterM3: acceptedWater, acceptedFuelM3: acceptedFuel,
          rejectedWaterM3: getFloat('rejectedWater'), rejectedFuelM3: getFloat('rejectedFuel'),
          outWaterM3: outWater, outFuelM3: outFuel,
          evaporatedWaterM3, evaporatedFuelM3,
          presentWaterM3: presentWater, presentFuelM3: presentFuel,
          residualWaterM3: presentWater + outWater + evaporatedWaterM3 - initialWater - acceptedWater,
          residualFuelM3: presentFuel + outFuel + evaporatedFuelM3 - initialFuel - acceptedFuel,
          displacedAirKg: (acceptedWater + acceptedFuel) * 1.2,
        },
        diagnostics: {
          flag: meta[LIQUID_META.flag], halt: meta[LIQUID_META.halt] !== 0,
          effectiveDt: getFloat('lastAttemptDt'), maxRate: getFloat('maxRate'),
          maxCfl: getFloat('maxCfl'), maxDivergenceDt: getFloat('maxDivergenceDt'),
          maximumFractionViolation: getFloat('fractionViolation'),
          pressureResidual2: getFloat('pressureResidual2'),
          pressureInitialResidual2: getFloat('initialResidual2'),
          pressureIterations: meta[LIQUID_META.iterations],
          pressureFailure: meta[LIQUID_META.pressureFailure],
          correctedFaces: meta[LIQUID_META.correctedFaces],
          limitedFaces: meta[LIQUID_META.limitedFaces],
          fluxRepairAttempts: meta[LIQUID_META.fluxRepairAttempts],
          fluxRepairIterations: meta[LIQUID_META.fluxRepairIterations],
          fluxRepairLimitedFaces: meta[LIQUID_META.fluxRepairLimitedFaces],
          fluxRepairFailure: meta[LIQUID_META.fluxRepairFailure],
        },
        capabilities: {
          maxComputeWorkgroupSizeX: this.device.limits.maxComputeWorkgroupSizeX,
          maxComputeWorkgroupSizeY: this.device.limits.maxComputeWorkgroupSizeY,
          maxComputeInvocationsPerWorkgroup: this.device.limits.maxComputeInvocationsPerWorkgroup,
          maxComputeWorkgroupStorageSize: this.device.limits.maxComputeWorkgroupStorageSize,
          allocatedBytes: this.allocatedBytes,
          pressureLanes: this.pressureLanes,
        },
        thermal: thermalSnapshot,
      };
    } finally {
      staging.unmap();
      staging.destroy();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.visualRenderer.dispose();
    this.commandBuffer.destroy();
    this.meta.destroy();
    this.slab.destroy();
  }

  private ensureAlive(): void {
    if (this.disposed) throw new Error('Solveur liquide déjà détruit.');
  }
}

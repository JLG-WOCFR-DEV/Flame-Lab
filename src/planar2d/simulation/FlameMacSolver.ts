import initializeMacShader from '../shaders/generated/initialize_mac.wgsl?raw';
import initializeAuxShader from '../shaders/generated/initialize_aux.wgsl?raw';
import injectMacShader from '../shaders/generated/inject_mac.wgsl?raw';
import advectFaceShader from '../shaders/generated/advect_face.wgsl?raw';
import correctFaceShader from '../shaders/generated/correct_face.wgsl?raw';
import advectScalarsShader from '../shaders/generated/advect_scalars_bfecc.wgsl?raw';
import correctScalarsShader from '../shaders/generated/correct_scalars_bfecc.wgsl?raw';
import curlMacShader from '../shaders/generated/curl_mac.wgsl?raw';
import applyForcesMacShader from '../shaders/generated/apply_forces_mac.wgsl?raw';
import divergenceMacShader from '../shaders/generated/divergence_mac.wgsl?raw';
import projectMacShader from '../shaders/generated/project_mac.wgsl?raw';
import reactObstacleShader from '../shaders/generated/react_obstacle.wgsl?raw';
import composeMacShader from '../shaders/generated/compose_mac.wgsl?raw';
import {
  createCheckedComputePipeline,
  type CheckedComputePipeline,
} from '../gpu/createComputePipeline';
import {
  DEBUG_VIEW_INDEX,
  OBSTACLE_MODE_INDEX,
  type FlameControls,
} from '../types';
import type { PlanarGpuTimestampSampler } from '../diagnostics/planarGpuTimestampSampler';
import { GpuCflController } from './GpuCflController';
import { GpuMultigridPressureSolver } from './GpuMultigridPressureSolver';
import {
  createTexturePair,
  createTextureResource,
  destroyTexturePair,
  nearestSamplerLayoutEntry,
  PLANAR_UNIFORM_BUFFER_SIZE,
  PLANAR_UNIFORM_SLOT_COUNT,
  PLANAR_UNIFORM_SLOT_STRIDE,
  planarUniformBindResource,
  planarUniformSlotOffset,
  sampledTextureLayoutEntry,
  storageTextureLayoutEntry,
  uniformLayoutEntry,
  workgroupCount,
  type Pair,
  type TexturePair,
  type TextureResource,
} from './gpuTextures';
import { sanitizePlanarObstacleFields } from './planarObstacle';

const PARAMETER_FLOAT_COUNT = 48;
const PARAMETER_BUFFER_SIZE =
  PARAMETER_FLOAT_COUNT * Float32Array.BYTES_PER_ELEMENT;
if (PARAMETER_BUFFER_SIZE > PLANAR_UNIFORM_SLOT_STRIDE) {
  throw new Error(
    `SimulationParams (${PARAMETER_BUFFER_SIZE} o) dépasse le stride d’anneau ${PLANAR_UNIFORM_SLOT_STRIDE} o.`,
  );
}
type LinearRgb = readonly [number, number, number];
const PASS_BUFFER_SIZE = 4 * Float32Array.BYTES_PER_ELEMENT;

interface MacResources {
  u: TexturePair;
  v: TexturePair;
  scalars: TexturePair;
  uForward: TextureResource;
  uBackward: TextureResource;
  vForward: TextureResource;
  vBackward: TextureResource;
  scalarForward: TextureResource;
  scalarBackward: TextureResource;
  divergence: TextureResource;
  curl: TextureResource;
  output: TextureResource;
}

interface SolverPipelines {
  initializeMac: CheckedComputePipeline;
  initializeAux: CheckedComputePipeline;
  injectMac: CheckedComputePipeline;
  advectFace: CheckedComputePipeline;
  correctFace: CheckedComputePipeline;
  advectScalars: CheckedComputePipeline;
  correctScalars: CheckedComputePipeline;
  curlMac: CheckedComputePipeline;
  applyForcesMac: CheckedComputePipeline;
  divergenceMac: CheckedComputePipeline;
  projectMac: CheckedComputePipeline;
  reactObstacle: CheckedComputePipeline;
  composeMac: CheckedComputePipeline;
}

interface AdvectionBindGroups {
  uForward: Pair<GPUBindGroup>;
  uBackward: Pair<GPUBindGroup>;
  uCorrect: Pair<GPUBindGroup>;
  vForward: Pair<GPUBindGroup>;
  vBackward: Pair<GPUBindGroup>;
  vCorrect: Pair<GPUBindGroup>;
  scalarForward: GPUBindGroup[];
  scalarBackward: GPUBindGroup[];
  scalarCorrect: GPUBindGroup[];
}

interface SolverBindGroups {
  initializeMac: Pair<GPUBindGroup>;
  initializeAux: GPUBindGroup;
  inject: GPUBindGroup[];
  advection: AdvectionBindGroups;
  curl: Pair<GPUBindGroup>;
  forces: GPUBindGroup[];
  divergence: Pair<GPUBindGroup>;
  project: GPUBindGroup[];
  react: Pair<GPUBindGroup>;
  compose: GPUBindGroup[];
}

interface PassBuffers {
  uForward: GPUBuffer;
  uBackward: GPUBuffer;
  vForward: GPUBuffer;
  vBackward: GPUBuffer;
}

function clampNumber(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

function createResources(
  device: GPUDevice,
  width: number,
  height: number,
): MacResources {
  return {
    u: createTexturePair(
      device,
      'flame/mac/u',
      width + 1,
      height,
      'r32float',
    ),
    v: createTexturePair(
      device,
      'flame/mac/v',
      width,
      height + 1,
      'r32float',
    ),
    scalars: createTexturePair(
      device,
      'flame/mac/scalars',
      width,
      height,
      'rgba16float',
    ),
    uForward: createTextureResource(
      device,
      'flame/bfecc/u-forward',
      width + 1,
      height,
      'r32float',
    ),
    uBackward: createTextureResource(
      device,
      'flame/bfecc/u-backward',
      width + 1,
      height,
      'r32float',
    ),
    vForward: createTextureResource(
      device,
      'flame/bfecc/v-forward',
      width,
      height + 1,
      'r32float',
    ),
    vBackward: createTextureResource(
      device,
      'flame/bfecc/v-backward',
      width,
      height + 1,
      'r32float',
    ),
    scalarForward: createTextureResource(
      device,
      'flame/bfecc/scalars-forward',
      width,
      height,
      'rgba16float',
    ),
    scalarBackward: createTextureResource(
      device,
      'flame/bfecc/scalars-backward',
      width,
      height,
      'rgba16float',
    ),
    divergence: createTextureResource(
      device,
      'flame/mac/divergence',
      width,
      height,
      'r32float',
    ),
    curl: createTextureResource(
      device,
      'flame/mac/curl',
      width,
      height,
      'r32float',
    ),
    output: createTextureResource(
      device,
      'flame/output-hdr',
      width,
      height,
      'rgba16float',
      GPUTextureUsage.COPY_SRC,
    ),
  };
}

function destroyResources(resources: MacResources): void {
  destroyTexturePair(resources.u);
  destroyTexturePair(resources.v);
  destroyTexturePair(resources.scalars);
  resources.uForward.texture.destroy();
  resources.uBackward.texture.destroy();
  resources.vForward.texture.destroy();
  resources.vBackward.texture.destroy();
  resources.scalarForward.texture.destroy();
  resources.scalarBackward.texture.destroy();
  resources.divergence.texture.destroy();
  resources.curl.texture.destroy();
  resources.output.texture.destroy();
}

function createPassBuffer(
  device: GPUDevice,
  label: string,
  direction: number,
  axis: number,
): GPUBuffer {
  const buffer = device.createBuffer({
    label,
    size: PASS_BUFFER_SIZE,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(
    buffer,
    0,
    new Float32Array([direction, axis, 0, 0]),
  );
  return buffer;
}

export class FlameMacSolver {
  readonly outputTexture: GPUTexture;
  readonly width: number;
  readonly height: number;
  readonly pressureLevelCount: number;
  readonly cflReductionLevelCount: number;

  private readonly parameterBuffer: GPUBuffer;
  private readonly parameterData = new Float32Array(PARAMETER_FLOAT_COUNT);
  private readonly passBuffers: PassBuffers;
  private readonly resources: MacResources;
  private readonly pipelines: SolverPipelines;
  private readonly pressureSolver: GpuMultigridPressureSolver;
  private readonly cflController: GpuCflController;
  private readonly bindGroups: SolverBindGroups;

  private velocityIndex = 0;
  private scalarIndex = 0;
  private parameterSlot = 0;
  private nextParameterSlot = 0;
  showGrid = false;
  viewRoi = { centerU: 0.5, centerV: 0.5, scale: 1 };
  private obstacleKey = '';
  private disposed = false;

  private constructor(options: {
    device: GPUDevice;
    width: number;
    height: number;
    parameterBuffer: GPUBuffer;
    passBuffers: PassBuffers;
    resources: MacResources;
    pipelines: SolverPipelines;
    pressureSolver: GpuMultigridPressureSolver;
    cflController: GpuCflController;
  }) {
    this.device = options.device;
    this.width = options.width;
    this.height = options.height;
    this.parameterBuffer = options.parameterBuffer;
    this.passBuffers = options.passBuffers;
    this.resources = options.resources;
    this.pipelines = options.pipelines;
    this.pressureSolver = options.pressureSolver;
    this.cflController = options.cflController;
    this.outputTexture = options.resources.output.texture;
    this.pressureLevelCount = options.pressureSolver.levelCount;
    this.cflReductionLevelCount = options.cflController.levelCount;
    this.bindGroups = this.createBindGroups();
  }

  private readonly device: GPUDevice;

  static async create(
    device: GPUDevice,
    width: number,
    height: number,
    initialControls: FlameControls,
    initialBackground: LinearRgb,
  ): Promise<FlameMacSolver> {
    if (!Number.isInteger(width) || !Number.isInteger(height)) {
      throw new Error('La résolution de simulation doit être entière.');
    }
    if (width < 64 || height < 64) {
      throw new Error('La grille MAC doit être au moins 64 × 64.');
    }
    if (
      width + 1 > device.limits.maxTextureDimension2D ||
      height + 1 > device.limits.maxTextureDimension2D
    ) {
      throw new Error(
        `Résolution ${width} × ${height} supérieure à maxTextureDimension2D=${device.limits.maxTextureDimension2D}.`,
      );
    }

    const resources = createResources(device, width, height);
    const parameterBuffer = device.createBuffer({
      label: 'flame/simulation-parameters-v03',
      size: PLANAR_UNIFORM_BUFFER_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const passBuffers: PassBuffers = {
      uForward: createPassBuffer(device, 'flame/pass/u-forward', 1, 0),
      uBackward: createPassBuffer(device, 'flame/pass/u-backward', -1, 0),
      vForward: createPassBuffer(device, 'flame/pass/v-forward', 1, 1),
      vBackward: createPassBuffer(device, 'flame/pass/v-backward', -1, 1),
    };
    let pressureSolver: GpuMultigridPressureSolver | undefined;
    let cflController: GpuCflController | undefined;

    try {
      const pipelines = await FlameMacSolver.createPipelines(device);
      pressureSolver = await GpuMultigridPressureSolver.create({
        device,
        parameterBuffer,
        width,
        height,
        divergenceView: resources.divergence.view,
      });
      cflController = await GpuCflController.create({
        device,
        parameterBuffer,
        width,
        height,
        velocityUViews: resources.u.views,
        velocityVViews: resources.v.views,
        sdfView: pressureSolver.baseSdfView,
      });
      const solver = new FlameMacSolver({
        device,
        width,
        height,
        parameterBuffer,
        passBuffers,
        resources,
        pipelines,
        pressureSolver,
        cflController,
      });
      solver.reset(initialControls, initialBackground);
      return solver;
    } catch (error) {
      cflController?.dispose();
      pressureSolver?.dispose();
      parameterBuffer.destroy();
      for (const buffer of Object.values(passBuffers)) buffer.destroy();
      destroyResources(resources);
      throw error;
    }
  }

  reset(controls: FlameControls, backgroundColor: LinearRgb): void {
    this.assertAlive();
    this.velocityIndex = 0;
    this.scalarIndex = 0;
    this.writeParameters(0, 0, controls, backgroundColor);
    this.obstacleKey = this.makeObstacleKey(controls);
    const encoder = this.device.createCommandEncoder({ label: 'flame/reset-v03' });
    const pass = encoder.beginComputePass({ label: 'flame/reset-v03' });
    let dispatches = 0;
    for (let index = 0; index < 2; index += 1) {
      this.dispatch(
        pass,
        `initialize-mac/${index}`,
        this.pipelines.initializeMac.pipeline,
        this.bindGroups.initializeMac[index],
        this.width + 1,
        this.height + 1,
      );
      dispatches += 1;
    }
    this.dispatch(
      pass,
      'initialize-aux',
      this.pipelines.initializeAux.pipeline,
      this.bindGroups.initializeAux,
      this.width,
      this.height,
    );
    dispatches += 1;
    dispatches += this.pressureSolver.encodeObstacles(pass, this.uniformDynamicOffset());
    dispatches += this.pressureSolver.encodeClearAll(pass, this.uniformDynamicOffset());
    dispatches += this.cflController.encode(pass, this.velocityIndex, this.uniformDynamicOffset());
    this.encodeCompose(pass);
    dispatches += 1;
    pass.end();
    this.device.queue.submit([encoder.finish()]);
    void dispatches;
  }

  /**
   * Encode one MAC sub-step into an open compute pass. Writes this sub-step's
   * uniforms into the next ring slot so several sub-steps can share one submit.
   */
  encodeStep(
    pass: GPUComputePassEncoder,
    deltaSeconds: number,
    elapsedSeconds: number,
    controls: FlameControls,
    backgroundColor: LinearRgb,
    compose = true,
  ): number {
    this.assertAlive();
    const requestedDt = clampNumber(deltaSeconds, 1 / 480, 1 / 24);
    this.writeParameters(requestedDt, elapsedSeconds, controls, backgroundColor);
    let dispatches = this.encodeObstacleUpdateIfNeeded(pass, controls);

    this.dispatch(
      pass,
      'inject-mac',
      this.pipelines.injectMac.pipeline,
      this.bindGroups.inject[this.velocityIndex * 2 + this.scalarIndex],
      this.width + 1,
      this.height + 1,
    );
    this.velocityIndex = 1 - this.velocityIndex;
    this.scalarIndex = 1 - this.scalarIndex;
    dispatches += 1;

    dispatches += this.cflController.encode(
      pass,
      this.velocityIndex,
      this.uniformDynamicOffset(),
    );

    this.dispatch(
      pass,
      'bfecc/u-forward',
      this.pipelines.advectFace.pipeline,
      this.bindGroups.advection.uForward[this.velocityIndex],
      this.width + 1,
      this.height,
    );
    this.dispatch(
      pass,
      'bfecc/u-backward',
      this.pipelines.advectFace.pipeline,
      this.bindGroups.advection.uBackward[this.velocityIndex],
      this.width + 1,
      this.height,
    );
    this.dispatch(
      pass,
      'bfecc/u-correct',
      this.pipelines.correctFace.pipeline,
      this.bindGroups.advection.uCorrect[this.velocityIndex],
      this.width + 1,
      this.height,
    );
    this.dispatch(
      pass,
      'bfecc/v-forward',
      this.pipelines.advectFace.pipeline,
      this.bindGroups.advection.vForward[this.velocityIndex],
      this.width,
      this.height + 1,
    );
    this.dispatch(
      pass,
      'bfecc/v-backward',
      this.pipelines.advectFace.pipeline,
      this.bindGroups.advection.vBackward[this.velocityIndex],
      this.width,
      this.height + 1,
    );
    this.dispatch(
      pass,
      'bfecc/v-correct',
      this.pipelines.correctFace.pipeline,
      this.bindGroups.advection.vCorrect[this.velocityIndex],
      this.width,
      this.height + 1,
    );
    this.velocityIndex = 1 - this.velocityIndex;
    dispatches += 6;

    this.dispatch(
      pass,
      'curl-mac',
      this.pipelines.curlMac.pipeline,
      this.bindGroups.curl[this.velocityIndex],
      this.width,
      this.height,
    );
    dispatches += 1;

    this.dispatch(
      pass,
      'forces-mac',
      this.pipelines.applyForcesMac.pipeline,
      this.bindGroups.forces[this.velocityIndex * 2 + this.scalarIndex],
      this.width + 1,
      this.height + 1,
    );
    this.velocityIndex = 1 - this.velocityIndex;
    dispatches += 1;

    this.dispatch(
      pass,
      'divergence-mac',
      this.pipelines.divergenceMac.pipeline,
      this.bindGroups.divergence[this.velocityIndex],
      this.width,
      this.height,
    );
    dispatches += 1;

    dispatches += this.pressureSolver.encodeSolve(
      pass,
      controls,
      this.uniformDynamicOffset(),
    );
    const pressureIndex = this.pressureSolver.basePressureIndex;

    this.dispatch(
      pass,
      'project-mac',
      this.pipelines.projectMac.pipeline,
      this.bindGroups.project[this.velocityIndex * 2 + pressureIndex],
      this.width + 1,
      this.height + 1,
    );
    this.velocityIndex = 1 - this.velocityIndex;
    dispatches += 1;

    const scalarVelocityIndex =
      this.scalarIndex * 2 + this.velocityIndex;
    this.dispatch(
      pass,
      'bfecc/scalars-forward',
      this.pipelines.advectScalars.pipeline,
      this.bindGroups.advection.scalarForward[scalarVelocityIndex],
      this.width,
      this.height,
    );
    this.dispatch(
      pass,
      'bfecc/scalars-backward',
      this.pipelines.advectScalars.pipeline,
      this.bindGroups.advection.scalarBackward[scalarVelocityIndex],
      this.width,
      this.height,
    );
    this.dispatch(
      pass,
      'bfecc/scalars-correct',
      this.pipelines.correctScalars.pipeline,
      this.bindGroups.advection.scalarCorrect[scalarVelocityIndex],
      this.width,
      this.height,
    );
    this.scalarIndex = 1 - this.scalarIndex;
    dispatches += 3;

    this.dispatch(
      pass,
      'reaction-obstacle',
      this.pipelines.reactObstacle.pipeline,
      this.bindGroups.react[this.scalarIndex],
      this.width,
      this.height,
    );
    this.scalarIndex = 1 - this.scalarIndex;
    dispatches += 1;

    // Only the last sub-step of a frame is displayed.
    if (!compose) return dispatches;
    this.encodeCompose(pass);
    dispatches += 1;
    return dispatches;
  }

  /** One sub-step, one submit. Rollback of `runFrame`. */
  step(
    deltaSeconds: number,
    elapsedSeconds: number,
    controls: FlameControls,
    backgroundColor: LinearRgb,
    gpuTimestampSampler?: PlanarGpuTimestampSampler,
  ): number {
    const encoder = this.device.createCommandEncoder({ label: 'flame/step-v03' });
    const timestampStart = gpuTimestampSampler?.beginSubmission(encoder) ?? null;
    const pass = encoder.beginComputePass({ label: 'flame/step-v03' });
    const dispatches = this.encodeStep(
      pass,
      deltaSeconds,
      elapsedSeconds,
      controls,
      backgroundColor,
    );
    pass.end();
    gpuTimestampSampler?.endSubmission(encoder, timestampStart);
    this.device.queue.submit([encoder.finish()]);
    return dispatches;
  }

  /**
   * Encode MAC sub-steps and submit once per ring wrap (4 slots).
   * Typical frames (≤3 sous-pas) therefore use a single queue.submit.
   */
  runFrame(
    substepCount: number,
    deltaSeconds: number,
    firstElapsedSeconds: number,
    controls: FlameControls,
    backgroundColor: LinearRgb,
    gpuTimestampSampler?: PlanarGpuTimestampSampler,
  ): { dispatches: number; submissions: number } {
    this.assertAlive();
    const requested = Math.max(1, Math.floor(substepCount));
    let dispatches = 0;
    let submissions = 0;
    let elapsed = firstElapsedSeconds;
    let remaining = requested;
    while (remaining > 0) {
      const batch = Math.min(PLANAR_UNIFORM_SLOT_COUNT, remaining);
      const encoder = this.device.createCommandEncoder({ label: 'flame/frame-v1' });
      const timestampStart = gpuTimestampSampler?.beginSubmission(encoder) ?? null;
      const pass = encoder.beginComputePass({ label: 'flame/frame-v1' });
      for (let index = 0; index < batch; index += 1) {
        dispatches += this.encodeStep(
          pass,
          deltaSeconds,
          elapsed,
          controls,
          backgroundColor,
          index + 1 === remaining,
        );
        elapsed += deltaSeconds;
      }
      pass.end();
      gpuTimestampSampler?.endSubmission(encoder, timestampStart);
      this.device.queue.submit([encoder.finish()]);
      submissions += 1;
      remaining -= batch;
    }
    return { dispatches, submissions };
  }

  compose(
    controls: FlameControls,
    elapsedSeconds: number,
    backgroundColor: LinearRgb,
    gpuTimestampSampler?: PlanarGpuTimestampSampler,
  ): number {
    this.assertAlive();
    this.writeParameters(0, elapsedSeconds, controls, backgroundColor);
    const encoder = this.device.createCommandEncoder({
      label: 'flame/compose-only-v03',
    });
    const timestampStart = gpuTimestampSampler?.beginSubmission(encoder) ?? null;
    const pass = encoder.beginComputePass({ label: 'flame/compose-only-v03' });
    const dispatches = this.encodeObstacleUpdateIfNeeded(pass, controls) + 1;
    this.encodeCompose(pass);
    pass.end();
    gpuTimestampSampler?.endSubmission(encoder, timestampStart);
    this.device.queue.submit([encoder.finish()]);
    return dispatches;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cflController.dispose();
    this.pressureSolver.dispose();
    this.parameterBuffer.destroy();
    for (const buffer of Object.values(this.passBuffers)) buffer.destroy();
    destroyResources(this.resources);
  }

  private static async createPipelines(
    device: GPUDevice,
  ): Promise<SolverPipelines> {
    const uniform = uniformLayoutEntry(0, { dynamicOffset: true });
    const passUniform = uniformLayoutEntry(1);
    return {
      initializeMac: await createCheckedComputePipeline({
        device,
        label: 'flame/initialize-mac',
        source: initializeMacShader,
        entries: [
          uniform,
          storageTextureLayoutEntry(1, 'r32float'),
          storageTextureLayoutEntry(2, 'r32float'),
          storageTextureLayoutEntry(3, 'rgba16float'),
        ],
      }),
      initializeAux: await createCheckedComputePipeline({
        device,
        label: 'flame/initialize-aux',
        source: initializeAuxShader,
        entries: [
          uniform,
          storageTextureLayoutEntry(1, 'r32float'),
          storageTextureLayoutEntry(2, 'r32float'),
          storageTextureLayoutEntry(3, 'rgba16float'),
        ],
      }),
      injectMac: await createCheckedComputePipeline({
        device,
        label: 'flame/inject-mac',
        source: injectMacShader,
        entries: [
          uniform,
          sampledTextureLayoutEntry(1, 'unfilterable-float'),
          sampledTextureLayoutEntry(2, 'unfilterable-float'),
          sampledTextureLayoutEntry(3),
          sampledTextureLayoutEntry(4, 'unfilterable-float'),
          storageTextureLayoutEntry(5, 'r32float'),
          storageTextureLayoutEntry(6, 'r32float'),
          storageTextureLayoutEntry(7, 'rgba16float'),
        ],
      }),
      advectFace: await createCheckedComputePipeline({
        device,
        label: 'flame/advect-face-bfecc',
        source: advectFaceShader,
        entries: [
          uniform,
          passUniform,
          sampledTextureLayoutEntry(2, 'unfilterable-float'),
          sampledTextureLayoutEntry(3, 'unfilterable-float'),
          sampledTextureLayoutEntry(4, 'unfilterable-float'),
          sampledTextureLayoutEntry(5, 'unfilterable-float'),
          sampledTextureLayoutEntry(6, 'unfilterable-float'),
          storageTextureLayoutEntry(7, 'r32float'),
          nearestSamplerLayoutEntry(8),
        ],
      }),
      correctFace: await createCheckedComputePipeline({
        device,
        label: 'flame/correct-face-bfecc',
        source: correctFaceShader,
        entries: [
          uniform,
          passUniform,
          sampledTextureLayoutEntry(2, 'unfilterable-float'),
          sampledTextureLayoutEntry(3, 'unfilterable-float'),
          sampledTextureLayoutEntry(4, 'unfilterable-float'),
          sampledTextureLayoutEntry(5, 'unfilterable-float'),
          sampledTextureLayoutEntry(6, 'unfilterable-float'),
          sampledTextureLayoutEntry(7, 'unfilterable-float'),
          storageTextureLayoutEntry(8, 'r32float'),
          nearestSamplerLayoutEntry(9),
        ],
      }),
      advectScalars: await createCheckedComputePipeline({
        device,
        label: 'flame/advect-scalars-bfecc',
        source: advectScalarsShader,
        entries: [
          uniform,
          passUniform,
          sampledTextureLayoutEntry(2),
          sampledTextureLayoutEntry(3, 'unfilterable-float'),
          sampledTextureLayoutEntry(4, 'unfilterable-float'),
          sampledTextureLayoutEntry(5, 'unfilterable-float'),
          sampledTextureLayoutEntry(6, 'unfilterable-float'),
          storageTextureLayoutEntry(7, 'rgba16float'),
        ],
      }),
      correctScalars: await createCheckedComputePipeline({
        device,
        label: 'flame/correct-scalars-bfecc',
        source: correctScalarsShader,
        entries: [
          uniform,
          sampledTextureLayoutEntry(1),
          sampledTextureLayoutEntry(2),
          sampledTextureLayoutEntry(3, 'unfilterable-float'),
          sampledTextureLayoutEntry(4, 'unfilterable-float'),
          sampledTextureLayoutEntry(5, 'unfilterable-float'),
          sampledTextureLayoutEntry(6, 'unfilterable-float'),
          storageTextureLayoutEntry(7, 'rgba16float'),
        ],
      }),
      curlMac: await createCheckedComputePipeline({
        device,
        label: 'flame/curl-mac',
        source: curlMacShader,
        entries: [
          uniform,
          sampledTextureLayoutEntry(1, 'unfilterable-float'),
          sampledTextureLayoutEntry(2, 'unfilterable-float'),
          sampledTextureLayoutEntry(3, 'unfilterable-float'),
          storageTextureLayoutEntry(4, 'r32float'),
        ],
      }),
      applyForcesMac: await createCheckedComputePipeline({
        device,
        label: 'flame/apply-forces-mac',
        source: applyForcesMacShader,
        entries: [
          uniform,
          sampledTextureLayoutEntry(1, 'unfilterable-float'),
          sampledTextureLayoutEntry(2, 'unfilterable-float'),
          sampledTextureLayoutEntry(3),
          sampledTextureLayoutEntry(4, 'unfilterable-float'),
          sampledTextureLayoutEntry(5, 'unfilterable-float'),
          sampledTextureLayoutEntry(6, 'unfilterable-float'),
          storageTextureLayoutEntry(7, 'r32float'),
          storageTextureLayoutEntry(8, 'r32float'),
        ],
      }),
      divergenceMac: await createCheckedComputePipeline({
        device,
        label: 'flame/divergence-mac',
        source: divergenceMacShader,
        entries: [
          uniform,
          sampledTextureLayoutEntry(1, 'unfilterable-float'),
          sampledTextureLayoutEntry(2, 'unfilterable-float'),
          sampledTextureLayoutEntry(3, 'unfilterable-float'),
          storageTextureLayoutEntry(4, 'r32float'),
        ],
      }),
      projectMac: await createCheckedComputePipeline({
        device,
        label: 'flame/project-mac',
        source: projectMacShader,
        entries: [
          uniform,
          sampledTextureLayoutEntry(1, 'unfilterable-float'),
          sampledTextureLayoutEntry(2, 'unfilterable-float'),
          sampledTextureLayoutEntry(3, 'unfilterable-float'),
          sampledTextureLayoutEntry(4, 'unfilterable-float'),
          storageTextureLayoutEntry(5, 'r32float'),
          storageTextureLayoutEntry(6, 'r32float'),
        ],
      }),
      reactObstacle: await createCheckedComputePipeline({
        device,
        label: 'flame/react-obstacle',
        source: reactObstacleShader,
        entries: [
          uniform,
          sampledTextureLayoutEntry(1),
          sampledTextureLayoutEntry(2, 'unfilterable-float'),
          sampledTextureLayoutEntry(3, 'unfilterable-float'),
          storageTextureLayoutEntry(4, 'rgba16float'),
        ],
      }),
      composeMac: await createCheckedComputePipeline({
        device,
        label: 'flame/compose-mac',
        source: composeMacShader,
        entries: [
          uniform,
          sampledTextureLayoutEntry(1),
          sampledTextureLayoutEntry(2, 'unfilterable-float'),
          sampledTextureLayoutEntry(3, 'unfilterable-float'),
          sampledTextureLayoutEntry(4, 'unfilterable-float'),
          sampledTextureLayoutEntry(5, 'unfilterable-float'),
          sampledTextureLayoutEntry(6, 'unfilterable-float'),
          sampledTextureLayoutEntry(7, 'unfilterable-float'),
          storageTextureLayoutEntry(8, 'rgba16float'),
        ],
      }),
    };
  }

  private createBindGroups(): SolverBindGroups {
    const uniformResource: GPUBindGroupEntry = {
      binding: 0,
      resource: planarUniformBindResource(this.parameterBuffer),
    };
    const make = (
      pipeline: CheckedComputePipeline,
      label: string,
      entries: GPUBindGroupEntry[],
    ) =>
      this.device.createBindGroup({
        label,
        layout: pipeline.bindGroupLayout,
        entries: [uniformResource, ...entries],
      });

    const initializeMac = [0, 1].map((index) =>
      make(this.pipelines.initializeMac, `flame/initialize-mac/${index}`, [
        { binding: 1, resource: this.resources.u.views[index] },
        { binding: 2, resource: this.resources.v.views[index] },
        { binding: 3, resource: this.resources.scalars.views[index] },
      ]),
    ) as Pair<GPUBindGroup>;
    const initializeAux = make(
      this.pipelines.initializeAux,
      'flame/initialize-aux',
      [
        { binding: 1, resource: this.resources.divergence.view },
        { binding: 2, resource: this.resources.curl.view },
        { binding: 3, resource: this.resources.output.view },
      ],
    );

    const inject: GPUBindGroup[] = [];
    const forces: GPUBindGroup[] = [];
    const scalarForward: GPUBindGroup[] = [];
    const scalarBackward: GPUBindGroup[] = [];
    const scalarCorrect: GPUBindGroup[] = [];
    const compose: GPUBindGroup[] = [];
    const sdfView = this.pressureSolver.baseSdfView;
    const cflView = this.cflController.maximumView;

    for (let velocityIndex = 0; velocityIndex < 2; velocityIndex += 1) {
      for (let scalarIndex = 0; scalarIndex < 2; scalarIndex += 1) {
        inject.push(
          make(
            this.pipelines.injectMac,
            `flame/inject/v${velocityIndex}/s${scalarIndex}`,
            [
              { binding: 1, resource: this.resources.u.views[velocityIndex] },
              { binding: 2, resource: this.resources.v.views[velocityIndex] },
              {
                binding: 3,
                resource: this.resources.scalars.views[scalarIndex],
              },
              { binding: 4, resource: sdfView },
              {
                binding: 5,
                resource: this.resources.u.views[1 - velocityIndex],
              },
              {
                binding: 6,
                resource: this.resources.v.views[1 - velocityIndex],
              },
              {
                binding: 7,
                resource: this.resources.scalars.views[1 - scalarIndex],
              },
            ],
          ),
        );
        forces.push(
          make(
            this.pipelines.applyForcesMac,
            `flame/forces/v${velocityIndex}/s${scalarIndex}`,
            [
              { binding: 1, resource: this.resources.u.views[velocityIndex] },
              { binding: 2, resource: this.resources.v.views[velocityIndex] },
              {
                binding: 3,
                resource: this.resources.scalars.views[scalarIndex],
              },
              { binding: 4, resource: this.resources.curl.view },
              { binding: 5, resource: sdfView },
              { binding: 6, resource: cflView },
              {
                binding: 7,
                resource: this.resources.u.views[1 - velocityIndex],
              },
              {
                binding: 8,
                resource: this.resources.v.views[1 - velocityIndex],
              },
            ],
          ),
        );
      }
    }

    const passEntry = (buffer: GPUBuffer): GPUBindGroupEntry => ({
      binding: 1,
      resource: { buffer },
    });
    const nearest = this.device.createSampler({ label: 'flame/nearest' });
    const makeFaceAdvect = (
      label: string,
      passBuffer: GPUBuffer,
      source: GPUTextureView,
      velocityIndex: number,
      output: GPUTextureView,
    ) =>
      make(this.pipelines.advectFace, label, [
        passEntry(passBuffer),
        { binding: 2, resource: source },
        { binding: 3, resource: this.resources.u.views[velocityIndex] },
        { binding: 4, resource: this.resources.v.views[velocityIndex] },
        { binding: 5, resource: sdfView },
        { binding: 6, resource: cflView },
        { binding: 7, resource: output },
        { binding: 8, resource: nearest },
      ]);
    const makeFaceCorrect = (
      label: string,
      passBuffer: GPUBuffer,
      original: GPUTextureView,
      backward: GPUTextureView,
      velocityIndex: number,
      output: GPUTextureView,
    ) =>
      make(this.pipelines.correctFace, label, [
        passEntry(passBuffer),
        { binding: 2, resource: original },
        { binding: 3, resource: backward },
        { binding: 4, resource: this.resources.u.views[velocityIndex] },
        { binding: 5, resource: this.resources.v.views[velocityIndex] },
        { binding: 6, resource: sdfView },
        { binding: 7, resource: cflView },
        { binding: 8, resource: output },
        { binding: 9, resource: nearest },
      ]);

    const uForward = [0, 1].map((velocityIndex) =>
      makeFaceAdvect(
        `flame/bfecc/u-forward/v${velocityIndex}`,
        this.passBuffers.uForward,
        this.resources.u.views[velocityIndex],
        velocityIndex,
        this.resources.uForward.view,
      ),
    ) as Pair<GPUBindGroup>;
    const uBackward = [0, 1].map((velocityIndex) =>
      makeFaceAdvect(
        `flame/bfecc/u-backward/v${velocityIndex}`,
        this.passBuffers.uBackward,
        this.resources.uForward.view,
        velocityIndex,
        this.resources.uBackward.view,
      ),
    ) as Pair<GPUBindGroup>;
    const uCorrect = [0, 1].map((velocityIndex) =>
      makeFaceCorrect(
        `flame/bfecc/u-correct/v${velocityIndex}`,
        this.passBuffers.uForward,
        this.resources.u.views[velocityIndex],
        this.resources.uBackward.view,
        velocityIndex,
        this.resources.u.views[1 - velocityIndex],
      ),
    ) as Pair<GPUBindGroup>;
    const vForward = [0, 1].map((velocityIndex) =>
      makeFaceAdvect(
        `flame/bfecc/v-forward/v${velocityIndex}`,
        this.passBuffers.vForward,
        this.resources.v.views[velocityIndex],
        velocityIndex,
        this.resources.vForward.view,
      ),
    ) as Pair<GPUBindGroup>;
    const vBackward = [0, 1].map((velocityIndex) =>
      makeFaceAdvect(
        `flame/bfecc/v-backward/v${velocityIndex}`,
        this.passBuffers.vBackward,
        this.resources.vForward.view,
        velocityIndex,
        this.resources.vBackward.view,
      ),
    ) as Pair<GPUBindGroup>;
    const vCorrect = [0, 1].map((velocityIndex) =>
      makeFaceCorrect(
        `flame/bfecc/v-correct/v${velocityIndex}`,
        this.passBuffers.vForward,
        this.resources.v.views[velocityIndex],
        this.resources.vBackward.view,
        velocityIndex,
        this.resources.v.views[1 - velocityIndex],
      ),
    ) as Pair<GPUBindGroup>;

    for (let scalarIndex = 0; scalarIndex < 2; scalarIndex += 1) {
      for (let velocityIndex = 0; velocityIndex < 2; velocityIndex += 1) {
        const commonVelocityEntries: GPUBindGroupEntry[] = [
          { binding: 3, resource: this.resources.u.views[velocityIndex] },
          { binding: 4, resource: this.resources.v.views[velocityIndex] },
          { binding: 5, resource: sdfView },
          { binding: 6, resource: cflView },
        ];
        scalarForward.push(
          make(
            this.pipelines.advectScalars,
            `flame/bfecc/scalars-forward/s${scalarIndex}/v${velocityIndex}`,
            [
              passEntry(this.passBuffers.uForward),
              {
                binding: 2,
                resource: this.resources.scalars.views[scalarIndex],
              },
              ...commonVelocityEntries,
              { binding: 7, resource: this.resources.scalarForward.view },
            ],
          ),
        );
        scalarBackward.push(
          make(
            this.pipelines.advectScalars,
            `flame/bfecc/scalars-backward/s${scalarIndex}/v${velocityIndex}`,
            [
              passEntry(this.passBuffers.uBackward),
              { binding: 2, resource: this.resources.scalarForward.view },
              ...commonVelocityEntries,
              { binding: 7, resource: this.resources.scalarBackward.view },
            ],
          ),
        );
        scalarCorrect.push(
          make(
            this.pipelines.correctScalars,
            `flame/bfecc/scalars-correct/s${scalarIndex}/v${velocityIndex}`,
            [
              {
                binding: 1,
                resource: this.resources.scalars.views[scalarIndex],
              },
              { binding: 2, resource: this.resources.scalarBackward.view },
              { binding: 3, resource: this.resources.u.views[velocityIndex] },
              { binding: 4, resource: this.resources.v.views[velocityIndex] },
              { binding: 5, resource: sdfView },
              { binding: 6, resource: cflView },
              {
                binding: 7,
                resource: this.resources.scalars.views[1 - scalarIndex],
              },
            ],
          ),
        );
      }
    }

    const curl = [0, 1].map((velocityIndex) =>
      make(this.pipelines.curlMac, `flame/curl/v${velocityIndex}`, [
        { binding: 1, resource: this.resources.u.views[velocityIndex] },
        { binding: 2, resource: this.resources.v.views[velocityIndex] },
        { binding: 3, resource: sdfView },
        { binding: 4, resource: this.resources.curl.view },
      ]),
    ) as Pair<GPUBindGroup>;
    const divergence = [0, 1].map((velocityIndex) =>
      make(
        this.pipelines.divergenceMac,
        `flame/divergence/v${velocityIndex}`,
        [
          { binding: 1, resource: this.resources.u.views[velocityIndex] },
          { binding: 2, resource: this.resources.v.views[velocityIndex] },
          { binding: 3, resource: sdfView },
          { binding: 4, resource: this.resources.divergence.view },
        ],
      ),
    ) as Pair<GPUBindGroup>;

    const project: GPUBindGroup[] = [];
    for (let velocityIndex = 0; velocityIndex < 2; velocityIndex += 1) {
      for (let pressureIndex = 0; pressureIndex < 2; pressureIndex += 1) {
        project.push(
          make(
            this.pipelines.projectMac,
            `flame/project/v${velocityIndex}/p${pressureIndex}`,
            [
              { binding: 1, resource: this.resources.u.views[velocityIndex] },
              { binding: 2, resource: this.resources.v.views[velocityIndex] },
              {
                binding: 3,
                resource:
                  this.pressureSolver.basePressureViews[pressureIndex],
              },
              { binding: 4, resource: sdfView },
              {
                binding: 5,
                resource: this.resources.u.views[1 - velocityIndex],
              },
              {
                binding: 6,
                resource: this.resources.v.views[1 - velocityIndex],
              },
            ],
          ),
        );
      }
    }

    const react = [0, 1].map((scalarIndex) =>
      make(
        this.pipelines.reactObstacle,
        `flame/react/s${scalarIndex}`,
        [
          { binding: 1, resource: this.resources.scalars.views[scalarIndex] },
          { binding: 2, resource: sdfView },
          { binding: 3, resource: cflView },
          {
            binding: 4,
            resource: this.resources.scalars.views[1 - scalarIndex],
          },
        ],
      ),
    ) as Pair<GPUBindGroup>;

    for (let scalarIndex = 0; scalarIndex < 2; scalarIndex += 1) {
      for (let velocityIndex = 0; velocityIndex < 2; velocityIndex += 1) {
        for (let pressureIndex = 0; pressureIndex < 2; pressureIndex += 1) {
          compose.push(
            make(
              this.pipelines.composeMac,
              `flame/compose/s${scalarIndex}/v${velocityIndex}/p${pressureIndex}`,
              [
                {
                  binding: 1,
                  resource: this.resources.scalars.views[scalarIndex],
                },
                { binding: 2, resource: this.resources.u.views[velocityIndex] },
                { binding: 3, resource: this.resources.v.views[velocityIndex] },
                {
                  binding: 4,
                  resource:
                    this.pressureSolver.basePressureViews[pressureIndex],
                },
                { binding: 5, resource: this.resources.divergence.view },
                { binding: 6, resource: sdfView },
                { binding: 7, resource: cflView },
                { binding: 8, resource: this.resources.output.view },
              ],
            ),
          );
        }
      }
    }

    return {
      initializeMac,
      initializeAux,
      inject,
      advection: {
        uForward,
        uBackward,
        uCorrect,
        vForward,
        vBackward,
        vCorrect,
        scalarForward,
        scalarBackward,
        scalarCorrect,
      },
      curl,
      forces,
      divergence,
      project,
      react,
      compose,
    };
  }

  private encodeObstacleUpdateIfNeeded(
    pass: GPUComputePassEncoder,
    controls: FlameControls,
  ): number {
    const key = this.makeObstacleKey(controls);
    if (key === this.obstacleKey) return 0;
    this.obstacleKey = key;
    // Rebuild the analytic SDF only. Do NOT clear the pressure hierarchy:
    // encodeClearAll on every slider tick felt like a full scene reset and
    // could stall the plume until the user hit Reset. Jacobi zeros solid
    // cells each smooth step, so a full clear is reserved for reset().
    return this.pressureSolver.encodeObstacles(pass, this.uniformDynamicOffset());
  }

  private encodeCompose(pass: GPUComputePassEncoder): void {
    const pressureIndex = this.pressureSolver.basePressureIndex;
    const bindGroupIndex =
      this.scalarIndex * 4 + this.velocityIndex * 2 + pressureIndex;
    this.dispatch(
      pass,
      'compose-mac',
      this.pipelines.composeMac.pipeline,
      this.bindGroups.compose[bindGroupIndex],
      this.width,
      this.height,
    );
  }

  private writeParameters(
    deltaSeconds: number,
    elapsedSeconds: number,
    controls: FlameControls,
    backgroundColor: LinearRgb,
  ): void {
    this.allocateParameterSlot();
    const obstacle = sanitizePlanarObstacleFields(controls);
    this.parameterData.set([
      this.width,
      this.height,
      1 / this.width,
      1 / this.height,

      deltaSeconds,
      elapsedSeconds,
      clampNumber(controls.sourceVelocity, 0, 180),
      clampNumber(controls.cflNumber, 0.1, 1.25),

      0.5,
      clampNumber(controls.fuelWidth, 0.01, 0.45),
      clampNumber(controls.fuelRate, 0, 1.5),
      clampNumber(controls.sourceTemperature, 0, 3),

      clampNumber(controls.buoyancy, 0, 120),
      clampNumber(controls.vorticity, 0, 80),
      clampNumber(controls.wind, -80, 80),
      clampNumber(controls.velocityDissipation, 0, 8),

      clampNumber(controls.burnRate, 0, 80),
      clampNumber(controls.heatRelease, 0, 12),
      clampNumber(controls.cooling, 0, 5),
      clampNumber(controls.scalarDissipation, 0, 8),

      clampNumber(controls.flameBrightness, 0, 8),
      clampNumber(controls.smokeAbsorption, 0, 8),
      DEBUG_VIEW_INDEX[controls.debugView],
      clampNumber(controls.smokeShadow, 0, 3),

      OBSTACLE_MODE_INDEX[obstacle.obstacleMode],
      obstacle.obstacleX,
      obstacle.obstacleY,
      obstacle.obstacleSize,

      obstacle.obstacleAspect,
      (obstacle.obstacleAngle * Math.PI) / 180,
      obstacle.obstacleRoundness,
      0,

      clampNumber(controls.multigridCycles, 1, 3),
      clampNumber(controls.preSmooth, 1, 4),
      clampNumber(controls.postSmooth, 1, 4),
      clampNumber(controls.coarseSmooth, 4, 32),

      180,
      1,
      clampNumber(controls.sootSource, 0, 1.5),
      clampNumber(controls.smokeTurbulence, 0, 40),

      clampNumber(backgroundColor[0], 0, 1),
      clampNumber(backgroundColor[1], 0, 1),
      clampNumber(backgroundColor[2], 0, 1),
      1,
      this.viewRoi.centerU, this.viewRoi.centerV, 1 / this.viewRoi.scale, Number(this.showGrid),
    ]);
    this.device.queue.writeBuffer(
      this.parameterBuffer,
      planarUniformSlotOffset(this.parameterSlot),
      this.parameterData,
    );
  }

  private allocateParameterSlot(): number {
    const slot = this.nextParameterSlot;
    this.nextParameterSlot = (this.nextParameterSlot + 1) % PLANAR_UNIFORM_SLOT_COUNT;
    this.parameterSlot = slot;
    return slot;
  }

  private uniformDynamicOffset(): number {
    return planarUniformSlotOffset(this.parameterSlot);
  }

  private makeObstacleKey(controls: FlameControls): string {
    const obstacle = sanitizePlanarObstacleFields(controls);
    return [
      obstacle.obstacleMode,
      obstacle.obstacleX,
      obstacle.obstacleY,
      obstacle.obstacleSize,
      obstacle.obstacleAspect,
      obstacle.obstacleAngle,
      obstacle.obstacleRoundness,
    ]
      .map((value) =>
        typeof value === 'number' ? value.toFixed(5) : value,
      )
      .join('|');
  }

  private dispatch(
    pass: GPUComputePassEncoder,
    label: string,
    pipeline: GPUComputePipeline,
    bindGroup: GPUBindGroup,
    width: number,
    height: number,
  ): void {
    pass.pushDebugGroup(`flame/${label}`);
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup, [this.uniformDynamicOffset()]);
    pass.dispatchWorkgroups(workgroupCount(width), workgroupCount(height), 1);
    pass.popDebugGroup();
  }

  private assertAlive(): void {
    if (this.disposed) {
      throw new Error('Le solveur MAC WebGPU a déjà été détruit.');
    }
  }
}

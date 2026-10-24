import reduceMacShader from '../shaders/generated/cfl_reduce_mac.wgsl' with { type: 'text' };
import reduceShader from '../shaders/generated/cfl_reduce.wgsl' with { type: 'text' };
import {
  createCheckedComputePipeline,
  type CheckedComputePipeline,
} from '../gpu/createComputePipeline';
import {
  createTextureResource,
  sampledTextureLayoutEntry,
  storageTextureLayoutEntry,
  planarUniformBindResource,
  uniformLayoutEntry,
  workgroupCount,
  type Pair,
  type TextureResource,
} from './gpuTextures';

interface CflPipelines {
  reduceMac: CheckedComputePipeline;
  reduce: CheckedComputePipeline;
}

export class GpuCflController {
  readonly levelCount: number;

  private readonly levels: TextureResource[];
  private readonly baseBindGroups: Pair<GPUBindGroup>;
  private readonly reductionBindGroups: GPUBindGroup[];
  private disposed = false;

  private constructor(
    private readonly pipelines: CflPipelines,
    levels: TextureResource[],
    baseBindGroups: Pair<GPUBindGroup>,
    reductionBindGroups: GPUBindGroup[],
  ) {
    this.levels = levels;
    this.levelCount = levels.length;
    this.baseBindGroups = baseBindGroups;
    this.reductionBindGroups = reductionBindGroups;
  }

  static async create(options: {
    device: GPUDevice;
    parameterBuffer: GPUBuffer;
    width: number;
    height: number;
    velocityUViews: Pair<GPUTextureView>;
    velocityVViews: Pair<GPUTextureView>;
    sdfView: GPUTextureView;
  }): Promise<GpuCflController> {
    const {
      device,
      parameterBuffer,
      width,
      height,
      velocityUViews,
      velocityVViews,
      sdfView,
    } = options;

    const levels: TextureResource[] = [];
    let levelWidth = Math.max(1, Math.ceil(width / 4));
    let levelHeight = Math.max(1, Math.ceil(height / 4));
    while (true) {
      levels.push(
        createTextureResource(
          device,
          `flame/cfl/${levelWidth}x${levelHeight}`,
          levelWidth,
          levelHeight,
          'r32float',
        ),
      );
      if (levelWidth === 1 && levelHeight === 1) break;
      levelWidth = Math.max(1, Math.ceil(levelWidth / 4));
      levelHeight = Math.max(1, Math.ceil(levelHeight / 4));
    }

    try {
      const reduceMac = await createCheckedComputePipeline({
        device,
        label: 'flame/cfl-reduce-mac',
        source: reduceMacShader,
        entries: [
          uniformLayoutEntry(0, { dynamicOffset: true }),
          sampledTextureLayoutEntry(1, 'unfilterable-float'),
          sampledTextureLayoutEntry(2, 'unfilterable-float'),
          sampledTextureLayoutEntry(3, 'unfilterable-float'),
          storageTextureLayoutEntry(4, 'r32float'),
        ],
      });
      const reduce = await createCheckedComputePipeline({
        device,
        label: 'flame/cfl-reduce',
        source: reduceShader,
        entries: [
          uniformLayoutEntry(0, { dynamicOffset: true }),
          sampledTextureLayoutEntry(1, 'unfilterable-float'),
          storageTextureLayoutEntry(2, 'r32float'),
        ],
      });
      const uniformResource: GPUBindGroupEntry = {
        binding: 0,
        resource: planarUniformBindResource(parameterBuffer),
      };
      const baseBindGroups = [0, 1].map((index) =>
        device.createBindGroup({
          label: `flame/cfl-base-v${index}`,
          layout: reduceMac.bindGroupLayout,
          entries: [
            uniformResource,
            { binding: 1, resource: velocityUViews[index] },
            { binding: 2, resource: velocityVViews[index] },
            { binding: 3, resource: sdfView },
            { binding: 4, resource: levels[0].view },
          ],
        }),
      ) as Pair<GPUBindGroup>;
      const reductionBindGroups = levels.slice(1).map((level, index) =>
        device.createBindGroup({
          label: `flame/cfl-reduce-${index + 1}`,
          layout: reduce.bindGroupLayout,
          entries: [
            uniformResource,
            { binding: 1, resource: levels[index].view },
            { binding: 2, resource: level.view },
          ],
        }),
      );
      return new GpuCflController(
        { reduceMac, reduce },
        levels,
        baseBindGroups,
        reductionBindGroups,
      );
    } catch (error) {
      for (const level of levels) level.texture.destroy();
      throw error;
    }
  }

  get maximumView(): GPUTextureView {
    return this.levels[this.levels.length - 1].view;
  }

  encode(encoder: GPUCommandEncoder, velocityIndex: number, uniformOffset = 0): number {
    this.assertAlive();
    this.dispatch(
      encoder,
      'cfl/base',
      this.pipelines.reduceMac.pipeline,
      this.baseBindGroups[velocityIndex],
      this.levels[0].width,
      this.levels[0].height,
      uniformOffset,
    );
    for (let index = 1; index < this.levels.length; index += 1) {
      const level = this.levels[index];
      this.dispatch(
        encoder,
        `cfl/level-${index}`,
        this.pipelines.reduce.pipeline,
        this.reductionBindGroups[index - 1],
        level.width,
        level.height,
        uniformOffset,
      );
    }
    return this.levels.length;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const level of this.levels) level.texture.destroy();
  }

  private dispatch(
    encoder: GPUCommandEncoder,
    label: string,
    pipeline: GPUComputePipeline,
    bindGroup: GPUBindGroup,
    width: number,
    height: number,
    uniformOffset = 0,
  ): void {
    const pass = encoder.beginComputePass({ label: `flame/${label}` });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup, [uniformOffset]);
    pass.dispatchWorkgroups(workgroupCount(width), workgroupCount(height), 1);
    pass.end();
  }

  private assertAlive(): void {
    if (this.disposed) {
      throw new Error('Le contrôleur CFL GPU a déjà été détruit.');
    }
  }
}

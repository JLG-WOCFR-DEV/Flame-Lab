import obstacleShader from '../shaders/generated/obstacle_sdf.wgsl?raw';
import clearPairShader from '../shaders/generated/clear_r32_pair.wgsl?raw';
import smoothShader from '../shaders/generated/pressure_smooth.wgsl?raw';
import restrictShader from '../shaders/generated/pressure_restrict.wgsl?raw';
import prolongShader from '../shaders/generated/pressure_prolong.wgsl?raw';
import {
  createCheckedComputePipeline,
  type CheckedComputePipeline,
} from '../gpu/createComputePipeline';
import type { FlameControls } from '../types';
import {
  createTexturePair,
  createTextureResource,
  destroyTexturePair,
  sampledTextureLayoutEntry,
  storageTextureLayoutEntry,
  planarUniformBindResource,
  uniformLayoutEntry,
  workgroupCount,
  type TexturePair,
  type TextureResource,
} from './gpuTextures';

interface PressureLevel {
  width: number;
  height: number;
  pressure: TexturePair;
  rhs?: TextureResource;
  rhsView: GPUTextureView;
  sdf: TextureResource;
  pressureIndex: number;
}

interface PressurePipelines {
  obstacle: CheckedComputePipeline;
  clearPair: CheckedComputePipeline;
  /** By number of sweeps per dispatch, minus one. */
  smooth: CheckedComputePipeline[];
  restrict: CheckedComputePipeline;
  prolong: CheckedComputePipeline;
}

interface PressureBindGroups {
  obstacle: GPUBindGroup[];
  clearPair: GPUBindGroup[];
  smooth: [GPUBindGroup, GPUBindGroup][];
  restrict: [GPUBindGroup, GPUBindGroup][];
  prolong: GPUBindGroup[][];
}

/** Sweeps grouped in one dispatch by pressure_smooth.wgsl, and its workgroup side. */
const MAX_SWEEPS = 4;
const SMOOTH_WORKGROUP = 16;

function clampInteger(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(Math.round(value), minimum), maximum);
}

export class GpuMultigridPressureSolver {
  readonly levelCount: number;

  private readonly levels: PressureLevel[];
  private readonly pipelines: PressurePipelines;
  private readonly bindGroups: PressureBindGroups;
  private disposed = false;
  private activeUniformOffset = 0;

  private constructor(
    levels: PressureLevel[],
    pipelines: PressurePipelines,
    bindGroups: PressureBindGroups,
  ) {
    this.levels = levels;
    this.levelCount = levels.length;
    this.pipelines = pipelines;
    this.bindGroups = bindGroups;
  }

  static async create(options: {
    device: GPUDevice;
    parameterBuffer: GPUBuffer;
    width: number;
    height: number;
    divergenceView: GPUTextureView;
  }): Promise<GpuMultigridPressureSolver> {
    const { device, parameterBuffer, width, height, divergenceView } = options;
    const levels: PressureLevel[] = [];
    let levelWidth = width;
    let levelHeight = height;
    let levelIndex = 0;

    while (true) {
      const pressure = createTexturePair(
        device,
        `flame/multigrid/l${levelIndex}/pressure`,
        levelWidth,
        levelHeight,
        'r32float',
      );
      const sdf = createTextureResource(
        device,
        `flame/multigrid/l${levelIndex}/sdf`,
        levelWidth,
        levelHeight,
        'r32float',
      );
      const rhs =
        levelIndex === 0
          ? undefined
          : createTextureResource(
              device,
              `flame/multigrid/l${levelIndex}/rhs`,
              levelWidth,
              levelHeight,
              'r32float',
            );
      levels.push({
        width: levelWidth,
        height: levelHeight,
        pressure,
        rhs,
        rhsView: rhs?.view ?? divergenceView,
        sdf,
        pressureIndex: 0,
      });
      if (Math.min(levelWidth, levelHeight) <= 10) break;
      levelWidth = Math.max(1, Math.ceil(levelWidth / 2));
      levelHeight = Math.max(1, Math.ceil(levelHeight / 2));
      levelIndex += 1;
    }

    try {
      const pipelines: PressurePipelines = {
        obstacle: await createCheckedComputePipeline({
          device,
          label: 'flame/obstacle-sdf',
          source: obstacleShader,
          entries: [
            uniformLayoutEntry(0, { dynamicOffset: true }),
            storageTextureLayoutEntry(1, 'r32float'),
          ],
        }),
        clearPair: await createCheckedComputePipeline({
          device,
          label: 'flame/clear-r32-pair',
          source: clearPairShader,
          entries: [
            uniformLayoutEntry(0, { dynamicOffset: true }),
            storageTextureLayoutEntry(1, 'r32float'),
            storageTextureLayoutEntry(2, 'r32float'),
          ],
        }),
        smooth: await Promise.all(Array.from({ length: MAX_SWEEPS }, (_, index) => createCheckedComputePipeline({
          device,
          label: `flame/multigrid-smooth-${index + 1}`,
          source: smoothShader,
          constants: { sweeps: index + 1 },
          entries: [
            uniformLayoutEntry(0, { dynamicOffset: true }),
            sampledTextureLayoutEntry(1, 'unfilterable-float'),
            sampledTextureLayoutEntry(2, 'unfilterable-float'),
            sampledTextureLayoutEntry(3, 'unfilterable-float'),
            storageTextureLayoutEntry(4, 'r32float'),
          ],
        }))),
        restrict: await createCheckedComputePipeline({
          device,
          label: 'flame/multigrid-restrict-residual',
          source: restrictShader,
          entries: [
            uniformLayoutEntry(0, { dynamicOffset: true }),
            sampledTextureLayoutEntry(1, 'unfilterable-float'),
            sampledTextureLayoutEntry(2, 'unfilterable-float'),
            sampledTextureLayoutEntry(3, 'unfilterable-float'),
            sampledTextureLayoutEntry(4, 'unfilterable-float'),
            storageTextureLayoutEntry(5, 'r32float'),
          ],
        }),
        prolong: await createCheckedComputePipeline({
          device,
          label: 'flame/multigrid-prolong-correction',
          source: prolongShader,
          entries: [
            uniformLayoutEntry(0, { dynamicOffset: true }),
            sampledTextureLayoutEntry(1, 'unfilterable-float'),
            sampledTextureLayoutEntry(2, 'unfilterable-float'),
            sampledTextureLayoutEntry(3, 'unfilterable-float'),
            storageTextureLayoutEntry(4, 'r32float'),
          ],
        }),
      };

      const uniformResource: GPUBindGroupEntry = {
        binding: 0,
        resource: planarUniformBindResource(parameterBuffer),
      };
      const make = (
        pipeline: CheckedComputePipeline,
        label: string,
        entries: GPUBindGroupEntry[],
      ) =>
        device.createBindGroup({
          label,
          layout: pipeline.bindGroupLayout,
          entries: [uniformResource, ...entries],
        });

      const obstacle = levels.map((level, index) =>
        make(pipelines.obstacle, `flame/obstacle/l${index}`, [
          { binding: 1, resource: level.sdf.view },
        ]),
      );
      const clearPair = levels.map((level, index) =>
        make(pipelines.clearPair, `flame/pressure-clear/l${index}`, [
          { binding: 1, resource: level.pressure.views[0] },
          { binding: 2, resource: level.pressure.views[1] },
        ]),
      );
      const smooth = levels.map((level, index) =>
        [0, 1].map((pressureIndex) =>
          make(
            pipelines.smooth[0],
            `flame/pressure-smooth/l${index}/p${pressureIndex}`,
            [
              {
                binding: 1,
                resource: level.pressure.views[pressureIndex],
              },
              { binding: 2, resource: level.rhsView },
              { binding: 3, resource: level.sdf.view },
              {
                binding: 4,
                resource: level.pressure.views[1 - pressureIndex],
              },
            ],
          ),
        ) as [GPUBindGroup, GPUBindGroup],
      );
      const restrict = levels.slice(0, -1).map((fine, index) => {
        const coarse = levels[index + 1];
        const coarseRhs = coarse.rhs;
        if (!coarseRhs) {
          throw new Error('Le niveau multigrille grossier doit posséder un RHS.');
        }
        return [0, 1].map((pressureIndex) =>
          make(
            pipelines.restrict,
            `flame/pressure-restrict/l${index}/p${pressureIndex}`,
            [
              {
                binding: 1,
                resource: fine.pressure.views[pressureIndex],
              },
              { binding: 2, resource: fine.rhsView },
              { binding: 3, resource: fine.sdf.view },
              { binding: 4, resource: coarse.sdf.view },
              { binding: 5, resource: coarseRhs.view },
            ],
          ),
        ) as [GPUBindGroup, GPUBindGroup];
      });
      const prolong = levels.slice(0, -1).map((fine, index) => {
        const coarse = levels[index + 1];
        const groups: GPUBindGroup[] = [];
        for (let fineIndex = 0; fineIndex < 2; fineIndex += 1) {
          for (let coarseIndex = 0; coarseIndex < 2; coarseIndex += 1) {
            groups.push(
              make(
                pipelines.prolong,
                `flame/pressure-prolong/l${index}/f${fineIndex}/c${coarseIndex}`,
                [
                  {
                    binding: 1,
                    resource: fine.pressure.views[fineIndex],
                  },
                  {
                    binding: 2,
                    resource: coarse.pressure.views[coarseIndex],
                  },
                  { binding: 3, resource: fine.sdf.view },
                  {
                    binding: 4,
                    resource: fine.pressure.views[1 - fineIndex],
                  },
                ],
              ),
            );
          }
        }
        return groups;
      });

      return new GpuMultigridPressureSolver(levels, pipelines, {
        obstacle,
        clearPair,
        smooth,
        restrict,
        prolong,
      });
    } catch (error) {
      for (const level of levels) {
        destroyTexturePair(level.pressure);
        level.rhs?.texture.destroy();
        level.sdf.texture.destroy();
      }
      throw error;
    }
  }

  get basePressureView(): GPUTextureView {
    const base = this.levels[0];
    return base.pressure.views[base.pressureIndex];
  }

  get basePressureViews(): [GPUTextureView, GPUTextureView] {
    return this.levels[0].pressure.views;
  }

  get basePressureIndex(): number {
    return this.levels[0].pressureIndex;
  }

  get baseSdfView(): GPUTextureView {
    return this.levels[0].sdf.view;
  }

  encodeObstacles(pass: GPUComputePassEncoder, uniformOffset = 0): number {
    this.assertAlive();
    this.activeUniformOffset = uniformOffset;
    for (let index = 0; index < this.levels.length; index += 1) {
      const level = this.levels[index];
      this.dispatch(
        pass,
        `obstacle/l${index}`,
        this.pipelines.obstacle.pipeline,
        this.bindGroups.obstacle[index],
        level.width,
        level.height,
      );
    }
    return this.levels.length;
  }

  encodeClearAll(pass: GPUComputePassEncoder, uniformOffset = 0): number {
    this.assertAlive();
    this.activeUniformOffset = uniformOffset;
    for (let index = 0; index < this.levels.length; index += 1) {
      const level = this.levels[index];
      level.pressureIndex = 0;
      this.dispatch(
        pass,
        `pressure-clear/l${index}`,
        this.pipelines.clearPair.pipeline,
        this.bindGroups.clearPair[index],
        level.width,
        level.height,
      );
    }
    return this.levels.length;
  }

  encodeSolve(
    pass: GPUComputePassEncoder,
    controls: FlameControls,
    uniformOffset = 0,
  ): number {
    this.assertAlive();
    this.activeUniformOffset = uniformOffset;
    // Independently voxelized coarse SDFs do not preserve the fine-grid
    // Neumann operator. Their correction can amplify obstacle-boundary errors
    // until CFL collapses. Keep the warm pressure and solve on its actual mask;
    // no scalar/velocity reset or readback is needed. Obstacle-free V-cycles
    // remain unchanged pending compatible coarse operators.
    if (controls.obstacleMode !== 'none') {
      return this.encodeSmooth(pass, 0, 32);
    }
    const cycles = clampInteger(controls.multigridCycles, 1, 3);
    const preSmooth = clampInteger(controls.preSmooth, 1, 4);
    const postSmooth = clampInteger(controls.postSmooth, 1, 4);
    const coarseSmooth = clampInteger(controls.coarseSmooth, 4, 32);
    let dispatches = 0;

    for (let cycle = 0; cycle < cycles; cycle += 1) {
      for (let levelIndex = 0; levelIndex < this.levels.length - 1; levelIndex += 1) {
        dispatches += this.encodeSmooth(pass, levelIndex, preSmooth);
        const coarseIndex = levelIndex + 1;
        const coarse = this.levels[coarseIndex];
        coarse.pressureIndex = 0;
        this.dispatch(
          pass,
          `pressure-clear/l${coarseIndex}`,
          this.pipelines.clearPair.pipeline,
          this.bindGroups.clearPair[coarseIndex],
          coarse.width,
          coarse.height,
        );
        dispatches += 1;

        const fine = this.levels[levelIndex];
        this.dispatch(
          pass,
          `pressure-restrict/l${levelIndex}`,
          this.pipelines.restrict.pipeline,
          this.bindGroups.restrict[levelIndex][fine.pressureIndex],
          coarse.width,
          coarse.height,
        );
        dispatches += 1;
      }

      const coarsestIndex = this.levels.length - 1;
      dispatches += this.encodeSmooth(pass, coarsestIndex, coarseSmooth);

      for (let levelIndex = this.levels.length - 2; levelIndex >= 0; levelIndex -= 1) {
        const fine = this.levels[levelIndex];
        const coarse = this.levels[levelIndex + 1];
        const groupIndex = fine.pressureIndex * 2 + coarse.pressureIndex;
        this.dispatch(
          pass,
          `pressure-prolong/l${levelIndex}`,
          this.pipelines.prolong.pipeline,
          this.bindGroups.prolong[levelIndex][groupIndex],
          fine.width,
          fine.height,
        );
        fine.pressureIndex = 1 - fine.pressureIndex;
        dispatches += 1;
        dispatches += this.encodeSmooth(pass, levelIndex, postSmooth);
      }
    }

    return dispatches;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const level of this.levels) {
      destroyTexturePair(level.pressure);
      level.rhs?.texture.destroy();
      level.sdf.texture.destroy();
    }
  }

  /** `sweeps` damped Jacobi sweeps, grouped by up to four per dispatch. Returns the dispatch count. */
  private encodeSmooth(pass: GPUComputePassEncoder, levelIndex: number, sweeps: number): number {
    const level = this.levels[levelIndex];
    let dispatches = 0;
    for (let left = sweeps; left > 0; left -= MAX_SWEEPS) {
      this.dispatch(
        pass,
        `pressure-smooth/l${levelIndex}`,
        this.pipelines.smooth[Math.min(left, MAX_SWEEPS) - 1].pipeline,
        this.bindGroups.smooth[levelIndex][level.pressureIndex],
        level.width,
        level.height,
        SMOOTH_WORKGROUP,
      );
      level.pressureIndex = 1 - level.pressureIndex;
      dispatches += 1;
    }
    return dispatches;
  }

  private dispatch(
    pass: GPUComputePassEncoder,
    label: string,
    pipeline: GPUComputePipeline,
    bindGroup: GPUBindGroup,
    width: number,
    height: number,
    workgroup = 8,
  ): void {
    pass.pushDebugGroup(`flame/${label}`);
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup, [this.activeUniformOffset]);
    pass.dispatchWorkgroups(workgroupCount(width, workgroup), workgroupCount(height, workgroup), 1);
    pass.popDebugGroup();
  }

  private assertAlive(): void {
    if (this.disposed) {
      throw new Error('Le solveur de pression multigrille a déjà été détruit.');
    }
  }
}

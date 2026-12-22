import { withGpuValidationScope } from './withGpuValidationScope';

export interface CheckedComputePipeline {
  bindGroupLayout: GPUBindGroupLayout;
  pipeline: GPUComputePipeline;
}

interface CreateCheckedComputePipelineOptions {
  device: GPUDevice;
  label: string;
  source: string;
  entries: readonly GPUBindGroupLayoutEntry[];
  entryPoint?: string;
  constants?: Record<string, number>;
}

export async function createCheckedComputePipeline({
  device,
  label,
  source,
  entries,
  entryPoint = 'computeMain',
  constants,
}: CreateCheckedComputePipelineOptions): Promise<CheckedComputePipeline> {
  const module = device.createShaderModule({
    label: `${label}/module`,
    code: source,
  });

  const compilationInfo = await module.getCompilationInfo();
  const errors = compilationInfo.messages.filter(
    (message: GPUCompilationMessage) => message.type === 'error',
  );
  if (errors.length > 0) {
    throw new Error(
      [
        `Échec de compilation WGSL pour « ${label} » :`,
        ...errors.map(
          (message: GPUCompilationMessage) =>
            `${message.lineNum}:${message.linePos} ${message.message}`,
        ),
      ].join('\n'),
    );
  }

  const warnings = compilationInfo.messages.filter(
    (message: GPUCompilationMessage) => message.type === 'warning',
  );
  if (warnings.length > 0) {
    console.warn(
      `[${label}] avertissements WGSL`,
      warnings.map(
        (message: GPUCompilationMessage) =>
          `${message.lineNum}:${message.linePos} ${message.message}`,
      ),
    );
  }

  return withGpuValidationScope(
    device,
    `création du pipeline ${label}`,
    async () => {
      const bindGroupLayout = device.createBindGroupLayout({
        label: `${label}/bind-group-layout`,
        entries: [...entries],
      });
      const pipelineLayout = device.createPipelineLayout({
        label: `${label}/pipeline-layout`,
        bindGroupLayouts: [bindGroupLayout],
      });
      const pipeline = await device.createComputePipelineAsync({
        label,
        layout: pipelineLayout,
        compute: { module, entryPoint, ...(constants ? { constants } : {}) },
      });
      return { bindGroupLayout, pipeline };
    },
  );
}

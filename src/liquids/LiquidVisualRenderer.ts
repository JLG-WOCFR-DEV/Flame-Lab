import { liquidVisualFieldWgsl, liquidBlurWgsl, liquidCompositeWgsl, type LiquidVisualFieldConfig } from './shaders/LiquidVisualShaders';

export type LiquidDisplayMode = 'visual' | 'diagnostic';

/** Four display-only passes with fixed-size HDR targets. No simulation writes,
 * readback, clock, random input or per-frame allocation. */
export class LiquidVisualRenderer {
  readonly allocatedBytes: number;
  private disposed = false;
  private constructor(
    private readonly textures: GPUTexture[],
    private readonly views: GPUTextureView[],
    private readonly pipelines: GPURenderPipeline[],
    private readonly groups: GPUBindGroup[],
    readonly width: number,
    readonly height: number,
  ) { this.allocatedBytes = width * height * 8 * 4; }

  static async create(device: GPUDevice, format: GPUTextureFormat, config: LiquidVisualFieldConfig,
    fieldLayout: GPUBindGroupLayout, fieldGroup: GPUBindGroup, meta: GPUBuffer, flagIndex: number): Promise<LiquidVisualRenderer> {
    const width = config.nx * 4, height = config.ny * 4;
    if (width > device.limits.maxTextureDimension2D || height > device.limits.maxTextureDimension2D) {
      throw new Error('Limite de texture du rendu liquide dépassée.');
    }
    const textures: GPUTexture[] = [];
    try {
      for (const label of ['base HDR', 'emission HDR', 'blur horizontal', 'blur vertical']) {
        textures.push(device.createTexture({ label: `Liquid visual ${label}`, size: [width, height],
          format: 'rgba16float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }));
      }
      const views = textures.map(texture => texture.createView());
      const sampler = device.createSampler({ label: 'Liquid visual linear clamp', magFilter: 'linear', minFilter: 'linear',
        addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
      const textureEntry = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: GPUShaderStage.FRAGMENT,
        texture: { sampleType: 'float', viewDimension: '2d' } });
      const blurLayout = device.createBindGroupLayout({ entries: [textureEntry(0),
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } }] });
      const compositeLayout = device.createBindGroupLayout({ entries: [textureEntry(0), textureEntry(1),
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } }] });
      const fieldModule = device.createShaderModule({ label: 'Liquid visual fields', code: liquidVisualFieldWgsl(config) });
      const blurModule = device.createShaderModule({ label: 'Liquid visual blur', code: liquidBlurWgsl });
      const compositeModule = device.createShaderModule({ label: 'Liquid visual composite', code: liquidCompositeWgsl(flagIndex) });
      const pipeline = (module: GPUShaderModule, layout: GPUBindGroupLayout, entry: string, targets: GPUColorTargetState[]) =>
        device.createRenderPipelineAsync({ label: `Liquid visual ${entry}`, layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
          vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: entry, targets }, primitive: { topology: 'triangle-list' } });
      const pipelines = await Promise.all([
        pipeline(fieldModule, fieldLayout, 'fs', [{ format: 'rgba16float' }, { format: 'rgba16float' }]),
        pipeline(blurModule, blurLayout, 'horizontal', [{ format: 'rgba16float' }]),
        pipeline(blurModule, blurLayout, 'vertical', [{ format: 'rgba16float' }]),
        pipeline(compositeModule, compositeLayout, 'fs', [{ format }]),
      ]);
      const blurGroup = (view: GPUTextureView) => device.createBindGroup({ layout: blurLayout,
        entries: [{ binding: 0, resource: view }, { binding: 1, resource: sampler }] });
      const groups = [fieldGroup, blurGroup(views[1]), blurGroup(views[2]),
        device.createBindGroup({ layout: compositeLayout, entries: [
          { binding: 0, resource: views[0] }, { binding: 1, resource: views[3] },
          { binding: 2, resource: sampler }, { binding: 3, resource: { buffer: meta } },
        ] })];
      return new LiquidVisualRenderer(textures, views, pipelines, groups, width, height);
    } catch (error) {
      for (const texture of textures) texture.destroy();
      throw error;
    }
  }

  render(encoder: GPUCommandEncoder, target: GPUTextureView, width: number, height: number, aspect: number): void {
    if (this.disposed) throw new Error('Rendu liquide détruit.');
    const attachment = (view: GPUTextureView): GPURenderPassColorAttachment => ({ view,
      loadOp: 'clear', storeOp: 'store', clearValue: { r: 0.065, g: 0.084, b: 0.112, a: 1 } });
    for (let i = 0; i < 4; i++) {
      const outputs = i === 0 ? [this.views[0], this.views[1]] : [i === 3 ? target : this.views[i + 1]];
      const pass = encoder.beginRenderPass({ label: `Liquid visual pass ${i}`, colorAttachments: outputs.map(attachment) });
      if (i === 3) {
        const fittedWidth = Math.min(width, height * aspect), fittedHeight = Math.min(height, width / aspect);
        pass.setViewport((width - fittedWidth) / 2, (height - fittedHeight) / 2, fittedWidth, fittedHeight, 0, 1);
      }
      pass.setPipeline(this.pipelines[i]); pass.setBindGroup(0, this.groups[i]); pass.draw(3); pass.end();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const texture of this.textures) texture.destroy();
  }
}

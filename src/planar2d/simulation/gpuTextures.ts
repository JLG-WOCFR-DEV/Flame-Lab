export type Pair<T> = [T, T];

export interface TextureResource {
  texture: GPUTexture;
  view: GPUTextureView;
  width: number;
  height: number;
  format: GPUTextureFormat;
}

export interface TexturePair {
  textures: Pair<GPUTexture>;
  views: Pair<GPUTextureView>;
  width: number;
  height: number;
  format: GPUTextureFormat;
}

export function createTextureResource(
  device: GPUDevice,
  label: string,
  width: number,
  height: number,
  format: GPUTextureFormat,
  extraUsage: GPUTextureUsageFlags = 0,
): TextureResource {
  const texture = device.createTexture({
    label,
    size: { width, height, depthOrArrayLayers: 1 },
    dimension: '2d',
    format,
    mipLevelCount: 1,
    sampleCount: 1,
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.STORAGE_BINDING |
      extraUsage,
  });
  return {
    texture,
    view: texture.createView(),
    width,
    height,
    format,
  };
}

export function createTexturePair(
  device: GPUDevice,
  label: string,
  width: number,
  height: number,
  format: GPUTextureFormat,
): TexturePair {
  const a = createTextureResource(device, `${label}/0`, width, height, format);
  const b = createTextureResource(device, `${label}/1`, width, height, format);
  return {
    textures: [a.texture, b.texture],
    views: [a.view, b.view],
    width,
    height,
    format,
  };
}

export function destroyTexturePair(pair: TexturePair): void {
  pair.textures[0].destroy();
  pair.textures[1].destroy();
}

export function workgroupCount(size: number, workgroupSize = 8): number {
  return Math.ceil(size / workgroupSize);
}

export function sampledTextureLayoutEntry(
  binding: number,
  sampleType: GPUTextureSampleType = 'float',
): GPUBindGroupLayoutEntry {
  return {
    binding,
    visibility: GPUShaderStage.COMPUTE,
    texture: { sampleType, viewDimension: '2d', multisampled: false },
  };
}

/** For textureGather on r32float, which has no filtering in core WebGPU. */
export function nearestSamplerLayoutEntry(binding: number): GPUBindGroupLayoutEntry {
  return { binding, visibility: GPUShaderStage.COMPUTE, sampler: { type: 'non-filtering' } };
}

export function storageTextureLayoutEntry(
  binding: number,
  format: GPUTextureFormat,
): GPUBindGroupLayoutEntry {
  return {
    binding,
    visibility: GPUShaderStage.COMPUTE,
    storageTexture: { access: 'write-only', format, viewDimension: '2d' },
  };
}

/** WebGPU minUniformBufferOffsetAlignment floor used by the Planar param ring. */
export const PLANAR_UNIFORM_SLOT_STRIDE = 256;
export const PLANAR_UNIFORM_SLOT_COUNT = 4;
export const PLANAR_UNIFORM_BUFFER_SIZE =
  PLANAR_UNIFORM_SLOT_STRIDE * PLANAR_UNIFORM_SLOT_COUNT;

export function uniformLayoutEntry(
  binding = 0,
  options: { dynamicOffset?: boolean } = {},
): GPUBindGroupLayoutEntry {
  return {
    binding,
    visibility: GPUShaderStage.COMPUTE,
    buffer: {
      type: 'uniform',
      hasDynamicOffset: Boolean(options.dynamicOffset),
      ...(options.dynamicOffset
        ? { minBindingSize: PLANAR_UNIFORM_SLOT_STRIDE }
        : {}),
    },
  };
}

export function planarUniformSlotOffset(slotIndex: number): number {
  const slot = ((slotIndex % PLANAR_UNIFORM_SLOT_COUNT) + PLANAR_UNIFORM_SLOT_COUNT)
    % PLANAR_UNIFORM_SLOT_COUNT;
  return slot * PLANAR_UNIFORM_SLOT_STRIDE;
}

export function planarUniformBindResource(buffer: GPUBuffer): GPUBufferBinding {
  return {
    buffer,
    offset: 0,
    size: PLANAR_UNIFORM_SLOT_STRIDE,
  };
}

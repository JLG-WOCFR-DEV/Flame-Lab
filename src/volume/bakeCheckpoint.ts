/** Owned, same-device checkpoint for an explicit bake. No mapped/readback buffer. */
export const BAKE_CHECKPOINT_METHOD = 'gpu-resident-bake-field-checkpoint-v1' as const;
export const MAX_BAKE_CHECKPOINT_BYTES = 512 * 1024 * 1024;
export const BAKE_CHECKPOINT_TEXTURE_KEYS = [
  'velocityA', 'velocityB', 'dyeA', 'dyeB', 'dyeMacCormack', 'divergence',
  'pressureA', 'pressureB', 'flameA', 'flameB', 'flameSource', 'curlNoise', 'coarseDensity',
] as const;
export interface BakeTexture { key: string; texture: GPUTexture }
export interface BakeBuffer { key: string; buffer: GPUBuffer }
export interface BakeResources { textures: BakeTexture[]; buffers: BakeBuffer[] }
interface SavedTexture extends BakeTexture { copy: GPUTexture; bytes: number }
interface SavedBuffer extends BakeBuffer { copy: GPUBuffer; bytes: number }
const bytesPerTexel: Partial<Record<GPUTextureFormat, number>> = { rgba16float: 8, r32float: 4 };
const dimensions = (t: GPUTexture, level = 0): [number, number, number] =>
  [t.width, t.height, t.depthOrArrayLayers].map(n => Math.max(1, Math.floor(n / 2 ** level))) as [number, number, number];
function textureBytes(t: GPUTexture): number {
  const bpp = bytesPerTexel[t.format];
  if (!bpp || t.dimension !== '3d' || (!Number.isInteger(t.mipLevelCount) || t.mipLevelCount < 1 || t.mipLevelCount > 1 + Math.floor(Math.log2(Math.max(...dimensions(t))))) || t.sampleCount !== 1
    || [t.width, t.height, t.depthOrArrayLayers].some(n => !Number.isSafeInteger(n) || n <= 0)
    || !(t.usage & GPUTextureUsage.COPY_SRC) || !(t.usage & GPUTextureUsage.COPY_DST)) {
    throw new Error('Texture incompatible avec le checkpoint de bake : '+JSON.stringify({format:t.format,dimension:t.dimension,mipLevelCount:t.mipLevelCount,sampleCount:t.sampleCount,usage:t.usage,grid:dimensions(t)}));
  }
  return Array.from({ length: t.mipLevelCount }, (_, level) => dimensions(t, level).reduce((a, b) => a * b, bpp)).reduce((a, b) => a + b, 0);
}
/** Validate the whole inventory and memory budget before allocating anything. */
export function bakeCheckpointBytes(resources: BakeResources): number {
  const keys = [...resources.textures, ...resources.buffers].map(r => r.key);
  if (!keys.length || keys.length > 32 || keys.some(k => !k) || new Set(keys).size !== keys.length) {
    throw new Error('Inventaire du checkpoint de bake invalide.');
  }
  let bytes = resources.textures.reduce((s, r) => s + textureBytes(r.texture), 0);
  for (const { buffer } of resources.buffers) {
    if (!Number.isSafeInteger(buffer.size) || buffer.size <= 0 || buffer.size % 4
      || !(buffer.usage & GPUBufferUsage.COPY_SRC) || !(buffer.usage & GPUBufferUsage.COPY_DST)) {
      throw new Error('Buffer incompatible avec le checkpoint de bake.');
    }
    bytes += buffer.size;
  }
  if (!Number.isSafeInteger(bytes) || bytes > MAX_BAKE_CHECKPOINT_BYTES) {
    throw new Error('Checkpoint de bake trop grand (limite de 512 Mio).');
  }
  return bytes;
}
export class BakeGpuCheckpoint {
  private textures: SavedTexture[] = [];
  private buffers: SavedBuffer[] = [];
  private captured = false;
  private restored = false;
  private disposed = false;
  readonly bytes: number;
  readonly inventory: { textures: string[]; buffers: string[] };
  private readonly device: GPUDevice;
  private readonly resources: BakeResources;
  constructor(device: GPUDevice, resources: BakeResources) {
    this.device = device;
    this.bytes = bakeCheckpointBytes(resources);
    this.inventory = { textures: resources.textures.map(r => r.key), buffers: resources.buffers.map(r => r.key) };
    this.resources = { textures: resources.textures.map(r => ({ ...r })), buffers: resources.buffers.map(r => ({ ...r })) };
  }

  private assertUsable(): void {
    if (this.disposed) throw new Error('Checkpoint de bake libéré.');
  }
  async capture(): Promise<void> {
    this.assertUsable();
    this.device.pushErrorScope('out-of-memory');
    this.device.pushErrorScope('validation');
    let errors: (GPUError | null)[] = [];
    try {
      if (this.textures.length || this.buffers.length) throw new Error('Checkpoint de bake déjà initialisé.');
      for (const r of this.resources.textures) this.textures.push({ ...r, bytes: textureBytes(r.texture),
        copy: this.device.createTexture({ label: `Flame Lab bake checkpoint · ${r.key}`,
          dimension: '3d', size: dimensions(r.texture), format: r.texture.format, mipLevelCount: r.texture.mipLevelCount,
          usage: GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST }) });
      for (const r of this.resources.buffers) this.buffers.push({ ...r, bytes: r.buffer.size,
        copy: this.device.createBuffer({ label: `Flame Lab bake checkpoint · ${r.key}`,
          size: r.buffer.size, usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST }) });
      const encoder = this.device.createCommandEncoder({ label: 'Flame Lab capture bake checkpoint' });
      for (const r of this.textures) for (let level = 0; level < r.texture.mipLevelCount; level++) {
        encoder.copyTextureToTexture({ texture: r.texture, mipLevel: level }, { texture: r.copy, mipLevel: level }, dimensions(r.texture, level));
      }
      for (const r of this.buffers) encoder.copyBufferToBuffer(r.buffer, 0, r.copy, 0, r.bytes);
      this.device.queue.submit([encoder.finish()]);
      await this.device.queue.onSubmittedWorkDone();
    } finally { errors = [await this.device.popErrorScope(), await this.device.popErrorScope()]; }
    this.assertUsable();
    if (errors.some(Boolean)) throw new Error(`Capture du checkpoint GPU refusée : ${errors.filter(Boolean).map(e => e?.message).join('; ')}`);
    this.captured = true;
  }
  async restore(targets: BakeResources): Promise<void> {
    this.assertUsable();
    if (!this.captured) throw new Error('Checkpoint de bake non capturé.');
    const textures = new Map(targets.textures.map(r => [r.key, r.texture]));
    const buffers = new Map(targets.buffers.map(r => [r.key, r.buffer]));
    // All destinations are checked before the first copy. No resampling,
    // precision conversion, hidden reset or cross-device portable restore.
    bakeCheckpointBytes(targets);
    for (const r of this.textures) {
      const t = textures.get(r.key);
      if (!t || t.format !== r.texture.format || t.mipLevelCount !== r.texture.mipLevelCount || dimensions(t).some((n, k) => n !== dimensions(r.texture)[k])) {
        throw new Error('Le domaine du checkpoint de bake a changé.');
      }
    }
    for (const r of this.buffers) if (buffers.get(r.key)?.size !== r.bytes) {
      throw new Error('Le buffer du checkpoint de bake a changé.');
    }
    this.device.pushErrorScope('validation');
    let error: GPUError | null = null;
    try {
      const encoder = this.device.createCommandEncoder({ label: 'Flame Lab restore bake checkpoint' });
      for (const r of this.textures) for (let level = 0; level < r.texture.mipLevelCount; level++) {
        encoder.copyTextureToTexture({ texture: r.copy, mipLevel: level }, { texture: textures.get(r.key)!, mipLevel: level }, dimensions(r.texture, level));
      }
      for (const r of this.buffers) encoder.copyBufferToBuffer(r.copy, 0, buffers.get(r.key)!, 0, r.bytes);
      this.device.queue.submit([encoder.finish()]);
      await this.device.queue.onSubmittedWorkDone();
    } finally { error = await this.device.popErrorScope(); }
    this.assertUsable();
    if (error) throw new Error(`Restauration du checkpoint GPU refusée : ${error.message}`);
    this.restored = true;
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const r of this.textures) r.copy.destroy();
    for (const r of this.buffers) r.copy.destroy();
  }
  receipt() {
    return { method: BAKE_CHECKPOINT_METHOD, bytes: this.bytes, inventory: this.inventory,
      captured: this.captured, restored: this.restored, released: this.disposed,
      perFrameReadback: false, portable: false };
  }
}

const DEFAULT_CAPTURE_INTERVAL_MS = 500;
const QUERY_CAPACITY = 8;
const TIMESTAMP_BYTES = BigUint64Array.BYTES_PER_ELEMENT;

export const PLANAR_GPU_TIMING_METHOD = 'planar-query-pairs-low-frequency-v1' as const;

export function sumTimestampPairsMilliseconds(values: BigUint64Array): number {
  let nanoseconds = 0n;
  for (let index = 0; index + 1 < values.length; index += 2) {
    const start = values[index] ?? 0n;
    const end = values[index + 1] ?? start;
    if (end >= start) nanoseconds += end - start;
  }
  return Number(nanoseconds) / 1_000_000;
}

/**
 * Low-frequency timestamp capture for the raw Planar2D WebGPU submissions.
 * GPU objects stay inside the runtime and only resolved numeric samples escape.
 */
export class PlanarGpuTimestampSampler {
  private readonly device: GPUDevice;
  private readonly querySet: GPUQuerySet;
  private readonly resolveBuffer: GPUBuffer;
  private readonly readBuffer: GPUBuffer;
  private readonly captureIntervalMs: number;
  private nextCaptureAt: number;
  private queryCount = 0;
  private frameActive = false;
  private pending = false;
  private failed = false;
  private disposed = false;
  private destroyRequested = false;
  private pendingPromise: Promise<number | null> | null = null;

  constructor(
    device: GPUDevice,
    now: number,
    captureIntervalMs = DEFAULT_CAPTURE_INTERVAL_MS,
  ) {
    this.device = device;
    this.captureIntervalMs = Math.max(100, captureIntervalMs);
    this.nextCaptureAt = now + this.captureIntervalMs;
    this.querySet = device.createQuerySet({
      label: 'flame/planar-gpu-timestamps',
      type: 'timestamp',
      count: QUERY_CAPACITY,
    });
    this.resolveBuffer = device.createBuffer({
      label: 'flame/planar-gpu-timestamps-resolve',
      size: QUERY_CAPACITY * TIMESTAMP_BYTES,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
    this.readBuffer = device.createBuffer({
      label: 'flame/planar-gpu-timestamps-read',
      size: QUERY_CAPACITY * TIMESTAMP_BYTES,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
  }

  get canCapture(): boolean {
    return !this.disposed && !this.failed && !this.pending;
  }

  beginFrame(now: number): boolean {
    this.frameActive = false;
    this.queryCount = 0;
    if (!this.canCapture || now < this.nextCaptureAt) {
      return false;
    }
    this.frameActive = true;
    this.nextCaptureAt = now + this.captureIntervalMs;
    return true;
  }

  /** User-triggered capture: ignore the low-frequency interval, never per-frame. */
  beginForcedFrame(): boolean {
    this.frameActive = false;
    this.queryCount = 0;
    if (!this.canCapture) return false;
    this.frameActive = true;
    return true;
  }

  beginSubmission(encoder: GPUCommandEncoder): number | null {
    if (!this.frameActive || this.queryCount + 2 > QUERY_CAPACITY) return null;
    const startIndex = this.queryCount;
    this.queryCount += 2;
    const pass = encoder.beginComputePass({
      label: 'flame/planar-timestamp-start',
      timestampWrites: {
        querySet: this.querySet,
        beginningOfPassWriteIndex: startIndex,
      },
    });
    pass.end();
    return startIndex;
  }

  endSubmission(encoder: GPUCommandEncoder, startIndex: number | null): void {
    if (startIndex === null || !this.frameActive) return;
    const pass = encoder.beginComputePass({
      label: 'flame/planar-timestamp-end',
      timestampWrites: {
        querySet: this.querySet,
        endOfPassWriteIndex: startIndex + 1,
      },
    });
    pass.end();
  }

  resolveFrame(): Promise<number | null> | null {
    if (!this.frameActive || this.queryCount < 2 || this.disposed) {
      this.frameActive = false;
      return null;
    }
    this.frameActive = false;
    const queryCount = this.queryCount;
    const byteLength = queryCount * TIMESTAMP_BYTES;
    const encoder = this.device.createCommandEncoder({
      label: 'flame/planar-gpu-timestamps-resolve',
    });
    encoder.resolveQuerySet(this.querySet, 0, queryCount, this.resolveBuffer, 0);
    encoder.copyBufferToBuffer(this.resolveBuffer, 0, this.readBuffer, 0, byteLength);
    this.device.queue.submit([encoder.finish()]);
    this.pending = true;

    let mapped = false;
    const pendingPromise = this.readBuffer.mapAsync(GPUMapMode.READ, 0, byteLength)
      .then(() => {
        mapped = true;
        const values = new BigUint64Array(this.readBuffer.getMappedRange(0, byteLength).slice(0));
        return this.disposed ? null : sumTimestampPairsMilliseconds(values);
      })
      .catch((error: unknown) => {
        if (!this.disposed) this.failed = true;
        throw error;
      })
      .finally(() => {
        if (mapped) this.readBuffer.unmap();
        this.pending = false;
        if (this.pendingPromise === pendingPromise) this.pendingPromise = null;
        if (this.destroyRequested) this.destroyResources();
      });
    this.pendingPromise = pendingPromise;
    return pendingPromise;
  }

  reset(now: number): void {
    this.frameActive = false;
    this.queryCount = 0;
    this.failed = false;
    this.nextCaptureAt = now + this.captureIntervalMs;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.frameActive = false;
    if (this.pendingPromise) {
      this.destroyRequested = true;
      return;
    }
    this.destroyResources();
  }

  private destroyResources(): void {
    this.destroyRequested = false;
    this.querySet.destroy();
    this.resolveBuffer.destroy();
    this.readBuffer.destroy();
  }
}

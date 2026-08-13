import type {
  GpuResourceTelemetryEvent,
  GpuResourceTelemetrySnapshot,
} from '../types';

export const MAX_GPU_RESOURCE_EVENTS = 24;

export interface ThreeRendererMemoryLike {
  attributes?: number;
  attributesSize?: number;
  indexAttributes?: number;
  indexAttributesSize?: number;
  indirectStorageAttributes?: number;
  indirectStorageAttributesSize?: number;
  readbackBuffers?: number;
  readbackBuffersSize?: number;
  renderTargets?: number;
  storageAttributes?: number;
  storageAttributesSize?: number;
  textures?: number;
  texturesSize?: number;
  uniformBuffers?: number;
  uniformBuffersSize?: number;
  total?: number;
}

interface NumericMemorySnapshot {
  renderTargets: number;
  textures: number;
  buffers: number;
  totalBytes: number;
  textureBytes: number;
  bufferBytes: number;
}

function count(value: number | undefined): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value ?? 0)) : 0;
}

function bytes(value: number | undefined): number {
  return Number.isFinite(value) ? Math.max(0, value ?? 0) : 0;
}

function toMiB(value: number): number {
  return value / (1024 * 1024);
}

function readMemory(memory: ThreeRendererMemoryLike): NumericMemorySnapshot {
  const bufferKeys = [
    ['attributes', 'attributesSize'],
    ['indexAttributes', 'indexAttributesSize'],
    ['indirectStorageAttributes', 'indirectStorageAttributesSize'],
    ['readbackBuffers', 'readbackBuffersSize'],
    ['storageAttributes', 'storageAttributesSize'],
    ['uniformBuffers', 'uniformBuffersSize'],
  ] as const;
  return {
    renderTargets: count(memory.renderTargets),
    textures: count(memory.textures),
    buffers: bufferKeys.reduce((sum, [key]) => sum + count(memory[key]), 0),
    totalBytes: bytes(memory.total),
    textureBytes: bytes(memory.texturesSize),
    bufferBytes: bufferKeys.reduce((sum, [, sizeKey]) => sum + bytes(memory[sizeKey]), 0),
  };
}

function emptySnapshot(): GpuResourceTelemetrySnapshot {
  return {
    method: 'three-renderer-info-resource-telemetry-v1',
    coverage: 'three-managed',
    sampleCount: 0,
    activeRenderTargets: 0,
    activeTextures: 0,
    activeBuffers: 0,
    totalMiB: 0,
    textureMiB: 0,
    bufferMiB: 0,
    peakTotalMiB: 0,
    peakRenderTargets: 0,
    observedCreates: 0,
    observedDestroys: 0,
    resizeRequests: 0,
    recentEvents: [],
  };
}

export interface GpuResourceTelemetryTracker {
  observe(memory: ThreeRendererMemoryLike, reason?: string): GpuResourceTelemetrySnapshot;
  recordResize(reason: string): GpuResourceTelemetrySnapshot;
  snapshot(): GpuResourceTelemetrySnapshot;
}

/** Observes renderer.info numbers without retaining any GPU-backed object. */
export function createGpuResourceTelemetryTracker(): GpuResourceTelemetryTracker {
  let current = emptySnapshot();
  let previous: NumericMemorySnapshot | null = null;
  let sequence = 0;
  let pendingReason: string | null = null;

  const appendEvent = (event: Omit<GpuResourceTelemetryEvent, 'sequence'>) => {
    const next = [...current.recentEvents, { ...event, sequence: sequence += 1 }];
    current = { ...current, recentEvents: next.slice(-MAX_GPU_RESOURCE_EVENTS) };
  };

  return {
    observe(memory, reason = 'évolution renderer.info') {
      const next = readMemory(memory);
      const before = previous ?? {
        renderTargets: 0,
        textures: 0,
        buffers: 0,
        totalBytes: 0,
        textureBytes: 0,
        bufferBytes: 0,
      };
      const renderTargetDelta = next.renderTargets - before.renderTargets;
      const textureDelta = next.textures - before.textures;
      const bufferDelta = next.buffers - before.buffers;
      const created = Math.max(0, renderTargetDelta)
        + Math.max(0, textureDelta)
        + Math.max(0, bufferDelta);
      const destroyed = Math.max(0, -renderTargetDelta)
        + Math.max(0, -textureDelta)
        + Math.max(0, -bufferDelta);
      const totalBytesDelta = next.totalBytes - before.totalBytes;
      const effectiveReason = pendingReason ?? reason;
      pendingReason = null;
      const totalMiB = toMiB(next.totalBytes);
      current = {
        ...current,
        sampleCount: current.sampleCount + 1,
        activeRenderTargets: next.renderTargets,
        activeTextures: next.textures,
        activeBuffers: next.buffers,
        totalMiB,
        textureMiB: toMiB(next.textureBytes),
        bufferMiB: toMiB(next.bufferBytes),
        peakTotalMiB: Math.max(current.peakTotalMiB, totalMiB),
        peakRenderTargets: Math.max(current.peakRenderTargets, next.renderTargets),
        observedCreates: current.observedCreates + created,
        observedDestroys: current.observedDestroys + destroyed,
      };
      if (created > 0 || destroyed > 0 || totalBytesDelta !== 0) {
        appendEvent({
          kind: created > destroyed || (created === destroyed && totalBytesDelta >= 0)
            ? 'create'
            : 'destroy',
          reason: effectiveReason.slice(0, 120),
          renderTargetDelta,
          textureDelta,
          bufferDelta,
          totalMiBDelta: toMiB(totalBytesDelta),
        });
      }
      previous = next;
      return current;
    },
    recordResize(reason) {
      pendingReason = reason.slice(0, 120);
      current = { ...current, resizeRequests: current.resizeRequests + 1 };
      appendEvent({
        kind: 'resize',
        reason: reason.slice(0, 120),
        renderTargetDelta: 0,
        textureDelta: 0,
        bufferDelta: 0,
        totalMiBDelta: 0,
      });
      return current;
    },
    snapshot() {
      return current;
    },
  };
}

export function createEmptyGpuResourceTelemetry(): GpuResourceTelemetrySnapshot {
  return emptySnapshot();
}

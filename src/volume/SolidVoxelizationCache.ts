import { Sha256 } from '../scene/checksum.ts';
import {
  DEFAULT_MAX_CANDIDATE_TESTS,
  DEFAULT_MAX_GEOMETRIC_APERTURE_CANDIDATE_TESTS,
  type SolidVoxelizationRequest,
  type SolidVoxelizationResult,
} from './solidVoxelizer.ts';

const CACHE_KEY_VERSION = 4;
const DEFAULT_CACHE_BYTE_BUDGET = 64 * 1024 * 1024;

export interface SolidVoxelizationCacheStats {
  entries: number;
  bytes: number;
  byteBudget: number;
  hits: number;
  misses: number;
  evictions: number;
}

interface CacheEntry {
  result: SolidVoxelizationResult;
  bytes: number;
}

function cloneMetrics(metrics: SolidVoxelizationResult['metrics']): SolidVoxelizationResult['metrics'] {
  return {
    ...metrics,
    warnings: [...metrics.warnings],
  };
}

function cloneResult(result: SolidVoxelizationResult): SolidVoxelizationResult {
  return {
    dimensions: [...result.dimensions] as [number, number, number],
    packedField: result.packedField.slice(),
    packedGeometry: result.packedGeometry.slice(),
    packedApertures: result.packedApertures.slice(),
    metrics: cloneMetrics(result.metrics),
  };
}

function estimateResultBytes(result: SolidVoxelizationResult): number {
  const warningBytes = result.metrics.warnings.reduce(
    (sum, warning) => sum + warning.length * 2,
    0,
  );
  return result.packedField.byteLength
    + result.packedGeometry.byteLength
    + result.packedApertures.byteLength
    + warningBytes
    + 512;
}

function encodeRequestMetadata(request: SolidVoxelizationRequest): Uint8Array {
  const faceApertureMode = request.faceApertureMode === 'geometric-supersampled'
    ? 'geometric-supersampled'
    : request.faceApertureMode === 'geometric-contour'
      ? 'geometric-contour'
      : request.faceApertureMode === 'geometric-cutcell'
        ? 'geometric-cutcell'
        : 'sdf';
  const metadata = JSON.stringify({
    version: CACHE_KEY_VERSION,
    dimensions: [...request.dimensions],
    worldMinimum: [...request.worldMinimum],
    worldMaximum: [...request.worldMaximum],
    fillMode: request.fillMode,
    shellThickness: request.shellThickness,
    closingIterations: request.closingIterations ?? 0,
    minimumComponentVoxels: request.minimumComponentVoxels ?? 0,
    distanceBand: request.distanceBand,
    faceApertureMode,
    faceApertureSupersample: faceApertureMode === 'geometric-supersampled' ? 2 : faceApertureMode === 'geometric-contour' ? 8 : 1,
    maxCandidateTests: request.maxCandidateTests ?? DEFAULT_MAX_CANDIDATE_TESTS,
    maxGeometricApertureCandidateTests:
      request.maxGeometricApertureCandidateTests
      ?? DEFAULT_MAX_GEOMETRIC_APERTURE_CANDIDATE_TESTS,
  });
  return new TextEncoder().encode(metadata);
}

/**
 * Computes a deterministic key from the exact world-space triangle soup and
 * every voxelisation option that affects the generated fields.
 */
export function computeSolidVoxelizationCacheKey(
  request: SolidVoxelizationRequest,
): string {
  const hasher = new Sha256();
  hasher.update(encodeRequestMetadata(request));
  hasher.update(new Uint8Array(
    request.triangles.buffer,
    request.triangles.byteOffset,
    request.triangles.byteLength,
  ));
  return `solid-v${CACHE_KEY_VERSION}-${hasher.digestHex()}`;
}

export class SolidVoxelizationCache {
  private readonly entries = new Map<string, CacheEntry>();
  private bytes = 0;
  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private byteBudget: number;

  constructor(byteBudget = DEFAULT_CACHE_BYTE_BUDGET) {
    this.byteBudget = Math.max(0, Math.floor(byteBudget));
  }

  get(key: string): SolidVoxelizationResult | null {
    const entry = this.entries.get(key);
    if (!entry) {
      this.misses += 1;
      return null;
    }
    this.hits += 1;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return cloneResult(entry.result);
  }

  set(key: string, result: SolidVoxelizationResult): void {
    if (this.byteBudget <= 0) return;
    const stored = cloneResult(result);
    const bytes = estimateResultBytes(stored);
    if (bytes > this.byteBudget) return;

    const previous = this.entries.get(key);
    if (previous) {
      this.bytes -= previous.bytes;
      this.entries.delete(key);
    }
    this.entries.set(key, { result: stored, bytes });
    this.bytes += bytes;
    this.evictToBudget();
  }

  clear(): void {
    this.entries.clear();
    this.bytes = 0;
  }

  setByteBudget(byteBudget: number): void {
    this.byteBudget = Math.max(0, Math.floor(byteBudget));
    this.evictToBudget();
  }

  getStats(): SolidVoxelizationCacheStats {
    return {
      entries: this.entries.size,
      bytes: this.bytes,
      byteBudget: this.byteBudget,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
    };
  }

  private evictToBudget(): void {
    while (this.bytes > this.byteBudget && this.entries.size > 0) {
      const oldestKey = this.entries.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      const entry = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      if (entry) this.bytes -= entry.bytes;
      this.evictions += 1;
    }
  }
}

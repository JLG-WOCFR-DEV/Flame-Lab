/**
 * Pure helpers extracted from VolumeFireEngine so the runtime class stays a
 * thin orchestrator. No GPU resources are owned here.
 */

import { Matrix4 } from 'three';
import { SMALL_CELL_GPU_RHS_METHOD } from './smallCellGpuRhsRedistribution';
import { SMALL_CELL_CSR_OWNERSHIP_RHS_METHOD } from './smallCellOwnershipRhsGather';

export const VOLUME_METRIC_SAMPLE_CAPACITY = 240;

export function isOneRingSmallCellMode(mode: string | null | undefined): boolean {
  return mode === 'redistribute-rhs';
}

export function isOwnershipSmallCellMode(mode: string | null | undefined): boolean {
  return mode === 'redistribute-rhs-ownership';
}

export function smallCellRedistributionMethodForMode(
  mode: string | null | undefined,
): string {
  if (isOwnershipSmallCellMode(mode)) return SMALL_CELL_CSR_OWNERSHIP_RHS_METHOD;
  if (isOneRingSmallCellMode(mode)) return SMALL_CELL_GPU_RHS_METHOD;
  return 'local-minimum-fluid-fraction-clamp-v1';
}

export function evenPressureIterations(value: number): number {
  const integer = Math.max(2, Math.min(16, Math.round(value)));
  return integer % 2 === 0 ? integer : integer + 1;
}

export function safeDispose(value: { dispose?: () => void } | null | undefined): void {
  try {
    value?.dispose?.();
  } catch {
    // Continue teardown when an optional node already released an internal
    // Three.js resource.
  }
}

export function tryInvertMatrix4(
  matrix: Matrix4,
  target: Matrix4 = new Matrix4(),
): { matrix: Matrix4 | null; reason: string | null } {
  const determinant = matrix.determinant();
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) {
    return { matrix: null, reason: 'La matrice monde n’est pas inversible.' };
  }
  target.copy(matrix).invert();
  const elements = target.elements;
  for (let index = 0; index < elements.length; index += 1) {
    if (!Number.isFinite(elements[index])) {
      return { matrix: null, reason: 'La matrice monde inverse contient des valeurs non finies.' };
    }
  }
  return { matrix: target, reason: null };
}

export function disposeObjectTree(
  root: {
    traverse?: (callback: (object: {
      geometry?: { dispose?: () => void } | null;
      material?: unknown;
    }) => void) => void;
    removeFromParent?: () => void;
  } | null | undefined,
  disposeTexture: (texture: { isTexture?: boolean; image?: { close?: () => void }; dispose?: () => void }) => void = safeDispose,
): void {
  root?.traverse?.((object) => {
    const geometry = object.geometry;
    if (geometry) safeDispose(geometry);
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!material || typeof material !== 'object') continue;
      for (const value of Object.values(material as Record<string, unknown>)) {
        const texture = value as { isTexture?: boolean; image?: { close?: () => void }; dispose?: () => void };
        if (texture?.isTexture) {
          try {
            texture.image?.close?.();
          } catch {
            // ImageBitmap may already be closed.
          }
          disposeTexture(texture);
        }
      }
      safeDispose(material as { dispose?: () => void });
    }
  });
  root?.removeFromParent?.();
}

export function clampSurfaceSampleCount(value: number, maximum: number): number {
  const rounded = Math.round(Number.isFinite(value) ? value : maximum);
  return Math.max(128, Math.min(maximum, rounded));
}

export function pushMetricSample(
  samples: number[],
  value: number,
  capacity = VOLUME_METRIC_SAMPLE_CAPACITY,
): void {
  samples.push(value);
  if (samples.length > capacity) samples.shift();
}

export function percentile(samples: readonly number[], ratio: number): number {
  if (samples.length === 0) return 0;
  const ordered = samples.toSorted((left, right) => left - right);
  const index = Math.min(
    ordered.length - 1,
    Math.max(0, Math.ceil(ratio * ordered.length) - 1),
  );
  return ordered[index];
}

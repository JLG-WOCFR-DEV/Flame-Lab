import { useSyncExternalStore } from 'react';
import type { BackendMode, SimulationMetrics, VolumeMetrics } from '../types';

type MetricsListener = () => void;

export interface RuntimeMetricsStore {
  subscribe(listener: MetricsListener): () => void;
  getPlanarMetrics(): SimulationMetrics;
  getVolumeMetrics(): VolumeMetrics;
  getVolumeControlMetrics(): VolumeMetrics;
  publishPlanar(metrics: SimulationMetrics): void;
  publishVolume(metrics: VolumeMetrics): void;
}

const LIVE_VOLUME_METRIC_KEYS = new Set<keyof VolumeMetrics>([
  'fps',
  'frameCpuMs',
  'frameCpuP50Ms',
  'frameCpuP95Ms',
  'frameIntervalMs',
  'frameIntervalP50Ms',
  'frameIntervalP95Ms',
  'simulationCpuMs',
  'simulationCpuP95Ms',
  'renderCpuMs',
  'renderCpuP95Ms',
  'gpuTimingStatus',
  'gpuComputeMs',
  'gpuComputeP50Ms',
  'gpuComputeP95Ms',
  'gpuRenderMs',
  'gpuRenderP50Ms',
  'gpuRenderP95Ms',
  'gpuTimingSamples',
  'gpuResources',
  'substeps',
  'dispatches',
  'simulatedSeconds',
  'droppedSimulationSeconds',
  'overloadFrames',
  'pressureIterations',
  'simulationQuality',
  'effectivePressureIterations',
  'raySteps',
  'effectiveRaySteps',
  'adaptiveRayActive',
  'hybridMode',
  'hybridQualityRetention',
  'adaptivePressureActive',
  'adaptiveScaleActive',
  'adaptiveSubstepsActive',
  'maxSubstepsBudget',
  'effectiveRenderScale',
  'renderScale',
  'suspended',
  'canvasWidth',
  'canvasHeight',
  'pixelRatio',
  'emittedSampleWork',
  'activeEmitterSlots',
  'resolveDispatched',
  'timelineTime',
  'timelineClearTriggered',
  'collisionMotionLinearVelocity',
  'collisionMotionAngularVelocity',
  'collisionMotionLinearSpeed',
  'collisionMotionAngularSpeed',
  'collisionMotionLinearVelocityClamped',
  'collisionMotionAngularVelocityClamped',
]);

function valuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
    return false;
  }
  return left.every((value, index) => Object.is(value, right[index]));
}

/** Preserve snapshot identity when an engine reports equivalent sampled data. */
function metricsEqual<T extends object>(left: T, right: T): boolean {
  if (Object.is(left, right)) return true;
  const leftEntries = Object.entries(left);
  if (leftEntries.length !== Object.keys(right).length) return false;
  return leftEntries.every(([key, value]) => (
    Object.prototype.hasOwnProperty.call(right, key)
      && valuesEqual(value, (right as Record<string, unknown>)[key])
  ));
}

function volumeControlMetricsEqual(left: VolumeMetrics, right: VolumeMetrics): boolean {
  const rightRecord = right as unknown as Record<string, unknown>;
  return Object.entries(left).every(([key, value]) => (
    LIVE_VOLUME_METRIC_KEYS.has(key as keyof VolumeMetrics)
      || (Object.prototype.hasOwnProperty.call(right, key)
        && valuesEqual(value, rightRecord[key]))
  ));
}

/**
 * Render-independent transport for CPU-only metric snapshots. Engine updates
 * notify only direct subscribers; no simulation resource is retained here.
 */
export function createRuntimeMetricsStore(initial: {
  planar: SimulationMetrics;
  volume: VolumeMetrics;
}): RuntimeMetricsStore {
  let planarMetrics = initial.planar;
  let volumeMetrics = initial.volume;
  let volumeControlMetrics = initial.volume;
  const listeners = new Set<MetricsListener>();
  const notify = () => listeners.forEach((listener) => listener());

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getPlanarMetrics: () => planarMetrics,
    getVolumeMetrics: () => volumeMetrics,
    getVolumeControlMetrics: () => volumeControlMetrics,
    publishPlanar(nextMetrics) {
      if (metricsEqual(planarMetrics, nextMetrics)) return;
      planarMetrics = nextMetrics;
      notify();
    },
    publishVolume(nextMetrics) {
      if (metricsEqual(volumeMetrics, nextMetrics)) return;
      volumeMetrics = nextMetrics;
      if (!volumeControlMetricsEqual(volumeControlMetrics, nextMetrics)) {
        volumeControlMetrics = nextMetrics;
      }
      notify();
    },
  };
}

export function usePlanarMetrics(store: RuntimeMetricsStore): SimulationMetrics {
  return useSyncExternalStore(
    store.subscribe,
    store.getPlanarMetrics,
    store.getPlanarMetrics,
  );
}

export function useVolumeMetrics(store: RuntimeMetricsStore): VolumeMetrics {
  return useSyncExternalStore(
    store.subscribe,
    store.getVolumeMetrics,
    store.getVolumeMetrics,
  );
}

/** Stable structural snapshot for the large Volume control surface. */
export function useVolumeControlMetrics(store: RuntimeMetricsStore): VolumeMetrics {
  return useSyncExternalStore(
    store.subscribe,
    store.getVolumeControlMetrics,
    store.getVolumeControlMetrics,
  );
}

export function useActiveRuntimeMetrics(
  store: RuntimeMetricsStore,
  backend: BackendMode,
): SimulationMetrics | VolumeMetrics {
  const getSnapshot = backend === 'volume3d'
    ? store.getVolumeMetrics
    : store.getPlanarMetrics;
  return useSyncExternalStore<SimulationMetrics | VolumeMetrics>(
    store.subscribe,
    getSnapshot,
    getSnapshot,
  );
}

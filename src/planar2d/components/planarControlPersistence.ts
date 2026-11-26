import type { DebugView, FlameControls, ObstacleMode } from '../types';
import { DEFAULT_PLANAR_CONTROLS } from './planarControlPresets.ts';

export const PLANAR_CONTROLS_STORAGE_KEY = 'flame-lab/planar-controls/v1';
export const PLANAR_CONTROLS_SCHEMA_VERSION = 1 as const;

export interface PlanarControlsDocumentV1 {
  schemaVersion: typeof PLANAR_CONTROLS_SCHEMA_VERSION;
  controls: FlameControls;
}

type PlanarStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const DEBUG_VIEWS = new Set<DebugView>([
  'beauty',
  'velocity',
  'fuel',
  'temperature',
  'oxygen',
  'soot',
  'pressure',
  'divergence',
  'obstacle',
  'cfl',
]);

const OBSTACLE_MODES = new Set<ObstacleMode>(['none', 'disc', 'baffle', 'pillars']);

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function finiteNumber(
  source: Record<string, unknown>,
  fallbackControls: FlameControls,
  key: keyof FlameControls,
  minimum: number,
  maximum: number,
  integer = false,
): number {
  const candidate = source[key];
  const fallback = fallbackControls[key];
  const value = typeof candidate === 'number' && Number.isFinite(candidate)
    ? candidate
    : typeof fallback === 'number'
      ? fallback
      : minimum;
  const bounded = Math.min(maximum, Math.max(minimum, value));
  return integer ? Math.round(bounded) : bounded;
}

export function sanitizePlanarControls(
  value: unknown,
  fallbackControls: FlameControls = DEFAULT_PLANAR_CONTROLS,
): FlameControls {
  const source = recordOf(value);
  const debugView = DEBUG_VIEWS.has(source.debugView as DebugView)
    ? source.debugView as DebugView
    : fallbackControls.debugView;
  const obstacleMode = OBSTACLE_MODES.has(source.obstacleMode as ObstacleMode)
    ? source.obstacleMode as ObstacleMode
    : fallbackControls.obstacleMode;

  return {
    fuelRate: finiteNumber(source, fallbackControls, 'fuelRate', 0, 2),
    fuelWidth: finiteNumber(source, fallbackControls, 'fuelWidth', 0.01, 0.3),
    sourceVelocity: finiteNumber(source, fallbackControls, 'sourceVelocity', 0, 120),
    sourceTemperature: finiteNumber(source, fallbackControls, 'sourceTemperature', 0, 2),
    sootSource: finiteNumber(source, fallbackControls, 'sootSource', 0, 1.5),
    smokeTurbulence: finiteNumber(source, fallbackControls, 'smokeTurbulence', 0, 24),
    buoyancy: finiteNumber(source, fallbackControls, 'buoyancy', 0, 60),
    vorticity: finiteNumber(source, fallbackControls, 'vorticity', 0, 40),
    wind: finiteNumber(source, fallbackControls, 'wind', -20, 20),
    burnRate: finiteNumber(source, fallbackControls, 'burnRate', 0, 40),
    heatRelease: finiteNumber(source, fallbackControls, 'heatRelease', 0, 10),
    cooling: finiteNumber(source, fallbackControls, 'cooling', 0, 2),
    velocityDissipation: finiteNumber(source, fallbackControls, 'velocityDissipation', 0, 1),
    scalarDissipation: finiteNumber(source, fallbackControls, 'scalarDissipation', 0, 1),
    flameBrightness: finiteNumber(source, fallbackControls, 'flameBrightness', 0, 3),
    smokeAbsorption: finiteNumber(source, fallbackControls, 'smokeAbsorption', 0, 3),
    smokeShadow: finiteNumber(source, fallbackControls, 'smokeShadow', 0, 3),
    exposure: finiteNumber(source, fallbackControls, 'exposure', 0.2, 2),
    simulationSpeed: finiteNumber(source, fallbackControls, 'simulationSpeed', 0.1, 2),
    cflNumber: finiteNumber(source, fallbackControls, 'cflNumber', 0.2, 1.1),
    multigridCycles: finiteNumber(source, fallbackControls, 'multigridCycles', 1, 3, true),
    preSmooth: finiteNumber(source, fallbackControls, 'preSmooth', 1, 4, true),
    postSmooth: finiteNumber(source, fallbackControls, 'postSmooth', 1, 4, true),
    coarseSmooth: finiteNumber(source, fallbackControls, 'coarseSmooth', 4, 32, true),
    obstacleMode,
    obstacleX: finiteNumber(source, fallbackControls, 'obstacleX', 0.1, 0.9),
    obstacleY: finiteNumber(source, fallbackControls, 'obstacleY', 0.18, 0.82),
    obstacleSize: finiteNumber(source, fallbackControls, 'obstacleSize', 0.02, 0.16),
    obstacleAspect: finiteNumber(source, fallbackControls, 'obstacleAspect', 0.15, 2.2),
    obstacleAngle: finiteNumber(source, fallbackControls, 'obstacleAngle', -90, 90),
    obstacleRoundness: finiteNumber(source, fallbackControls, 'obstacleRoundness', 0, 0.9),
    debugView,
    paused: typeof source.paused === 'boolean'
      ? source.paused
      : fallbackControls.paused,
  };
}

function browserStorage(): PlanarStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadPlanarControls(
  storage: PlanarStorage | null = browserStorage(),
): FlameControls {
  if (!storage) return { ...DEFAULT_PLANAR_CONTROLS };
  try {
    const serialized = storage.getItem(PLANAR_CONTROLS_STORAGE_KEY);
    if (!serialized) return { ...DEFAULT_PLANAR_CONTROLS };
    const document = recordOf(JSON.parse(serialized));
    if (document.schemaVersion !== PLANAR_CONTROLS_SCHEMA_VERSION) {
      return { ...DEFAULT_PLANAR_CONTROLS };
    }
    return sanitizePlanarControls(document.controls);
  } catch {
    return { ...DEFAULT_PLANAR_CONTROLS };
  }
}

export function savePlanarControls(
  controls: FlameControls,
  storage: PlanarStorage | null = browserStorage(),
): boolean {
  if (!storage) return false;
  const document: PlanarControlsDocumentV1 = {
    schemaVersion: PLANAR_CONTROLS_SCHEMA_VERSION,
    controls: sanitizePlanarControls(controls),
  };
  try {
    storage.setItem(PLANAR_CONTROLS_STORAGE_KEY, JSON.stringify(document));
    return true;
  } catch {
    return false;
  }
}

export function clearPlanarControls(
  storage: PlanarStorage | null = browserStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(PLANAR_CONTROLS_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

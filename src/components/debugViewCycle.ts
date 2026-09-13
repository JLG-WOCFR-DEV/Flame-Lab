import type { DebugView, VolumeDebugView, VolumeSliceAxis } from '../types';

export const PLANAR_DEBUG_VIEW_ORDER: readonly DebugView[] = [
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
] as const;

export const VOLUME_DEBUG_VIEW_ORDER: readonly VolumeDebugView[] = [
  'beauty',
  'density',
  'temperature',
  'fuel',
  'age',
  'velocity',
  'pressure',
  'divergence',
  'curl',
  'solid',
  'solid-surface',
  'solid-interior',
  'solid-distance',
  'solid-normal',
  'solid-aperture',
  'solid-volume',
] as const;

export const VOLUME_SLICE_AXIS_ORDER: readonly VolumeSliceAxis[] = [
  'xy',
  'xz',
  'yz',
] as const;

function cycleInOrder<T extends string>(
  order: readonly T[],
  current: T,
  delta: number,
): T {
  const index = order.indexOf(current);
  const from = index >= 0 ? index : 0;
  const next = (from + delta + order.length * 8) % order.length;
  return order[next]!;
}

export function cyclePlanarDebugView(current: DebugView, delta = 1): DebugView {
  return cycleInOrder(PLANAR_DEBUG_VIEW_ORDER, current, delta);
}

export function cycleVolumeDebugView(current: VolumeDebugView, delta = 1): VolumeDebugView {
  return cycleInOrder(VOLUME_DEBUG_VIEW_ORDER, current, delta);
}

export function cycleVolumeSliceAxis(current: VolumeSliceAxis, delta = 1): VolumeSliceAxis {
  return cycleInOrder(VOLUME_SLICE_AXIS_ORDER, current, delta);
}

/** Canonical shortcut copy for legends and help — D is strafe, not debug. */
export const DEBUG_VIEW_SHORTCUTS = {
  planar: [
    { keys: 'N', label: 'Vue suivante' },
    { keys: '⇧N', label: 'Vue précédente' },
  ],
  volume: [
    { keys: 'N', label: 'Vue suivante' },
    { keys: '⇧N', label: 'Vue précédente' },
    { keys: 'X', label: 'Axe de coupe' },
    { keys: '[ ]', label: 'Position de coupe' },
  ],
} as const;

export function debugViewShortcutHint(backend: 'planar2d' | 'volume3d'): string {
  return backend === 'volume3d'
    ? 'N cycle · X axe · [ ] coupe'
    : 'N cycle vue';
}

export function nudgeSlicePosition(current: number, delta: number): number {
  const step = 0.05;
  const next = current + delta * step;
  if (!Number.isFinite(next)) return 0.5;
  return Math.min(1, Math.max(0, next));
}

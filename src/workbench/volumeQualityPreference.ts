/**
 * Last Volume3D quality chosen in this browser (not GPU state, not scene data).
 * Campaigns and `?quality=` still override on that visit.
 */

import { isVolumeQuality, type VolumeQuality } from '../types.ts';

const STORAGE_KEY = 'flame-lab-volume-quality-v1';
const SOURCE_KEY = 'flame-lab-volume-quality-source-v1';

export function loadLastVolumeQuality(): VolumeQuality | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    // Earlier builds persisted automatic fallbacks as if they were choices.
    // Keep that old value available for rollback, but do not pin this visit.
    if (raw === 'low' && window.localStorage.getItem(SOURCE_KEY) !== 'user') return null;
    return isVolumeQuality(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function saveLastVolumeQuality(quality: VolumeQuality): void {
  if (typeof window === 'undefined') return;
  if (!isVolumeQuality(quality)) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, quality);
    window.localStorage.setItem(SOURCE_KEY, 'user');
  } catch {
    // Quota or private mode — preference stays in-memory only.
  }
}

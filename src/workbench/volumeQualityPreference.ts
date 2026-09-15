/**
 * Last Volume3D quality chosen in this browser (not GPU state, not scene data).
 * Campaigns and `?quality=` still override on that visit.
 */

import { isVolumeQuality, type VolumeQuality } from '../types.ts';

const STORAGE_KEY = 'flame-lab-volume-quality-v1';

export function loadLastVolumeQuality(): VolumeQuality | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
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
  } catch {
    // Quota or private mode — preference stays in-memory only.
  }
}
